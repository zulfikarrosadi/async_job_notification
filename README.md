# Async Job Notification

Kirim email atau sms secara asinkron dengan exponential backoff menggunakan Express dan MySQL
> pengiriman email atau sms akan disimulasikan dengan logger

## Setup
1. Install dependency
- Pastikan memiliki [Node JS](https://nodejs.org/en/download)
- eksekusi `npm i` pada terminal untuk install dependency

2. Setup Database
- buat database MySQL `CREATE DATABASE my_db;`
- Copy `.env.example` dengan cara `cp .env.example .env`
- Update Database URL pada file `.env`. [Panduan Prisma](https://pris.ly/d/connection-strings)
- eksekusi `npm run db:push` untuk sinkronisasi database dengan skema prisma

3. Jalankan API
- eksekusi `npm run api:dev` untuk menjalankan API pada mode development
- eksekusi `npm run api` untuk menjalankan API pada mode production

4. Jalankan Worker
- eksekusi `npm run worker` untuk memulai worker
- spawn worker baru dengan menjalankan `npm run worker` di terminal yang berbeda
- Optional: konfigurasi worker pada `.env`

## Keputusan Teknis

### Database sebagai Antrian (Database-as-Queue)
Daripada menggunakan tools eksternal, saya menggunakan tabel `notification_jobs` di database sebagai sumber kebenaran (source of truth).

**Mengapa**: Ini menyederhanakan deployment (tidak perlu mengelola servis lain) dan memungkinkan kita menggunakan fitur transaksional database (ACID) untuk menjamin konsistensi data.

### Penjadwalan Retry dengan `next_run_at`
Saat job gagal dan perlu dicoba lagi, saya tidak mengandalkan perhitungan INTERVAL yang rumit di sisi database.

**Mengapa**: Melakukan kalkulasi backoff (misal POW(2, attempts)) di dalam kueri SELECT sangat tidak efisien, membebani database, dan tidak bisa diindeks.

**Strategi**: Saat job gagal, worker (di level aplikasi Node.js) menghitung waktu pasti untuk eksekusi berikutnya (termasuk backoff + jitter). Waktu ini disimpan dalam kolom next_run_at. Kueri polling worker menjadi sangat cepat dan sederhana: `WHERE next_run_at <= NOW()`

### Penanganan Idempotensi API dengan "Create-Then-Find"
Untuk endpoint POST /api/notifications, saya menangani `idempotency_key` dengan constraint UNIQUE di database.

**Mengapa**: Pendekatan "Check-Then-Act"
1. SELECT dulu
2. CREATE jika tidak ada

akan rentan terhadap race condition jika dua request identik masuk bersamaan.

**Strategi**: saya langsung mencoba `prisma.notificationJob.create()`. Jika berhasil, job baru dikembalikan. Jika gagal karena error duplikat (P2002), saya menangkap (catch) error tersebut, lalu menjalankan `prisma.notificationJob.findUnique()` untuk mengambil job yang sudah ada dan mengembalikannya. Ini menjamin request duplikat tidak membuat job ganda dan selalu mendapat respons yang konsisten.

### Penanganan Crash Worker dengan "Visibility Timeout"
Job yang sedang dikerjakan ditandai dengan status `PROCESSING` dan `updated_at` di-set ke NOW().

**Mengapa**: Jika worker crash saat sedang memproses job, job tersebut akan "tersangkut" dengan status PROCESSING selamanya dan tidak akan pernah selesai.

**Strategi**: Kueri polling worker tidak hanya mencari PENDING/RETRY, tetapi juga mencari job dengan: ... `OR (status = 'PROCESSING' AND updated_at < (NOW() - INTERVAL '5 MINUTE'))` Ini berarti "Jika sebuah job masih PROCESSING setelah 5 menit, anggap worker-nya crash dan ambil alih job tersebut untuk diproses ulang."

## Mekanisme Anti Double-Processing
Untuk memastikan dua worker paralel tidak mengambil dan memproses job yang sama persis, saya menggunakan mekanisme locking di level database (row-level lock) secara atomik.

Ini dicapai dengan menggabungkan Transaksi Interaktif Prisma dengan kueri `SELECT ... FOR UPDATE SKIP LOCKED`

### Alur Klaim Job yang Aman:
1. Mulai Transaksi: Worker memulai `prisma.$transaction(async (tx) => { ... })`.

1. Cari & Kunci Job: Di dalam transaksi, worker menjalankan kueri raw (tx.$queryRaw):
```sql
SELECT id, attempts, ... FROM "notification_jobs"
WHERE (status IN ('PENDING', 'RETRY') AND next_run_at <= NOW())
   OR (status = 'PROCESSING' AND updated_at < ...)
ORDER BY next_run_at ASC
LIMIT 1
FOR UPDATE SKIP LOCKED;
```
### Cara Kerja `FOR UPDATE SKIP LOCKED`:
1. `FOR UPDATE`: Memberi tahu database, "Baris apa pun yang saya temukan, kunci baris itu. Worker lain tidak boleh mengubah atau menguncinya sampai transaksi saya selesai."

1. `SKIP LOCKED`:Jika Worker A sudah mengunci Job 123, dan Worker B datang, Worker B tidak akan menunggu Worker A selesai. Ia akan melewati Job 123 yang terkunci dan langsung mencari job berikutnya yang tersedia (misal Job 124).

1. Klaim Job: Worker yang berhasil mendapat lock (misal Worker A pada Job 123) kemudian menjalankan `tx.notificationJob.update()` untuk mengubah statusnya menjadi PROCESSING.

1. Commit Transaksi: Transaksi ditutup. Lock dilepas.

1. Proses: Baru setelah transaksi selesai, worker dengan aman memproses job di luar transaksi (agar tidak menahan lock database terlalu lama).

1. Hasil: Mekanisme ini menjamin bahwa satu job hanya bisa "diklaim" oleh satu worker pada satu waktu, bahkan jika ratusan worker berjalan secara paralel.

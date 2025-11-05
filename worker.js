import { JobStatus, PrismaClient } from "./generated/prisma/client.ts";
import "dotenv/config";
import { logger } from "./logger.js";

const prisma = new PrismaClient();

const JITTER_PERCENTAGE = 0.3;
const BASE_EXP_BACKOFF_SECOND = process.env.BASE_EXP_BACKOFF_SECOND || 2;
const WORKER_INTERVAL_MS = process.env.WORKER_INTERVAL_MS || 1000;

/** mark job as invisible to other worker after worker crash */
const VISIBILITY_TIMEOUT_SECOND = process.env.VISIBILITY_TIMEOUT_SECOND || 300 // 5 minutes

/**
 * @typedef Job
 * @property {number} id
 * @property {"email" | "sms"} channel
 * @property {string} recipient
 * @property {string} message
 * @property {number} attempts
 * @property {number} max_attempts
 */

/**
 * search all retry-able job in database
 */
async function claimJob() {
  try {
    const job = await prisma.$transaction(async (tx) => {
      /**@type {Job[]} */
      const availableJob = await tx.$queryRaw`
        SELECT id, channel, recipient, message, attempts, max_attempts
        FROM notification_jobs
        WHERE
          status IN ('PENDING', 'RETRY') AND next_run_at <= NOW()
          OR
          STATUS = 'PROCESSING' AND updated_at < (NOW() - INTERVAL ${VISIBILITY_TIMEOUT_SECOND} SECOND)
        ORDER BY next_run_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;

      if (availableJob.length === 0) {
        return null;
      }

      const updatedJob = await tx.notificationJob.update({
        where: {
          id: availableJob[0].id,
        },
        data: {
          updatedAt: new Date(),
          status: JobStatus.PROCESSING,
        },
      });

      return updatedJob;
    });

    if (job) {
      processJob(job);
    } else {
      logger({ level: "info", message: "No job to process currently" });
    }
  } catch (error) {
    logger({
      level: "error",
      message: "Job claim failed",
      context: { error: error },
    });
  }
}

/**
 * simulate sending notification by outputing into log
 *
 * @param {Job} job
 */
async function processJob(job) {
  try {
    // create 70% chance job to success
    if (Math.random() < 0.7) {
      logger({
        level: "info",
        message: "Job processed successfully",
        context: {
          attempt: job.attempts,
          event: JobStatus.SUCCESS,
          job_id: job.id,
          recipient: job.recipient,
        },
      });
      await prisma.notificationJob.update({
        where: {
          id: job.id,
        },
        data: {
          status: JobStatus.SUCCESS,
          processedAt: new Date(),
        },
      });
    } else {
      throw new Error("Simulated upstream timeout");
    }
  } catch (error) {
    if (job.attempts >= job.max_attempts) {
      await prisma.notificationJob.update({
        where: {
          id: job.id,
        },
        data: {
          status: JobStatus.FAILED,
          lastError: error.message || error,
        },
      });
    } else {
      const newAttempts = job.attempts + 1
      const baseSecond = Math.pow(BASE_EXP_BACKOFF_SECOND, newAttempts);
      const jitter = Math.random() * baseSecond * JITTER_PERCENTAGE;
      const nextRun = new Date(
        new Date().getTime() + (baseSecond + jitter) * 1000,
      );

      await prisma.notificationJob.update({
        where: {
          id: job.id,
        },
        data: {
          status: JobStatus.RETRY,
          nextRunAt: nextRun,
          attempts: newAttempts,
          lastError: error.message || error,
        },
      });
      logger({
        level: "warn",
        message: "Failed to process job, scheduling retry",
        context: {
          attempt: newAttempts,
          event: JobStatus.RETRY,
          job_id: job.id,
          error: error.message || error,
          recipient: job.recipient,
          next_run_at: nextRun,
        },
      });
    }
  }
}

setInterval(() => {
  claimJob();
}, WORKER_INTERVAL_MS);

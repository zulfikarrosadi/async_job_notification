import { PrismaClient, JobStatus, Prisma } from "../generated/prisma/client.ts";
import { createJobSchema } from "./schema-validation.js";
import z from "zod";

const prisma = new PrismaClient();
const DUPLICATE_KEY_VIOLATION = "P2002";

/**
 * @typedef {z.infer<typeof createJobSchema>} CreateJobRequest
 */

/**
 * Create new or return existing job if `idempotency_key is` found in db
 *
 * @param {z.infer<typeof createJobSchema>} data
 */
export async function createJob(data) {
  try {
    if (!data.idempotency_key) {
      const result = await prisma.notificationJob.create({
        data: {
          status: JobStatus.PENDING,
          channel: data.channel,
          message: data.message,
          recipient: data.recipient,
          nextRunAt: new Date(),
        },
        select: {
          id: true,
          status: true,
          attempts: true,
          lastError: true,
          nextRunAt: true,
        },
      });

      return result;
    }

    const newJob = await prisma.notificationJob.create({
      data: {
        status: JobStatus.PENDING,
        channel: data.channel,
        idempotencyKey: data.idempotency_key,
        message: data.message,
        recipient: data.recipient,
        nextRunAt: new Date(),
      },
      select: {
        id: true,
        status: true,
        attempts: true,
        lastError: true,
        nextRunAt: true,
      },
    });

    return newJob;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === DUPLICATE_KEY_VIOLATION) {
        console.warn(
          "Idempotency key hit, returning existing job for key:",
          data.idempotency_key,
        );
        const existingJob = await prisma.notificationJob.findUnique({
          where: {
            idempotencyKey: data.idempotency_key,
          },
          select: {
            id: true,
            status: true,
            attempts: true,
            lastError: true,
            nextRunAt: true,
          },
        });

        if (existingJob) {
          return existingJob;
        }
      }
    }
    if (
      error instanceof Prisma.PrismaClientInitializationError ||
      error instanceof Prisma.PrismaClientRustPanicError ||
      error instanceof Prisma.PrismaClientValidationError
    ) {
      console.error("Internal Prisma issue:", error);
      throw new Error("Internal database error");
    }

    console.error("Unexpected error:", error);
    throw error;
  }
}

export async function getJobCount() {
  try {
    const jobCount = await prisma.notificationJob.groupBy({
      by: ["status"],
      _count: {
        id: true,
      },
    });
    const avgSuccess = await prisma.notificationJob.aggregate({
      where: {
        status: JobStatus.SUCCESS,
      },
      _avg: {
        attempts: true,
      },
    });

    return { jobCount, avgSuccess };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientInitializationError ||
      error instanceof Prisma.PrismaClientRustPanicError ||
      error instanceof Prisma.PrismaClientValidationError
    ) {
      console.error("Internal Prisma issue:", error);
      throw new Error("Internal database error");
    }

    console.error("Unexpected error:", error);
    throw error;
  }
}

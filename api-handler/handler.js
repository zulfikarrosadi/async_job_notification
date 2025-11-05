import z from "zod";
import { createJobSchema } from "./schema-validation.js";
import { createJob, getJobCount } from "./repository.js";
import { JobStatus } from "../generated/prisma/enums.ts";

/**
 * @typedef {z.infer<typeof createJobSchema>} CreateJobRequest
 */

/**
 * Create notification job
 * @param {import('express').Request<Record<string, unknown>, Record<string, unknown>, CreateJobRequest>} req
 * @param {import('express').Response} res
 */
export async function handleCreateJob(req, res) {
  try {
    const result = await createJob(req.body);

    const response = {
      job_id: result.id,
      status: result.status,
      attempts: result.attempts,
    };
    switch (result.status) {
      case JobStatus.RETRY:
        response.next_run_at = result.nextRunAt;
        break;
      case JobStatus.FAILED:
        response.last_error = result.lastError;
      default:
        break;
    }

    return res.status(201).json(response);
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      status: "fail",
      message: "Something went wrong, please try again later",
      details: {
        error: error.message || error,
      },
    });
  }
}

/**
 * Get job metrix
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export async function handleObservability(req, res) {
  try {
    const { jobCount, avgSuccess } = await getJobCount();
    const stats = {
      pending: 0,
      retry: 0,
      processing: 0,
      success: 0,
      failed: 0,
    };
    for (const job of jobCount) {
      stats[job.status.toLowerCase()] = job._count.id;
    }
    stats.avg_attempts_success = avgSuccess._avg.attempts || 0;

    return res.status(200).json(stats);
  } catch (error) {
    console.log(error);
    return res.status(500).json({ error: error });
  }
}

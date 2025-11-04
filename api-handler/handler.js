import z from "zod";
import { createJobSchema } from "./schema-validation.js";
import { createJob } from "./repository.js";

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

    return res.status(201).json({
      job_id: result.id,
      status: result.status,
      attempts: result.attempts,
    });
  } catch (error) {
    console.log(error)
    return res.status(500).json({
      status: "fail",
      message: "Something went wrong, please try again later",
      details: {
        error: error.message || error,
      },
    });
  }
}

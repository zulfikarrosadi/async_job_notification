import pino from "pino";
import "dotenv/config";
import { JobStatus } from "./generated/prisma/enums.ts";

const LOG_LEVEL = process.env.NODE_ENV !== "production" ? "debug" : "info";

const pinoConfig = pino({
  level: LOG_LEVEL,
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => {
      return { level: label.toUpperCase() }
    },
  },
});

/**
 * @typedef LogContext
 * @property {number} job_id
 * @property {JobStatus} event
 * @property {number} attempt
 * @property {any} error
 * @property {string} next_run_at
 * @property {string} recipient
 */

/**
 * @typedef LogData
 * @property {pino.Level} level
 * @property {string} message
 * @property {LogContext | undefined} context
 */

/**
 *
 * @param {LogData} data
 */
export function logger(data) {
  if(data.context) {
    pinoConfig[data.level]({
      message: data.message,
      context: data.context,
    });
  } else {
    pinoConfig[data.level]({
      message: data.message,
    });
  }
}

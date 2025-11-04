import { ZodError } from "zod";

/**
 * @typedef ValidationError
 * @property {"string"} message
 * @property {number} code http response code, usually 400
 * @property {Record<string, string>} details
 */

/**
 * @typedef ValidationErrorResponse
 * @property {"fail"} status
 * @property {ValidationError} errors
 */

/**
 * Validate user input
 *
 * @param {import('zod/v3').AnyZodObject} schema
 */
export function validateInput(schema) {
  /**
   * @param {import('express').Request} req
   * @param {import('express').Response<ValidationErrorResponse>} res
   * @param {import('express').NextFunction} next
   */
  return async (req, res, next) => {
    try {
      schema.parse(req.body);
      return next();
    } catch (error) {
      if (error instanceof ZodError) {
        console.log(error.issues);
        const errorDetails = error.issues.reduce(
          (acc, issue) => {
            const key = issue.path[0] || "general";
            acc[key] = issue.message;
            return acc;
          },
          {},
        );

        return res.status(400).send({
          status: "fail",
          errors: {
            message: "validation errors",
            code: 400,
            details: errorDetails,
          },
        });
      }
    }
  };
}

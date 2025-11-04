import { z } from "zod";

export const createJobSchema = z.object({
  recipient: z
    .string("Recipient must be string")
    .trim()
    .min(1, "Recipient is required"),
  channel: z.enum(["email", "sms"]),
  message: z
    .string("Message must be string")
    .trim()
    .min(1, "Message is required"),
  idempotency_key: z
    .string("Idempotency key should be string")
    .trim()
    .optional(),
});

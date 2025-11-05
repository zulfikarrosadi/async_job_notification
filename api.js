import express from "express";
import "dotenv/config";
import { handleCreateJob, handleObservability } from "./api-handler/handler.js";
import { validateInput } from "./api-handler/middleware.js";
import { createJobSchema } from "./api-handler/schema-validation.js";

const app = express();

app.use(express.json());

app.post("/api/notifications", validateInput(createJobSchema), handleCreateJob);
app.get("/internal/queue/stats", handleObservability);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`app running at ${PORT}`));

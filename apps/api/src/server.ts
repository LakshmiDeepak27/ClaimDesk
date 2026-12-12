import cors from "cors";
import express from "express";
import { db } from "./db.js";
import { createRouter } from "./routes.js";
import { resetDatabase } from "./reset.js";
import { istNow } from "./time.js";

const app = express();
const port = Number(process.env.PORT ?? 4000);

app.use(cors());
app.use("/api", createRouter(db));

// Liveness probe: verifies the process is up and SQLite is reachable.
app.get("/api/health", (_req, res) => {
  try {
    db.prepare("SELECT 1 AS ok").get();
    res.json({
      status: "ok",
      service: "claimora-api",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: "degraded",
      service: "claimora-api",
      database: "unavailable",
      detail: error instanceof Error ? error.message : "unknown error",
      timestamp: new Date().toISOString(),
    });
  }
});

// Transactional data reset: drop + recreate + re-seed in one transaction.
// Dev/admin utility only — business workflows are implemented in later levels.
app.post("/api/admin/reset", (_req, res) => {
  try {
    const counts = resetDatabase(db);
    res.json({
      status: "ok",
      reset: true,
      counts,
      timestamp: istNow(),
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      reset: false,
      detail: error instanceof Error ? error.message : "unknown error",
    });
  }
});

app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port}`);
});

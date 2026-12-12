import cors from "cors";
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { getDb } from "./db.js";
import { createRouter } from "./routes.js";
import { resetDatabase } from "./reset.js";
import { istNow } from "./time.js";
import { runSlaJob } from "./triage.js";
import type { TranslationProviderConfig } from "./translator.js";

export function createApp(
  database: DatabaseSync,
  options: { photoDir?: string; translationConfig?: TranslationProviderConfig | null } = {},
): express.Express {
  const app = express();
  app.use(cors());
  app.use("/api", createRouter(database, options));

  // Liveness probe: verifies the process is up and SQLite is reachable.
  app.get("/api/health", (_req, res) => {
    try {
      database.prepare("SELECT 1 AS ok").get();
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
  app.post("/api/admin/reset", (_req, res) => {
    try {
      const counts = resetDatabase(database, options.photoDir);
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

  // On-demand SLA processor (Level 2 Part B5 / Part C API contract).
  app.post("/api/admin/run-sla", (req, res) => {
    try {
      const givenNow = typeof req.body?.now === "string" ? req.body.now : undefined;
      const result = runSlaJob(database, givenNow);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : "SLA run failed",
      });
    }
  });

  // Return JSON rather than Express's default HTML error pages on malformed payloads or unexpected errors.
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON request body" });
      return;
    }
    console.error("[api] unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const app = createApp(getDb());
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => {
    console.log(`[api] listening on http://localhost:${port}`);
  });
}

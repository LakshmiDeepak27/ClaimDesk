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
import type { CopilotRouteOptions } from "./copilot/routes.js";

export function createApp(
  database: DatabaseSync,
  options: {
    photoDir?: string;
    translationConfig?: TranslationProviderConfig | null;
    copilot?: CopilotRouteOptions;
  } = {},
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

export function startSlaScheduler(
  db: DatabaseSync,
  intervalMs = Number(process.env.CLAIMDESK_SLA_INTERVAL_MS ?? 900_000),
): ReturnType<typeof setInterval> | null {
  if (!Number.isFinite(intervalMs) || intervalMs < 50) return null;
  const timer = setInterval(() => {
    try {
      const res = runSlaJob(db);
      if (res.actions.length > 0) {
        console.log(`[sla] automated tick applied ${res.actions.length} action(s) at ${res.now}`);
      }
    } catch (err) {
      console.error("[sla] scheduled tick failed:", err);
    }
  }, intervalMs);
  timer.unref();
  return timer;
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const db = getDb();
  const app = createApp(db);
  const port = Number(process.env.PORT ?? 4000);
  startSlaScheduler(db);
  app.listen(port, () => {
    console.log(`[api] listening on http://localhost:${port}`);
  });
}

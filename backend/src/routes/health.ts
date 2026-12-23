import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { buildOpenApiSpec } from "../lib/openapi.js";

export function createHealthRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "trendykar-backend",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  router.get("/ready", (_req, res) => {
    try {
      db.prepare("SELECT 1 AS ok").get();
      res.json({ status: "ready", database: "connected" });
    } catch {
      res.status(503).json({ status: "degraded", database: "unavailable" });
    }
  });

  router.get("/api/openapi.json", (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  return router;
}

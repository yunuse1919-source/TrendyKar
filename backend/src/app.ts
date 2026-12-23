import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import type { DatabaseSync } from "node:sqlite";
import type { AppConfig } from "./config.js";
import { createRequireAuth, requireActiveAccess } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createAnalyzeRouter, createHistoryRouters } from "./routes/analyze.js";
import { createAuthRouter } from "./routes/auth.js";
import { createHealthRouter } from "./routes/health.js";
import { createMeRouter } from "./routes/me.js";
import { createWatchlistRouter } from "./routes/watchlist.js";
import { createWebhooksRouter } from "./routes/webhooks.js";

export function createApp(db: DatabaseSync, config: AppConfig): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(helmet());

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true); // curl / server-to-server / webhooks
        if (origin.startsWith("chrome-extension://")) return callback(null, true);
        if (config.allowedOriginsList.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Shopier-Signature", "X-Event-Id"],
      maxAge: 600,
    }),
  );

  app.use(
    express.json({
      limit: "256kb",
      verify(req, _res, buf) {
        (req as express.Request).rawBody = Buffer.from(buf);
      },
    }),
  );

  const isTest = config.NODE_ENV === "test";
  const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 10000 : 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Çok fazla istek gönderdiniz. Lütfen biraz sonra tekrar deneyin.", code: "RATE_LIMITED" },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 10000 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Çok fazla giriş denemesi. Lütfen 15 dakika sonra tekrar deneyin.", code: "AUTH_RATE_LIMITED" },
  });

  app.use(generalLimiter);

  const requireAuth = createRequireAuth(db, config.JWT_SECRET);
  const { analysesRouter, productsRouter } = createHistoryRouters(db);

  // Public & probes
  app.use(createHealthRouter(db));
  app.use("/api/auth", authLimiter, createAuthRouter(db, config));
  app.use("/api/webhooks", createWebhooksRouter(db, config));

  // Authenticated
  app.use("/api/me", requireAuth, createMeRouter(db));
  app.use("/api/analyze", requireAuth, requireActiveAccess, createAnalyzeRouter(db, config));
  app.use("/api/analyses", requireAuth, analysesRouter);
  app.use("/api/products", requireAuth, productsRouter);
  app.use("/api/watchlist", requireAuth, createWatchlistRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

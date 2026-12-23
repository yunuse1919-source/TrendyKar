import type { ErrorRequestHandler, RequestHandler } from "express";
import { isAppError } from "../lib/errors.js";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: `Endpoint bulunamadı: ${req.method} ${req.path}`,
    code: "NOT_FOUND",
  });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (isAppError(err)) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }

  // Handle malformed JSON from express.json()
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: "Geçersiz JSON formatı.", code: "INVALID_JSON" });
    return;
  }

  if (process.env.NODE_ENV !== "test") {
    console.error("[trendykar-backend] Unhandled error:", err);
  }
  res.status(500).json({
    error: "Sunucuda beklenmeyen bir hata oluştu.",
    code: "INTERNAL_ERROR",
  });
};

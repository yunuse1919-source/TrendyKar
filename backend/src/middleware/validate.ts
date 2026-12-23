import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodTypeAny } from "zod";
import { AppError } from "../lib/errors.js";

export function validateBody<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const field = firstIssue?.path.length ? `${firstIssue.path.join(".")}: ` : "";
      next(new AppError(400, `${field}${firstIssue?.message ?? "Geçersiz istek gövdesi."}`, "VALIDATION_ERROR"));
      return;
    }
    req.body = parsed.data;
    next();
  };
}

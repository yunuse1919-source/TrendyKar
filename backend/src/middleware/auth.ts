import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { DatabaseSync } from "node:sqlite";
import { evaluateAccess } from "../db.js";
import { verifyJwt } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import type { UserRow } from "../types.js";

declare global {
  namespace Express {
    interface Request {
      userRow?: UserRow;
      rawBody?: Buffer;
    }
  }
}

export function createRequireAuth(db: DatabaseSync, jwtSecret: string): RequestHandler {
  const selectUserById = db.prepare("SELECT * FROM users WHERE id = ?");

  return (req: Request, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      next(new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED"));
      return;
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyJwt(token, jwtSecret);
    if (!payload) {
      next(new AppError(401, "Oturum süreniz dolmuş veya token geçersiz.", "INVALID_TOKEN"));
      return;
    }

    const user = selectUserById.get(payload.sub) as UserRow | undefined;
    if (!user) {
      next(new AppError(401, "Kullanıcı hesabı bulunamadı.", "USER_NOT_FOUND"));
      return;
    }

    req.userRow = user;
    next();
  };
}

export const requireActiveAccess: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.userRow) {
    next(new AppError(401, "Oturum açmanız gerekiyor.", "UNAUTHORIZED"));
    return;
  }

  const access = evaluateAccess(req.userRow);
  if (!access.allowed) {
    next(new AppError(402, access.reason ?? "Aboneliğiniz aktif değil.", "SUBSCRIPTION_REQUIRED"));
    return;
  }

  next();
};

import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { verifyHmacSha256 } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import type { UserRow } from "../types.js";

const shopierPayloadSchema = z.object({
  eventId: z.string().min(1).max(128).optional(),
  orderId: z.string().min(1).max(128).optional(),
  email: z.string().trim().toLowerCase().email(),
  status: z.enum(["success", "paid", "completed", "refunded", "cancelled"]).default("success"),
});

export function createWebhooksRouter(db: DatabaseSync, config: AppConfig): Router {
  const router = Router();

  const findEvent = db.prepare("SELECT event_id FROM webhook_events WHERE event_id = ?");
  const insertEvent = db.prepare(
    "INSERT INTO webhook_events (event_id, provider, email, payload_json, processed_at) VALUES (?, 'shopier', ?, ?, ?)",
  );
  const findUserByEmail = db.prepare("SELECT * FROM users WHERE email = ?");
  const activateSub = db.prepare(`
    UPDATE users
    SET subscription_status = 'ACTIVE',
        subscription_renews_at = ?,
        updated_at = ?
    WHERE id = ?
  `);
  const expireSub = db.prepare(`
    UPDATE users
    SET subscription_status = 'EXPIRED',
        updated_at = ?
    WHERE id = ?
  `);

  router.post("/shopier", (req, res) => {
    const signature = String(req.headers["x-shopier-signature"] || "");
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!verifyHmacSha256(rawBody, signature, config.SHOPIER_WEBHOOK_SECRET)) {
      throw new AppError(401, "Geçersiz webhook imzası.", "INVALID_SIGNATURE");
    }

    const parsed = shopierPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "Geçersiz Shopier webhook verisi.", "VALIDATION_ERROR");
    }

    const payload = parsed.data;
    const headerEventId = typeof req.headers["x-event-id"] === "string" ? req.headers["x-event-id"].trim() : "";
    const eventId = payload.eventId || payload.orderId || headerEventId;
    if (!eventId) {
      throw new AppError(400, "eventId veya orderId zorunludur.", "MISSING_EVENT_ID");
    }

    db.exec("BEGIN IMMEDIATE");
    try {
      const seen = findEvent.get(eventId) as { event_id: string } | undefined;
      if (seen) {
        db.exec("COMMIT");
        res.json({ ok: true, duplicate: true, eventId });
        return;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const user = findUserByEmail.get(payload.email) as UserRow | undefined;

      insertEvent.run(eventId, payload.email, rawBody.toString("utf8"), nowIso);

      if (!user) {
        db.exec("COMMIT");
        res.status(202).json({ ok: true, matched: false, eventId, message: "E-posta ile eşleşen kullanıcı bulunamadı." });
        return;
      }

      if (payload.status === "refunded" || payload.status === "cancelled") {
        expireSub.run(nowIso, user.id);
        db.exec("COMMIT");
        res.json({ ok: true, matched: true, eventId, subscriptionStatus: "EXPIRED" });
        return;
      }

      // Erken yenilemede kalan süreyi kaybetmemek için max(now, existingRenewsAt) üzerine ekle.
      const existingRenewsMs = user.subscription_renews_at ? new Date(user.subscription_renews_at).getTime() : 0;
      const baseMs = Math.max(now.getTime(), Number.isFinite(existingRenewsMs) ? existingRenewsMs : 0);
      const nextRenewsIso = new Date(baseMs + config.SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

      activateSub.run(nextRenewsIso, nowIso, user.id);
      db.exec("COMMIT");

      res.json({
        ok: true,
        matched: true,
        eventId,
        subscriptionStatus: "ACTIVE",
        subscriptionRenewsAt: nextRenewsIso,
      });
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  });

  return router;
}

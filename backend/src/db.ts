import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CostDefaults, UserPublic, UserRow, WatchlistItem } from "./types.js";

export const DEFAULT_COST_DEFAULTS: CostDefaults = {
  commissionRatePercent: 20,
  shippingCost: 75,
  packagingCost: 10,
  vatRatePercent: 20,
  otherCostFixed: 0,
  otherCostPercent: 0,
};

export function createDatabase(databasePath: string): DatabaseSync {
  if (databasePath !== ":memory:") {
    const dir = path.dirname(path.resolve(databasePath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  runMigrations(db);
  return db;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      subscription_status TEXT NOT NULL CHECK (subscription_status IN ('TRIAL', 'ACTIVE', 'EXPIRED')) DEFAULT 'TRIAL',
      trial_ends_at TEXT,
      subscription_renews_at TEXT,
      commission_rate_percent REAL NOT NULL DEFAULT 20,
      shipping_cost REAL NOT NULL DEFAULT 75,
      packaging_cost REAL NOT NULL DEFAULT 10,
      vat_rate_percent REAL NOT NULL DEFAULT 20,
      other_cost_fixed REAL NOT NULL DEFAULT 0,
      other_cost_percent REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT,
      product_url TEXT NOT NULL,
      product_name TEXT NOT NULL,
      brand TEXT,
      category TEXT,
      sale_price REAL NOT NULL,
      product_cost REAL NOT NULL,
      net_profit REAL NOT NULL,
      margin_percent REAL NOT NULL,
      roi_percent REAL NOT NULL,
      score INTEGER NOT NULL,
      verdict TEXT NOT NULL,
      seller_count INTEGER,
      rating REAL,
      review_count INTEGER,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_analyses_user_created ON analyses(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS price_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT NOT NULL,
      sale_price REAL NOT NULL,
      seller_count INTEGER,
      review_count INTEGER,
      rating REAL,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_product_time ON price_snapshots(product_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS watchlist (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      product_url TEXT NOT NULL,
      product_name TEXT NOT NULL,
      brand TEXT,
      category TEXT,
      image_url TEXT,
      sale_price REAL,
      product_cost REAL,
      net_profit REAL,
      margin_percent REAL,
      roi_percent REAL,
      seller_count INTEGER,
      rating REAL,
      review_count INTEGER,
      note TEXT NOT NULL DEFAULT '',
      saved_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      event_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      email TEXT,
      payload_json TEXT NOT NULL,
      processed_at TEXT NOT NULL
    );
  `);
}

export function toUserPublic(row: UserRow): UserPublic {
  return {
    id: row.id,
    email: row.email,
    subscriptionStatus: row.subscription_status,
    trialEndsAt: row.trial_ends_at,
    subscriptionRenewsAt: row.subscription_renews_at,
    createdAt: row.created_at,
  };
}

export function toCostDefaults(row: UserRow): CostDefaults {
  return {
    commissionRatePercent: row.commission_rate_percent,
    shippingCost: row.shipping_cost,
    packagingCost: row.packaging_cost,
    vatRatePercent: row.vat_rate_percent,
    otherCostFixed: row.other_cost_fixed,
    otherCostPercent: row.other_cost_percent,
  };
}

export function evaluateAccess(row: UserRow, nowMs = Date.now()): { allowed: boolean; reason: string | null } {
  if (row.subscription_status === "TRIAL") {
    if (!row.trial_ends_at) return { allowed: false, reason: "Deneme süresi bilgisi bulunamadı." };
    const endsMs = new Date(row.trial_ends_at).getTime();
    if (endsMs > nowMs) return { allowed: true, reason: null };
    return { allowed: false, reason: "3 günlük ücretsiz deneme süreniz doldu." };
  }

  if (row.subscription_status === "ACTIVE") {
    if (!row.subscription_renews_at) return { allowed: true, reason: null };
    const renewsMs = new Date(row.subscription_renews_at).getTime();
    if (renewsMs > nowMs) return { allowed: true, reason: null };
    return { allowed: false, reason: "Aboneliğinizin süresi doldu." };
  }

  return { allowed: false, reason: "Aktif bir aboneliğiniz bulunmuyor." };
}

export function rowToWatchlistItem(row: Record<string, unknown>): WatchlistItem {
  return {
    productId: String(row.product_id),
    productUrl: String(row.product_url),
    productName: String(row.product_name),
    brand: row.brand === null ? null : String(row.brand),
    category: row.category === null ? null : String(row.category),
    imageUrl: row.image_url === null ? null : String(row.image_url),
    salePrice: row.sale_price === null ? null : Number(row.sale_price),
    productCost: row.product_cost === null ? null : Number(row.product_cost),
    netProfit: row.net_profit === null ? null : Number(row.net_profit),
    marginPercent: row.margin_percent === null ? null : Number(row.margin_percent),
    roiPercent: row.roi_percent === null ? null : Number(row.roi_percent),
    sellerCount: row.seller_count === null ? null : Number(row.seller_count),
    rating: row.rating === null ? null : Number(row.rating),
    reviewCount: row.review_count === null ? null : Number(row.review_count),
    note: String(row.note ?? ""),
    savedAt: String(row.saved_at),
    updatedAt: String(row.updated_at),
  };
}

export function extractProductIdFromUrl(url: string): string | null {
  const match = url.match(/-p-(\d+)/);
  return match?.[1] ?? null;
}

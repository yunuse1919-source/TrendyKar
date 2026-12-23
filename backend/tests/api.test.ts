import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDatabase } from "../src/db.js";
import { computeHmacSha256Hex } from "../src/lib/crypto.js";

describe("TrendyKâr API integration", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_PATH: ":memory:",
    JWT_SECRET: "test-jwt-secret-key-at-least-32-chars-long",
    SHOPIER_WEBHOOK_SECRET: "test-shopier-secret-key",
    TRIAL_DAYS: "3",
    SUBSCRIPTION_DAYS: "30",
  });

  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createDatabase(":memory:");
    app = createApp(db, config);
  });

  async function signup(email = "seller@example.com", password = "password123") {
    const res = await request(app).post("/api/auth/signup").send({ email, password });
    expect(res.status).toBe(201);
    return res.body as { token: string; user: { id: string; email: string; subscriptionStatus: string } };
  }

  it("exposes health, readiness, and OpenAPI spec", async () => {
    const h = await request(app).get("/health");
    expect(h.status).toBe(200);
    expect(h.body.status).toBe("ok");

    const r = await request(app).get("/ready");
    expect(r.status).toBe(200);
    expect(r.body.database).toBe("connected");

    const doc = await request(app).get("/api/openapi.json");
    expect(doc.status).toBe(200);
    expect(doc.body.openapi).toBe("3.0.3");
  });

  it("handles signup, duplicate email, login, invalid login, and /api/me auth", async () => {
    const { token, user } = await signup("Test@Example.com", "secret123");
    expect(user.email).toBe("test@example.com");
    expect(user.subscriptionStatus).toBe("TRIAL");

    const dup = await request(app).post("/api/auth/signup").send({ email: "test@example.com", password: "secret123" });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("EMAIL_EXISTS");

    const badLogin = await request(app).post("/api/auth/login").send({ email: "test@example.com", password: "wrong" });
    expect(badLogin.status).toBe(401);

    const okLogin = await request(app).post("/api/auth/login").send({ email: "test@example.com", password: "secret123" });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.token).toBeTruthy();

    const noAuth = await request(app).get("/api/me");
    expect(noAuth.status).toBe(401);

    const me = await request(app).get("/api/me").set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.access.allowed).toBe(true);
    expect(me.body.costDefaults.commissionRatePercent).toBe(20);
  });

  it("updates cost defaults via PATCH /api/me and rejects invalid ranges", async () => {
    const { token } = await signup();

    const badPatch = await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ commissionRatePercent: 150 });
    expect(badPatch.status).toBe(400);

    const goodPatch = await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ commissionRatePercent: 17.5, shippingCost: 89 });
    expect(goodPatch.status).toBe(200);
    expect(goodPatch.body.costDefaults.commissionRatePercent).toBe(17.5);
    expect(goodPatch.body.costDefaults.shippingCost).toBe(89);
  });

  it("analyzes products, persists history, and returns price time-series", async () => {
    const { token } = await signup();

    const analyzeRes = await request(app)
      .post("/api/analyze")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productUrl: "https://www.trendyol.com/brand/test-product-p-987654321",
        productName: "Test Kulaklık",
        salePrice: 750,
        productCost: 300,
        rating: 4.7,
        reviewCount: 420,
        sellerCount: 4,
        otherSellers: [{ name: "Rakip 1", price: 739, rating: 9.2, freeShipping: true }],
      });

    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.analysisId).toBeTruthy();
    expect(analyzeRes.body.profit.netProfit).toBeGreaterThan(0);
    expect(analyzeRes.body.score.score).toBeGreaterThanOrEqual(0);
    expect(analyzeRes.body.sellerSummary.lowestPrice).toBe(739);
    expect(analyzeRes.body.aiComment).toBeTruthy();

    const listRes = await request(app).get("/api/analyses").set("Authorization", `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.total).toBe(1);
    expect(listRes.body.items[0].productId).toBe("987654321");

    const histRes = await request(app).get("/api/products/987654321/history").set("Authorization", `Bearer ${token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.points).toHaveLength(1);
    expect(histRes.body.points[0].salePrice).toBe(750);
  });

  it("blocks expired trial users with 402 and reactivates via signed idempotent Shopier webhook", async () => {
    const { token, user } = await signup("pay@example.com");

    // Force trial expiration in DB
    db.prepare("UPDATE users SET trial_ends_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", user.id);

    const blocked = await request(app)
      .post("/api/analyze")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productUrl: "https://www.trendyol.com/a/b-p-123",
        productName: "Ürün",
        salePrice: 500,
        productCost: 200,
      });
    expect(blocked.status).toBe(402);
    expect(blocked.body.code).toBe("SUBSCRIPTION_REQUIRED");

    // Unsigned / bad signature webhook rejected
    const rawWebhook = JSON.stringify({ eventId: "evt_001", email: "pay@example.com", status: "success" });
    const badSig = await request(app)
      .post("/api/webhooks/shopier")
      .set("Content-Type", "application/json")
      .set("X-Shopier-Signature", "invalid-sig")
      .send(rawWebhook);
    expect(badSig.status).toBe(401);

    // Valid signature activates subscription
    const sig = computeHmacSha256Hex(rawWebhook, config.SHOPIER_WEBHOOK_SECRET);
    const okWebhook = await request(app)
      .post("/api/webhooks/shopier")
      .set("Content-Type", "application/json")
      .set("X-Shopier-Signature", sig)
      .send(rawWebhook);
    expect(okWebhook.status).toBe(200);
    expect(okWebhook.body.subscriptionStatus).toBe("ACTIVE");
    const firstRenewAt = okWebhook.body.subscriptionRenewsAt;

    // Duplicate webhook is idempotent (does not double-extend)
    const dupWebhook = await request(app)
      .post("/api/webhooks/shopier")
      .set("Content-Type", "application/json")
      .set("X-Shopier-Signature", sig)
      .send(rawWebhook);
    expect(dupWebhook.status).toBe(200);
    expect(dupWebhook.body.duplicate).toBe(true);

    const meAfter = await request(app).get("/api/me").set("Authorization", `Bearer ${token}`);
    expect(meAfter.body.access.allowed).toBe(true);
    expect(meAfter.body.user.subscriptionRenewsAt).toBe(firstRenewAt);
  });

  it("supports full Watchlist CRUD", async () => {
    const { token } = await signup();

    const create = await request(app)
      .post("/api/watchlist")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "555111",
        productUrl: "https://www.trendyol.com/m/u-p-555111",
        productName: "Aday Ürün",
        salePrice: 400,
        productCost: 150,
        note: "Toptancı X",
      });
    expect(create.status).toBe(201);
    expect(create.body.item.note).toBe("Toptancı X");

    const patch = await request(app)
      .patch("/api/watchlist/555111")
      .set("Authorization", `Bearer ${token}`)
      .send({ note: "Toptancı Y - 140 TL" });
    expect(patch.status).toBe(200);
    expect(patch.body.item.note).toBe("Toptancı Y - 140 TL");

    const list = await request(app).get("/api/watchlist").set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);

    const del = await request(app).delete("/api/watchlist/555111").set("Authorization", `Bearer ${token}`);
    expect(del.status).toBe(200);

    const delAgain = await request(app).delete("/api/watchlist/555111").set("Authorization", `Bearer ${token}`);
    expect(delAgain.status).toBe(404);
  });

  it("returns clean 400 for malformed JSON and 404 for unknown routes", async () => {
    const badJson = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{not valid json");
    expect(badJson.status).toBe(400);
    expect(badJson.body.code).toBe("INVALID_JSON");

    const missing = await request(app).get("/api/does-not-exist");
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
  });
});

// Limit PostgreSQL WebAssembly compilation memory on the free sandbox instance.
const memoryFlags = ["--max-old-space-size=96", "--no-wasm-tier-up", "--wasm-num-compilation-tasks=1", "--liftoff-only"];
if (process.env.RENDER_EXTERNAL_URL && !memoryFlags.every((flag) => process.execArgv.includes(flag))) {
    process.execve(process.execPath, [process.execPath, ...memoryFlags, __filename], process.env);
}
const express = require("express");
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID, timingSafeEqual } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { installMono, monoMode } = require("../mono-payments");

async function start() {
    const origin = new URL(process.env.RENDER_EXTERNAL_URL || process.env.MONO_TEST_ORIGIN).origin;
    const key = process.env.MONO_SANDBOX_ACCESS_KEY;
    if (!key || key.length < 32 || process.env.DATABASE_URL || process.env.MONO_API_TOKEN ||
        process.env.MONO_CHECKOUT_ENABLED === "true") throw new Error("Invalid isolated sandbox configuration.");

    const env = { ...process.env, MONO_TEST_ORIGIN: origin, MONO_ISOLATED_DATABASE: "true" };
    const db = new PGlite();
    await db.exec(`
        CREATE TABLE IF NOT EXISTS market_listings (id uuid PRIMARY KEY,owner_id uuid,status text,vin text,
            published_at timestamptz,expires_at timestamptz,updated_at timestamptz);
        CREATE TABLE garage_cars (id uuid PRIMARY KEY,owner_id uuid,vin text,mileage int,services jsonb);
        CREATE TABLE IF NOT EXISTS subscription_plans (id uuid PRIMARY KEY,is_active bool,price_uah numeric);
        CREATE TABLE IF NOT EXISTS business_profiles (id uuid PRIMARY KEY,owner_id uuid,subscription_plan_id uuid,
            complimentary_subscription bool,is_deleted bool,subscription_started_at timestamptz,
            subscription_expires_at timestamptz,updated_at timestamptz);
        CREATE TABLE IF NOT EXISTS service_history_purchases (id uuid PRIMARY KEY,user_id uuid,listing_id uuid,
            order_id text,amount_uah int,status text,paid_at timestamptz, UNIQUE(user_id,listing_id));
    `);
    await db.exec(readFileSync(require.resolve("../migrations/20261207-mono-orders.sql"), "utf8"));

    let queue = Promise.resolve();
    async function connect() {
        const next = queue;
        let release;
        queue = new Promise((resolve) => { release = resolve; });
        await next;
        return { query: db.query.bind(db), release };
    }
    const buyer = "00000000-0000-4000-8000-000000000001";
    const externalSeller = "00000000-0000-4000-8000-000000000002";
    const app = express();
    function requireAuth(req, res, next) {
        const expected = Buffer.from("Bearer " + key);
        const received = Buffer.from(req.get("Authorization") || "");
        if (received.length !== expected.length || !timingSafeEqual(received, expected)) return res.sendStatus(401);
        req.user = { userId: buyer };
        next();
    }
    const verifiedCallbacks = new Map();
    app.use("/api/payments/mono/callback", express.raw({ type: "application/json", limit: "64kb" }));
    app.post("/api/payments/mono/callback", (req, res, next) => {
        res.on("finish", () => {
            if (res.statusCode !== 200 || !Buffer.isBuffer(req.body)) return;
            try {
                const payment = JSON.parse(req.body);
                if (payment.status !== "success") return;
                if (verifiedCallbacks.size >= 25) verifiedCallbacks.delete(verifiedCallbacks.keys().next().value);
                verifiedCallbacks.set(payment.invoiceId, { body: req.body, signature: req.get("X-Sign") });
            } catch {
                // Invalid payloads never reach this point with HTTP 200.
            }
        });
        next();
    });
    app.use(express.json({ limit: "16kb" }));
    installMono({ app, pool: { connect }, requireAuth, origin, env });
    app.get("/", (_req, res) => res.json({ service: "royal-garage-mono-sandbox", postgres: "isolated",
        migration: "20261207-mono-orders", bank: monoMode(env, origin) === "test" ? "configured" : "token_required" }));
    app.get(["/market.html", "/seller.html", "/business-profile.html"], (_req, res) => res
        .set("Cache-Control", "no-store").send("Royal Garage sandbox. Повернення з mono не підтверджує оплату."));

    app.post("/sandbox/fixtures", requireAuth, async (_req, res) => {
        const client = await connect();
        try {
            const listing = randomUUID(), history = randomUUID(), plan = randomUUID(), business = randomUUID();
            await client.query("BEGIN");
            await client.query("INSERT INTO market_listings (id,owner_id,status) VALUES ($1,$2,'pending_payment'),($3,$4,'active')",
                [listing, buyer, history, externalSeller]);
            await client.query("UPDATE market_listings SET vin=$1 WHERE id=$2", ["SANDBOXHISTORY", history]);
            await client.query("INSERT INTO garage_cars VALUES ($1,$2,$3,$4,$5)",
                [randomUUID(), externalSeller, "SANDBOXHISTORY", 10000, JSON.stringify([{ isPublic: true, title: "Sandbox service" }])]);
            await client.query("INSERT INTO subscription_plans VALUES ($1,true,1500)", [plan]);
            await client.query("INSERT INTO business_profiles(id,owner_id,subscription_plan_id,complimentary_subscription,is_deleted) VALUES ($1,$2,$3,false,false)", [business,buyer,plan]);
            await client.query("COMMIT");
            res.status(201).json({ listing, history, plan, business });
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    });
    app.get("/sandbox/orders/:id", requireAuth, async (req, res) => {
        const client = await connect();
        try {
            const { rows: [order] } = await client.query(
                `SELECT o.state,o.activated_at,
                         m.status AS listing_status,b.subscription_expires_at,h.paid_at AS history_paid_at
                   FROM mono_payment_orders o
                   LEFT JOIN market_listings m ON m.id=o.target_id
                   LEFT JOIN business_profiles b ON b.id=o.target_id
                   LEFT JOIN service_history_purchases h ON h.listing_id=o.target_id AND h.user_id=o.buyer_id
                  WHERE o.id::text=$1 AND o.buyer_id=$2`, [req.params.id,buyer]);
            if (!order) return res.sendStatus(404);
            res.json(order);
        } finally {
            client.release();
        }
    });
    const port = Number(process.env.PORT || 10000);
    app.post("/sandbox/replay/:id", requireAuth, async (req, res) => {
        const client = await connect();
        let order;
        try {
            ({ rows: [order] } = await client.query("SELECT invoice_id FROM mono_payment_orders WHERE id::text=$1 AND buyer_id=$2",
                [req.params.id,buyer]));
        } finally {
            client.release();
        }
        const callback = verifiedCallbacks.get(order?.invoice_id);
        if (!callback) return res.sendStatus(404);
        const response = await fetch(`http://127.0.0.1:${port}/api/payments/mono/callback`, {
            method: "POST", headers: { "Content-Type": "application/json", "X-Sign": callback.signature },
            body: callback.body, signal: AbortSignal.timeout(10000)
        });
        res.sendStatus(response.status);
    });
    app.listen(port, "0.0.0.0", () => console.log("Royal Garage mono sandbox ready"));
}

start().catch((error) => {
    console.error("Sandbox startup failed:", error.code || error.message);
    process.exitCode = 1;
});

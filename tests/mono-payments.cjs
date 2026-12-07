const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync, randomUUID, sign } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const express = require("express");
const { installMono, monoMode } = require("../mono-payments");

test("isolated PostgreSQL: mono checkout, signed callback and final status", async (t) => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`
        CREATE TABLE market_listings (id uuid PRIMARY KEY,owner_id uuid,status text,vin text,published_at timestamptz,expires_at timestamptz,updated_at timestamptz);
        CREATE TABLE garage_cars (id uuid PRIMARY KEY,owner_id uuid,vin text,mileage int,services jsonb);
        CREATE TABLE subscription_plans (id uuid PRIMARY KEY,is_active bool,price_uah numeric);
        CREATE TABLE business_profiles (id uuid PRIMARY KEY,owner_id uuid,subscription_plan_id uuid,
            complimentary_subscription bool,is_deleted bool,subscription_started_at timestamptz,subscription_expires_at timestamptz,updated_at timestamptz);
        CREATE TABLE service_history_purchases (id uuid PRIMARY KEY,user_id uuid,listing_id uuid,order_id text,
            amount_uah int,status text,paid_at timestamptz, UNIQUE(user_id,listing_id));
    `);
    const migration = readFileSync(require.resolve("../migrations/20261207-mono-orders.sql"), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const bankKey = Buffer.from(publicKey.export({ type: "spki", format: "pem" })).toString("base64");
    const origin = "https://royal-staging.example";
    const env = { MONO_TEST_ENABLED: "true", MONO_TEST_ORIGIN: origin, MONO_ISOLATED_DATABASE: "true", MONO_TEST_TOKEN: "fake-sandbox-token" };
    assert.equal(monoMode(env, "https://royalgarage.com.ua"), null);
    assert.equal(monoMode({ ...env, MONO_TEST_TOKEN: "" }, origin), null);
    assert.equal(monoMode({ ...env, LIQPAY_CHECKOUT_ENABLED: "true" }, origin), null);
    assert.equal(monoMode(env, origin), "test");
    assert.equal(monoMode({ ...env, MONO_ISOLATED_DATABASE: "false" }, origin), null);
    const live = { MONO_CHECKOUT_ENABLED: "true", MONO_API_TOKEN: "fake-production-token" };
    assert.equal(monoMode(live, "https://royalgarage.com.ua"), "production");
    assert.equal(monoMode(live, origin), null);
    assert.equal(monoMode({ ...live, MONO_CHECKOUT_ENABLED: "false" }, "https://royalgarage.com.ua"), null);
    assert.equal(monoMode({ ...live, MONO_API_TOKEN: "", MONO_TEST_TOKEN: "fake-sandbox-token" },
        "https://royalgarage.com.ua"), null);
    const buyer = randomUUID();
    const other = randomUUID();
    const app = express();
    app.use("/api/payments/mono/callback", express.raw({ type: "application/json", limit: "64kb" }));
    app.use(express.json());
    const invoices = new Map();
    let created = 0;
    installMono({
        app, origin, env, requireAuth(req, res, next) { req.user = { userId: buyer }; next(); },
        pool: { async connect() { return { query: db.query.bind(db), release() {} }; } },
        async fetchBank(url, options) {
            assert.equal(options.headers["X-Token"], env.MONO_TEST_TOKEN);
            const target = new URL(url);
            if (target.pathname.endsWith("/pubkey")) return Response.json({ key: bankKey });
            if (target.pathname.endsWith("/status")) return Response.json(invoices.get(target.searchParams.get("invoiceId")));
            assert.equal(target.pathname, "/api/merchant/invoice/create");
            const body = JSON.parse(options.body);
            assert.equal(body.ccy, 980);
            assert.equal(body.paymentType, "debit");
            assert.equal(body.webHookUrl, origin + "/api/payments/mono/callback");
            const invoiceId = "test-invoice-" + ++created;
            invoices.set(invoiceId, { invoiceId, ccy: 980, amount: body.amount, status: "created" });
            return Response.json({ invoiceId, pageUrl: "https://pay.monobank.ua/" + invoiceId });
        }
    });
    const listener = await new Promise((resolve) => {
        const server = app.listen(0, "127.0.0.1", () => resolve(server));
    });
    t.after(() => new Promise((resolve) => listener.close(resolve)));
    const root = "http://127.0.0.1:" + listener.address().port + "/api/payments/mono/";
    const post = (endpoint, payload, signature) => fetch(root + endpoint, {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...(signature ? { "X-Sign": signature } : {}) },
        body: JSON.stringify(payload)
    });
    function callback(payment, signature) {
        return post("callback", payment, signature || sign("sha256", Buffer.from(JSON.stringify(payment)), privateKey).toString("base64"));
    }
    async function listing(owner, status = "pending_payment") {
        const id = randomUUID();
        await db.query("INSERT INTO market_listings(id,owner_id,status) VALUES ($1,$2,$3)", [id, owner, status]);
        return id;
    }
    async function order(service, payload) {
        const response = await post(service, { ...payload, amount: 1 });
        assert.equal(response.status, 200);
        const result = await response.json();
        return (await db.query("SELECT * FROM mono_payment_orders WHERE id=$1", [result.orderId])).rows[0];
    }

    const first = await listing(buyer);
    assert.equal((await post("listing", { listingId: await listing(buyer, "active") })).status, 409);
    const pending = await order("listing", { listingId: first });
    assert.equal(pending.amount_minor, 15000);
    assert.equal((await order("listing", { listingId: first })).id, pending.id);
    const paid = { ...invoices.get(pending.invoice_id), status: "success", finalAmount: 15000 };
    assert.equal((await callback(paid, "dGVzdA==")).status, 400);
    assert.equal((await callback({ ...paid, amount: 1 })).status, 400);
    assert.equal((await callback({ ...paid, ccy: 840 })).status, 400);
    assert.equal((await callback({ ...paid, invoiceId: "unknown" })).status, 404);
    assert.equal((await callback({ ...paid, finalAmount: 14999 })).status, 400);
    invoices.set(pending.invoice_id, paid);
    assert.equal((await (await fetch(root + "status/" + pending.id)).json()).state, "created");
    assert.equal((await db.query("SELECT status FROM market_listings WHERE id=$1", [first])).rows[0].status, "pending_payment");
    assert.equal((await callback(paid)).status, 200);
    const publication = (await db.query("SELECT status,expires_at FROM market_listings WHERE id=$1", [first])).rows[0];
    assert.equal(publication.status, "active");
    assert.equal((await callback(paid)).status, 200);
    assert.deepEqual((await db.query("SELECT status,expires_at FROM market_listings WHERE id=$1", [first])).rows[0], publication);

    const failed = await order("listing", { listingId: await listing(buyer) });
    assert.equal((await callback({ ...invoices.get(failed.invoice_id), status: "failure" })).status, 200);
    assert.equal((await (await fetch(root + "status/" + failed.id)).json()).state, "failure");
    const expired = await order("listing", { listingId: await listing(buyer) });
    invoices.set(expired.invoice_id, { ...invoices.get(expired.invoice_id), status: "expired" });
    assert.equal((await (await fetch(root + "status/" + expired.id)).json()).state, "expired");
    for (const testOrder of [failed, expired]) {
        assert.equal((await db.query("SELECT status FROM market_listings WHERE id=$1", [testOrder.target_id])).rows[0].status, "pending_payment");
    }

    const historyListing = await listing(other, "active");
    const invoicesBeforeHistory = created;
    assert.equal((await post("history", { listingId: historyListing })).status, 409);
    await db.query("UPDATE market_listings SET vin=$1 WHERE id=$2", ["TESTVIN", historyListing]);
    await db.query("INSERT INTO garage_cars VALUES ($1,$2,$3,$4,$5)",
        [randomUUID(), other, "testvin", 10000, JSON.stringify([{ isPublic: false }])]);
    assert.equal((await post("history", { listingId: historyListing })).status, 409);
    assert.equal(created, invoicesBeforeHistory);
    await db.query("UPDATE garage_cars SET services=$1", [JSON.stringify([{ isPublic: true }, null])]);
    const history = await order("history", { listingId: historyListing });
    assert.equal(new URL(history.page_url).origin, "https://pay.monobank.ua");
    assert.equal(history.amount_minor, 5000);
    assert.equal((await callback({ ...invoices.get(history.invoice_id), status: "success", finalAmount: 5000 })).status, 200);
    assert.equal((await db.query("SELECT status FROM service_history_purchases")).rows[0].status, "paid");
    assert.equal((await post("history", { listingId: historyListing })).status, 409);

    const plan = randomUUID();
    await db.query("INSERT INTO subscription_plans VALUES ($1,true,1500)", [plan]);
    await db.query("INSERT INTO business_profiles(id,owner_id,subscription_plan_id,complimentary_subscription,is_deleted) VALUES ($1,$2,$3,true,false)", [randomUUID(),buyer,plan]);
    assert.equal((await post("business", { planId: plan })).status, 409);
    await db.query("UPDATE business_profiles SET complimentary_subscription=false");
    const business = await order("business", { planId: plan });
    assert.equal(business.amount_minor, 150000);
    assert.equal((await callback({ ...invoices.get(business.invoice_id), status: "success", finalAmount: 150000 })).status, 200);
    assert.ok((await db.query("SELECT subscription_expires_at FROM business_profiles")).rows[0].subscription_expires_at);
});

const { randomUUID, verify } = require("node:crypto");

const CURRENCY = 980;
const BANK = "https://api.monobank.ua";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FINAL = new Set(["success", "failure", "expired", "reversed"]);

const PRODUCTION_ORIGIN = "https://royalgarage.com.ua";

function monoMode(env, origin) {
    if (env.LIQPAY_CHECKOUT_ENABLED === "true") return null;
    if (origin === PRODUCTION_ORIGIN) {
        return env.MONO_CHECKOUT_ENABLED === "true" && env.MONO_API_TOKEN?.trim() ? "production" : null;
    }
    try {
        const address = new URL(origin);
        return env.MONO_TEST_ENABLED === "true" && env.MONO_ISOLATED_DATABASE === "true" &&
            Boolean(env.MONO_TEST_TOKEN?.trim()) && origin === env.MONO_TEST_ORIGIN &&
            address.origin === origin && address.protocol === "https:" &&
            !/(^|\.)royalgarage\.com\.ua$/i.test(address.hostname) ? "test" : null;
    } catch {
        return null;
    }
}

function validSignature(raw, signature, key) {
    if (!Buffer.isBuffer(raw) || typeof signature !== "string" ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || signature.length > 256) return false;
    try {
        return verify("sha256", raw, key, Buffer.from(signature, "base64"));
    } catch {
        return false;
    }
}

function matches(order, payment) {
    return Boolean(payment && order && order.invoice_id === payment.invoiceId &&
        order.amount_minor === payment.amount && order.currency === payment.ccy &&
        (payment.status !== "success" || payment.finalAmount === order.amount_minor));
}

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function transaction(pool, action) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await action(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function quote(db, service, user, target) {
    if (service === "business") {
        const { rows: [profile] } = await db.query(
            `SELECT bp.id, bp.subscription_plan_id AS plan_id, bp.complimentary_subscription,
                    bp.subscription_expires_at > NOW() AS current, sp.price_uah
               FROM business_profiles bp JOIN subscription_plans sp ON sp.id=bp.subscription_plan_id
              WHERE bp.owner_id=$1 AND sp.id=$2 AND sp.is_active AND NOT bp.is_deleted`,
            [user, target]
        );
        if (!profile) fail(404, "Тариф або бізнес-профіль не знайдено.");
        if (profile.complimentary_subscription || profile.current) fail(409, "Профіль уже має чинний доступ.");
        const amount = Math.round(Number(profile.price_uah) * 100);
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 2147483647) fail(409, "Цей тариф не потребує оплати.");
        return { target: profile.id, plan: profile.plan_id, amount, description: "Бізнес-профіль Royal Garage", destination: "/business-profile.html" };
    }

    const { rows: [listing] } = await db.query(
        "SELECT id, owner_id, status FROM market_listings WHERE id=$1", [target]
    );
    if (!listing) fail(404, "Оголошення не знайдено.");
    if (service === "listing") {
        if (String(listing.owner_id) !== String(user)) fail(403, "Немає доступу.");
        if (listing.status !== "pending_payment") fail(409, "Оголошення не очікує оплати.");
        return { target, amount: 15000, description: "Розміщення оголошення Royal Garage", destination: "/market.html" };
    }

    if (String(listing.owner_id) === String(user)) fail(409, "Для власника історія безкоштовна.");
    const access = await db.query(
        "SELECT 1 FROM service_history_purchases WHERE user_id=$1 AND listing_id=$2 AND status='paid'", [user, target]
    );
    if (access.rowCount) fail(409, "Історія вже оплачена.");
    return { target, amount: 5000, description: "Історія авто Royal Garage",
        destination: "/seller.html?sellerId=" + encodeURIComponent(listing.owner_id) + "&listingId=" + encodeURIComponent(target) };
}

async function activate(db, order) {
    let updated;
    if (order.service === "listing") {
        updated = await db.query(
            `UPDATE market_listings SET status='active', published_at=COALESCE(published_at,NOW()),
                 expires_at=GREATEST(expires_at,NOW())+INTERVAL '28 days', updated_at=NOW()
             WHERE id=$1 AND owner_id=$2 AND status='pending_payment'`, [order.target_id, order.buyer_id]
        );
    } else if (order.service === "business") {
        updated = await db.query(
            `UPDATE business_profiles SET subscription_started_at=CASE WHEN subscription_expires_at>NOW()
                    THEN subscription_started_at ELSE NOW() END,
                    subscription_expires_at=GREATEST(subscription_expires_at,NOW())+INTERVAL '30 days', updated_at=NOW()
              WHERE id=$1 AND owner_id=$2 AND subscription_plan_id=$3 AND NOT is_deleted
                AND NOT COALESCE(complimentary_subscription,false)`, [order.target_id, order.buyer_id, order.plan_id]
        );
    } else {
        updated = await db.query(
            `INSERT INTO service_history_purchases (id,user_id,listing_id,order_id,amount_uah,status,paid_at)
             VALUES ($1,$2,$3,$4,$5,'paid',NOW())
             ON CONFLICT (user_id,listing_id) DO UPDATE
                SET status='paid',paid_at=COALESCE(service_history_purchases.paid_at,NOW())`,
            [randomUUID(), order.buyer_id, order.target_id, "mono_" + order.id, order.amount_minor / 100]
        );
    }
    if (!updated.rowCount) fail(409, "Оплата потребує ручної звірки.");
}

async function applyPayment(db, payment) {
    const { rows: [order] } = await db.query(
        "SELECT * FROM mono_payment_orders WHERE invoice_id=$1 FOR UPDATE", [payment.invoiceId]
    );
    if (!order) fail(404, "Рахунок не знайдено.");
    if (!matches(order, payment)) fail(400, "Сума, валюта або рахунок не збігаються.");
    if (order.activated_at || !FINAL.has(payment.status)) return;
    if (payment.status === "success") {
        if (order.state !== "created") fail(409, "Оплата потребує ручної звірки.");
        await activate(db, order);
    }
    await db.query(
        `UPDATE mono_payment_orders SET state=$2,
             activated_at=CASE WHEN $2='success' THEN NOW() ELSE activated_at END WHERE id=$1`,
        [order.id, payment.status]
    );
}

function installMono({ app, pool, requireAuth, origin, env = process.env, fetchBank = fetch }) {
    async function bank(path, payload) {
        const response = await fetchBank(BANK + path, {
            method: payload ? "POST" : "GET", redirect: "error",
            headers: { "X-Token": monoMode(env, origin) === "test" ? env.MONO_TEST_TOKEN : env.MONO_API_TOKEN, "Content-Type": "application/json" },
            body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(7000)
        });
        if (!response.ok) fail(502, "Еквайринг mono недоступний.");
        return response.json();
    }

    const route = (action) => async (req, res) => {
        const mode = monoMode(env, origin);
        if (!mode || (mode === "production" && req.get("Host") !== new URL(PRODUCTION_ORIGIN).host)) {
            return res.sendStatus(404);
        }
        try {
            await action(req, res);
        } catch (error) {
            const status = error.status || 500;
            res.status(status).json({ ok: false, message: error.status ? error.message : "Помилка обробки оплати." });
        }
    };

    app.post("/api/payments/mono/callback", route(async (req, res) => {
        const { key } = await bank("/api/merchant/pubkey");
        if (!validSignature(req.body, req.get("X-Sign"), Buffer.from(key, "base64"))) fail(400, "Некоректний підпис.");
        let payment;
        try { payment = JSON.parse(req.body.toString("utf8")); } catch { fail(400, "Некоректний JSON."); }
        if (!payment || typeof payment.invoiceId !== "string") fail(400, "Немає номера рахунку.");
        await transaction(pool, (db) => applyPayment(db, payment));
        res.sendStatus(200);
    }));

    app.get("/api/payments/mono/status/:id", requireAuth, route(async (req, res) => {
        if (!UUID.test(req.params.id)) fail(400, "Некоректне замовлення.");
        const state = await transaction(pool, async (db) => {
            const { rows: [order] } = await db.query(
                "SELECT * FROM mono_payment_orders WHERE id=$1 AND buyer_id=$2 FOR UPDATE",
                [req.params.id, req.user.userId]
            );
            if (!order) fail(404, "Рахунок не знайдено.");
            if (order.state !== "created") return order.state;
            const result = await bank("/api/merchant/invoice/status?invoiceId=" + encodeURIComponent(order.invoice_id));
            if (!matches(order, result)) fail(502, "Рахунок потребує звірки.");
            if (result.status === "expired" || result.status === "failure" || result.status === "reversed") {
                await applyPayment(db, result);
                return result.status;
            }
            return "created";
        });
        res.set("Cache-Control", "no-store").json({ state });
    }));

    app.post("/api/payments/mono/:service", requireAuth, route(async (req, res) => {
        if (req.get("Origin") !== origin) fail(403, "Некоректне джерело запиту.");
        const { service } = req.params;
        const user = req.user.userId;
        const target = service === "business" ? req.body?.planId : req.body?.listingId;
        if (!["listing", "history", "business"].includes(service) || !UUID.test(target || "")) fail(400, "Некоректне замовлення.");
        const order = await transaction(pool, async (db) => {
            await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [user + ":" + service + ":" + target]);
            const price = await quote(db, service, user, target);
            const { rows: [pending] } = await db.query(
                "SELECT * FROM mono_payment_orders WHERE buyer_id=$1 AND target_id=$2 AND service=$3 AND state='created' FOR UPDATE",
                [user, price.target, service]
            );
            if (pending) {
                const state = await bank("/api/merchant/invoice/status?invoiceId=" + encodeURIComponent(pending.invoice_id));
                if (!matches(pending, state)) fail(502, "Рахунок потребує звірки.");
                if (state.status === "success") fail(409, "Очікуємо підписане підтвердження оплати.");
                if (!FINAL.has(state.status)) return pending;
                await applyPayment(db, state);
            }
            const id = randomUUID();
            const destination = new URL(price.destination, origin);
            destination.searchParams.set("monoOrder", id);
            destination.hash = service === "history" ? "service-history" : "";
            const result = await bank("/api/merchant/invoice/create", {
                amount: price.amount, ccy: CURRENCY, paymentType: "debit", validity: 900,
                redirectUrl: destination.href, webHookUrl: origin + "/api/payments/mono/callback",
                merchantPaymInfo: { reference: id, destination: price.description }
            });
            const page = new URL(result.pageUrl);
            const sandbox = monoMode(env, origin) === "test";
            const bankOrigin = page.origin === "https://pay.mbnk.biz" || (sandbox &&
                page.protocol === "https:" && !page.port &&
                /(?:^|\.)(mbnk\.biz|monobank\.ua|mbnk\.app)$/.test(page.hostname));
            if (!bankOrigin || page.username || page.password || typeof result.invoiceId !== "string" || !result.invoiceId) {
                if (sandbox) console.warn("mono sandbox checkout response rejected", {
                    hostname: page.hostname, hasInvoiceId: typeof result.invoiceId === "string" && Boolean(result.invoiceId)
                });
                fail(502, "Некоректна відповідь mono.");
            }
            const { rows: [created] } = await db.query(
                `INSERT INTO mono_payment_orders(id,buyer_id,target_id,plan_id,service,amount_minor,invoice_id,page_url)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
                [id,user,price.target,price.plan || null,service,price.amount,result.invoiceId,page.href]
            );
            return created;
        });
        res.json({ ok: true, checkoutUrl: order.page_url, orderId: order.id, provider: "mono" });
    }));
}

module.exports = { monoMode, validSignature, matches, applyPayment, installMono };

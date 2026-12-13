const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");
const { parseTransportTrip, installTransportBookings } = require("../transport-seat-bookings");

test("validates trip details", () => {
    const trip = { vehicle: "Mercedes Vito", from: "Львів", to: "Київ", departureAt: "2099-07-01T12:00", capacity: 7 };
    assert.equal(parseTransportTrip(trip).capacity, 7);
    assert.equal(parseTransportTrip({ ...trip, capacity: 0 }), null);
    assert.equal(parseTransportTrip({ ...trip, departureAt: "2099-02-31T12:00" }), null);
    assert.equal(parseTransportTrip({ ...trip, arrivalAt: "2099-06-30T14:00" }), null);
    assert.equal(parseTransportTrip({ ...trip, ticketUrl: "javascript:alert(1)" }), null);
    assert.equal(parseTransportTrip({ ...trip, ticketUrl: "https://tickets.example.com/trip/1" }).ticketUrl,
        "https://tickets.example.com/trip/1");
});

test("stores, retries, lists and cancels seat bookings in PostgreSQL", async () => {
    const db = new PGlite();
    try {
        await db.exec(`
            CREATE TABLE users (id uuid PRIMARY KEY, name text, phone text, phone_verified boolean, email_verified boolean, account_disabled boolean);
            CREATE TABLE business_types (id uuid PRIMARY KEY, code text);
            CREATE TABLE subscription_plans (id uuid PRIMARY KEY, is_active boolean);
            CREATE TABLE business_profiles (id uuid PRIMARY KEY, owner_id uuid, is_deleted boolean, business_type_id uuid, subscription_plan_id uuid);
            CREATE TABLE business_services (id uuid PRIMARY KEY, business_id uuid);
        `);
        const migration = readFileSync(require.resolve("../migrations/20261213-transport-seat-bookings.sql"), "utf8");
        await db.exec(migration);
        await db.exec(migration);
        const [owner, first, second, business, type, plan, service] = Array.from({ length: 7 }, randomUUID);
        await db.query("INSERT INTO users VALUES ($1, 'Перевізник', '380501234567', true, true, false), ($2, 'Ірина', null, false, true, false), ($3, 'Петро', null, false, true, false)", [owner, first, second]);
        await db.query("INSERT INTO business_types VALUES ($1, 'passenger_transport')", [type]);
        await db.query("INSERT INTO subscription_plans VALUES ($1, true)", [plan]);
        await db.query("INSERT INTO business_profiles VALUES ($1, $2, false, $3, $4)", [business, owner, type, plan]);
        const trip = parseTransportTrip({ vehicle: "Mercedes Vito", from: "Львів", to: "Київ", departureAt: "2099-07-01T12:00", capacity: 2 });
        await db.query("INSERT INTO business_services VALUES ($1, $2, $3, 0)", [service, business, JSON.stringify(trip)]);

        const routes = new Map();
        const app = Object.fromEntries(["GET", "POST", "DELETE"].map(method => [
            method.toLowerCase(), (_path, _auth, handler) => routes.set(method, handler)
        ]));
        installTransportBookings({
            app, pool: { connect: async () => ({ query: (sql, params) => db.query(sql, params), release() {} }) },
            requireAuth() {}, publicAccess: "TRUE", publicModeration: "TRUE", uuidPattern: /^[a-f0-9-]{36}$/
        });
        async function request(method, userId, seats) {
            let code = 200;
            let body;
            const res = { status(value) { code = value; return this; }, json(value) { body = value; return this; } };
            await routes.get(method)({ method, params: { serviceId: service }, user: { userId }, body: { seats } }, res);
            return { code, body };
        }

        assert.equal((await request("POST", owner, 1)).code, 403);
        assert.deepEqual(await request("POST", first, 2), { code: 201, body: { ok: true, available: 0, reserved: 2, canCancel: true } });
        assert.equal((await request("POST", first, 2)).code, 200);
        assert.equal((await request("POST", second, 1)).code, 409);
        assert.equal((await request("GET", second)).body.bookings, undefined);
        assert.equal((await request("GET", owner)).body.bookings[0].name, "Ірина");
        assert.equal((await request("DELETE", first)).body.available, 2);
        assert.equal((await request("POST", second, 1)).code, 201);
        await db.query("UPDATE business_services SET transport_trip = jsonb_set(transport_trip, '{departureAt}', '\"2000-07-01T12:00\"')");
        assert.equal((await request("DELETE", second)).code, 409);
        assert.equal((await request("GET", second)).body.available, 0);
        const externalTrip = { ...trip, ticketUrl: "https://tickets.example.com/trip/1" };
        await db.query("UPDATE business_services SET transport_trip = $1 WHERE id = $2", [JSON.stringify(externalTrip), service]);
        const external = await request("POST", first, 1);
        assert.equal(external.code, 409);
        assert.match(external.body.message, /посиланням перевізника/);
        assert.equal((await db.query("SELECT COUNT(*)::integer AS count FROM transport_seat_bookings")).rows[0].count, 1);
    } finally {
        await db.close();
    }
});

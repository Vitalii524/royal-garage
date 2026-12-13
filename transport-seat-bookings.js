"use strict";

function validLocalDateTime(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
    if (value.slice(0, 4) === "0000") return false;
    const date = new Date(value + "Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value;
}

function parseTransportTrip(trip) {
    const from = typeof trip?.from === "string" ? trip.from.trim() : "";
    const to = typeof trip?.to === "string" ? trip.to.trim() : "";
    const vehicle = typeof trip?.vehicle === "string" ? trip.vehicle.trim() : "";
    const { departureAt, arrivalAt = "", capacity } = trip || {};
    if (!vehicle || vehicle.length > 160 || !from || !to || from.length > 160 || to.length > 160 || from.toLowerCase() === to.toLowerCase() ||
        !validLocalDateTime(departureAt) || (arrivalAt && (!validLocalDateTime(arrivalAt) || arrivalAt <= departureAt)) ||
        !Number.isInteger(capacity) || capacity < 1 || capacity > 80) return null;
    const parsed = { from, to, vehicle, departureAt, arrivalAt, capacity };
    const rawTicketUrl = trip.ticketUrl ?? "";
    if (typeof rawTicketUrl !== "string" || rawTicketUrl.length > 2048) return null;
    if (rawTicketUrl.trim()) {
        try {
            const url = new URL(rawTicketUrl.trim());
            if (url.protocol !== "https:" || url.username || url.password) return null;
            parsed.ticketUrl = url.href;
        } catch {
            return null;
        }
    }
    return parsed;
}

function installTransportBookings({ app, pool, requireAuth, publicAccess, publicModeration, uuidPattern }) {
    const endpoint = "/api/transport/trips/:serviceId/bookings";
    function responseError(res, status, message) {
        return res.status(status).json({ ok: false, message });
    }

    async function findTrip(client, serviceId) {
        const result = await client.query(`
            SELECT bp.owner_id AS "ownerId", bs.transport_trip AS trip,
                   bs.transport_seats_booked AS booked,
                   ((bs.transport_trip->>'departureAt')::timestamp > now() AT TIME ZONE 'Europe/Kyiv') AS upcoming,
                   (NOT bp.is_deleted AND NOT u.account_disabled AND u.email_verified AND u.phone_verified
                    AND sp.is_active AND ${publicAccess} AND ${publicModeration}) AS public
            FROM business_services bs
            JOIN business_profiles bp ON bp.id = bs.business_id
            JOIN business_types bt ON bt.id = bp.business_type_id
            JOIN users u ON u.id = bp.owner_id
            JOIN subscription_plans sp ON sp.id = bp.subscription_plan_id
            WHERE bs.id = $1 AND bt.code = 'passenger_transport' AND bs.transport_trip IS NOT NULL
            FOR UPDATE OF bs
        `, [serviceId]);
        return result.rows[0];
    }

    async function handle(req, res) {
        const { serviceId } = req.params;
        const userId = req.user.userId;
        if (!uuidPattern.test(serviceId)) return responseError(res, 404, "Рейс не знайдено.");
        let client;
        let committed = false;
        try {
            client = await pool.connect();
            await client.query("BEGIN");
            const trip = await findTrip(client, serviceId);
            if (!trip) return responseError(res, 404, "Рейс не знайдено.");
            if (trip.trip.ticketUrl) return responseError(res, 409, "Квитки на цей рейс доступні за посиланням перевізника.");
            const isOwner = trip.ownerId === userId;
            const available = trip.upcoming ? trip.trip.capacity - trip.booked : 0;
            if (req.method === "GET" && isOwner) {
                const { rows } = await client.query(`
                    SELECT b.id, b.seats, u.name, CASE WHEN u.phone_verified THEN u.phone END AS phone
                    FROM transport_seat_bookings b LEFT JOIN users u ON u.id = b.passenger_id
                    WHERE b.service_id = $1 ORDER BY b.created_at
                `, [serviceId]);
                return res.json({ ok: true, available, bookings: rows });
            }
            if (isOwner) return responseError(res, 403, "Це ваш рейс.");
            const existing = (await client.query(
                "SELECT seats FROM transport_seat_bookings WHERE service_id = $1 AND passenger_id = $2",
                [serviceId, userId]
            )).rows[0];
            if (req.method === "GET") {
                if (!trip.public && !existing) return responseError(res, 404, "Рейс недоступний.");
                return res.json({ ok: true, available, reserved: existing?.seats || 0, canCancel: trip.upcoming });
            }
            if (!trip.upcoming) return responseError(res, 409, "Час виїзду вже минув.");
            if (req.method === "DELETE") {
                if (existing) {
                    await client.query("DELETE FROM transport_seat_bookings WHERE service_id = $1 AND passenger_id = $2", [serviceId, userId]);
                    await client.query("UPDATE business_services SET transport_seats_booked = transport_seats_booked - $2 WHERE id = $1",
                        [serviceId, existing.seats]);
                }
                await client.query("COMMIT");
                committed = true;
                return res.json({ ok: true, available: available + (existing?.seats || 0), reserved: 0, canCancel: true });
            }
            if (!trip.public) return responseError(res, 404, "Рейс недоступний.");
            const seats = req.body?.seats;
            if (!Number.isInteger(seats) || seats < 1 || seats > 80) return responseError(res, 400, "Вкажіть кількість місць.");
            if (existing) {
                if (existing.seats !== seats) return responseError(res, 409, "Спочатку скасуйте наявне бронювання.");
                return res.json({ ok: true, available, reserved: existing.seats, canCancel: true });
            }
            if (seats > available) return responseError(res, 409, "Стільки вільних місць уже немає.");
            await client.query("INSERT INTO transport_seat_bookings (service_id, passenger_id, seats) VALUES ($1, $2, $3)",
                [serviceId, userId, seats]);
            await client.query("UPDATE business_services SET transport_seats_booked = transport_seats_booked + $2 WHERE id = $1",
                [serviceId, seats]);
            await client.query("COMMIT");
            committed = true;
            return res.status(201).json({ ok: true, available: available - seats, reserved: seats, canCancel: true });
        } catch (error) {
            console.error("Transport booking error:", error);
            return responseError(res, 500, "Не вдалося виконати дію з бронюванням.");
        } finally {
            if (client) {
                if (!committed) {
                    try { await client.query("ROLLBACK"); } catch {}
                }
                client.release();
            }
        }
    }

    app.get(endpoint, requireAuth, handle);
    app.post(endpoint, requireAuth, handle);
    app.delete(endpoint, requireAuth, handle);
}

module.exports = { parseTransportTrip, installTransportBookings };

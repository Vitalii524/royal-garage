// The deadline is exclusive and uses Kyiv local time.
const BUSINESS_PROMOTION_END_SQL = "TIMESTAMPTZ '2028-01-01 00:00:00 Europe/Kyiv'";

async function applyBusinessLaunchOffer(client, businessId, category) {
    const { rows: [{ open }] } = await client.query(
        `SELECT NOW() < ${BUSINESS_PROMOTION_END_SQL} AS open`
    );
    if (!open) return;

    if (category !== "car_dealer") {
        // Keep concurrent registrations from competing for the last place.
        await client.query("SELECT pg_advisory_xact_lock(124427, 50)");
        const allocated = await client.query(
            `INSERT INTO launch_business_places (place, business_id)
             SELECT slots.place, $1
             FROM generate_series(1, 50) AS slots(place)
             WHERE NOT EXISTS (
                 SELECT 1 FROM launch_business_places used WHERE used.place = slots.place
             )
             ORDER BY slots.place LIMIT 1
             ON CONFLICT (business_id) DO NOTHING
             RETURNING place`,
            [businessId]
        );
        if (!allocated.rowCount) return;
    }

    await client.query(
        `UPDATE business_profiles
         SET subscription_expires_at = GREATEST(subscription_expires_at, ${BUSINESS_PROMOTION_END_SQL})
         WHERE id = $1`,
        [businessId]
    );
}

function listingAllowance({ is_first_member, free_market_listings_used, free_listing_usage_year, current_year }) {
    const used = Number(free_market_listings_used || 0);
    return is_first_member
        ? { limit: 3, used: free_listing_usage_year === current_year ? used : 0, year: current_year }
        : { limit: 1, used, year: null };
}

module.exports = { applyBusinessLaunchOffer, listingAllowance };

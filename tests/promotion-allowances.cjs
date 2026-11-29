const assert = require("node:assert/strict");
const { test } = require("node:test");
const { listingAllowance } = require("../promotion-allowances");

test("the first 100 get a fresh Kyiv calendar-year allowance", () => {
    const user = { is_first_member: true, free_market_listings_used: 3, free_listing_usage_year: 2026 };
    assert.deepEqual(listingAllowance({ ...user, current_year: 2026 }), { limit: 3, used: 3, year: 2026 });
    assert.deepEqual(listingAllowance({ ...user, current_year: 2027 }), { limit: 3, used: 0, year: 2027 });
});

test("ordinary accounts keep their single lifetime free listing", () => {
    assert.deepEqual(listingAllowance({
        is_first_member: false, free_market_listings_used: 1, current_year: 2027
    }), { limit: 1, used: 1, year: null });
});

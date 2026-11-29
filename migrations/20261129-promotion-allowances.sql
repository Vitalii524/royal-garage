BEGIN;

-- Carry over usage conservatively: the old counter did not record publication dates.
ALTER TABLE users ADD COLUMN IF NOT EXISTS free_listing_usage_year INTEGER;
UPDATE users
SET free_listing_usage_year = EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Europe/Kyiv')::integer
WHERE is_first_member AND free_listing_usage_year IS NULL;

-- Keep allocations after a profile is deleted so a used place is not issued again.
CREATE TABLE IF NOT EXISTS launch_business_places (
    place INTEGER PRIMARY KEY CHECK (place BETWEEN 1 AND 50),
    business_id UUID NOT NULL UNIQUE
);

INSERT INTO launch_business_places (place, business_id)
SELECT position, id
FROM (
    SELECT bp.id, ROW_NUMBER() OVER (ORDER BY bp.created_at, bp.id) AS position
    FROM business_profiles bp
    JOIN business_types bt ON bt.id = bp.business_type_id
    JOIN users u ON u.id = bp.owner_id
    WHERE bt.code <> 'car_dealer'
      AND u.account_type = 'business'
      AND bp.owner_id <> 'b61d05c8-0cab-4432-b36e-267440d87b6a'::uuid
      AND bp.created_at < TIMESTAMPTZ '2028-01-01 00:00:00 Europe/Kyiv'
) ranked
WHERE position <= 50 AND NOT EXISTS (SELECT 1 FROM launch_business_places)
ON CONFLICT DO NOTHING;

UPDATE business_profiles bp
SET subscription_expires_at = TIMESTAMPTZ '2028-01-01 00:00:00 Europe/Kyiv'
FROM business_types bt
WHERE bt.id = bp.business_type_id
  AND NOT bp.is_deleted
  AND NOT bp.complimentary_subscription
  AND NOW() < TIMESTAMPTZ '2028-01-01 00:00:00 Europe/Kyiv'
  AND COALESCE(bp.subscription_expires_at, '-infinity') < TIMESTAMPTZ '2028-01-01 00:00:00 Europe/Kyiv'
  AND bp.owner_id <> 'b61d05c8-0cab-4432-b36e-267440d87b6a'::uuid
  AND (bt.code = 'car_dealer' OR EXISTS (
      SELECT 1 FROM launch_business_places places WHERE places.business_id = bp.id
  ));

COMMIT;

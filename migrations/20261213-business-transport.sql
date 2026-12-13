ALTER TABLE business_profiles ADD COLUMN IF NOT EXISTS transport_fleet text;

INSERT INTO business_types (id, code, name)
VALUES (gen_random_uuid(), 'passenger_transport', 'Перевезення')
ON CONFLICT (code) DO NOTHING;

INSERT INTO subscription_plans (
    id, business_type_code, code, name, price_uah, car_limit, has_crm, has_map, is_active
)
VALUES (gen_random_uuid(), 'passenger_transport', 'business', 'Business', 1500, NULL, FALSE, TRUE, TRUE)
ON CONFLICT (business_type_code, code) DO NOTHING;

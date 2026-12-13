ALTER TABLE business_services
    ADD COLUMN IF NOT EXISTS transport_trip jsonb,
    ADD COLUMN IF NOT EXISTS transport_seats_booked integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS transport_seat_bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    service_id uuid NOT NULL REFERENCES business_services(id) ON DELETE CASCADE,
    passenger_id uuid REFERENCES users(id) ON DELETE SET NULL,
    seats integer NOT NULL CHECK (seats BETWEEN 1 AND 80),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (service_id, passenger_id)
);

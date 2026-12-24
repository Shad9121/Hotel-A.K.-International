-- What a guest tells us when booking on the website. One online booking can hold several rooms,
-- and each room is one row in "bookings", so room rules stay the same for desk and website.
CREATE TABLE online_bookings (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference text NOT NULL UNIQUE,
    -- Made on the review page: sending the same form twice cannot book twice
    request_key text NOT NULL UNIQUE,
    email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 100),
    city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 80),
    address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 200),
    arrival_time text NOT NULL DEFAULT '' CHECK (arrival_time ~ '^([0-2][0-9]:[0-5][0-9])?$'),
    -- Only the kind of ID, never its number
    id_type text NOT NULL CHECK (id_type IN ('aadhaar', 'passport', 'driving_licence', 'voter_id')),
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE bookings ADD COLUMN online_booking_id integer REFERENCES online_bookings (id) ON DELETE RESTRICT;
CREATE INDEX bookings_online_booking_id ON bookings (online_booking_id);

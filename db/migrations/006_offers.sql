-- Offers set in the admin panel. The dates are booking dates: the offer is for bookings made on those days
CREATE TABLE offers (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    kind text NOT NULL CHECK (kind IN ('percent', 'rupees')),
    amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100000),
    start_date date NOT NULL,
    end_date date NOT NULL,
    line text NOT NULL DEFAULT '' CHECK (length(line) <= 90),
    rooms text[] NOT NULL CHECK (cardinality(rooms) > 0),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date),
    CHECK (kind <> 'percent' OR amount <= 90),
    -- Only one offer can be on for any date
    CONSTRAINT offers_one_at_a_time EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&) WHERE (active)
);

-- Which offer a booking was made with. price_per_night already holds the lowered price
ALTER TABLE bookings ADD COLUMN offer_name text;

-- One price per room type, per room per night, in whole rupees and without tax. No row means "not decided yet"
CREATE TABLE room_prices (
    type text PRIMARY KEY,
    price integer NOT NULL CHECK (price BETWEEN 1 AND 100000),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The price at the moment of booking, so changing a price later leaves old bookings alone
ALTER TABLE bookings ADD COLUMN price_per_night integer CHECK (price_per_night > 0);

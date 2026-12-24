-- Needed for the "no two bookings for one room on the same night" rule below
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE admins (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username text NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 50),
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
    token_hash text PRIMARY KEY,
    admin_id integer NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

-- "Occupied" is not stored here: it comes from the bookings, so the two can never disagree
CREATE TABLE rooms (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    number text NOT NULL UNIQUE CHECK (number ~ '^[A-Za-z0-9-]{1,10}$'),
    type text NOT NULL,
    condition text NOT NULL DEFAULT 'ready' CHECK (condition IN ('ready', 'cleaning', 'closed')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bookings (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id integer NOT NULL REFERENCES rooms (id) ON DELETE RESTRICT,
    guest_name text NOT NULL CHECK (char_length(guest_name) BETWEEN 1 AND 100),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 20),
    adults smallint NOT NULL CHECK (adults BETWEEN 1 AND 20),
    children smallint NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 20),
    check_in date NOT NULL,
    check_out date NOT NULL,
    note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
    status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'checked_in', 'checked_out', 'cancelled')),
    checked_in_at timestamptz,
    checked_out_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (check_out > check_in),
    -- The check-out day is free again, so one guest can leave and another arrive on the same day
    CONSTRAINT bookings_no_overlap EXCLUDE USING gist (room_id WITH =, daterange(check_in, check_out) WITH &&)
        WHERE (status IN ('booked', 'checked_in'))
);

CREATE UNIQUE INDEX bookings_one_guest_per_room ON bookings (room_id) WHERE status = 'checked_in';
CREATE INDEX bookings_room_id ON bookings (room_id);

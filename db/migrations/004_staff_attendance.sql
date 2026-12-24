-- Staff are never deleted: "left_on" keeps their old attendance readable
CREATE TABLE staff (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 20),
    job text NOT NULL CHECK (char_length(job) BETWEEN 1 AND 30),
    joined_on date NOT NULL,
    left_on date,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (left_on IS NULL OR left_on >= joined_on)
);

-- The same working person cannot be added twice, even by a double click
CREATE UNIQUE INDEX staff_no_duplicate ON staff (lower(name), phone) WHERE left_on IS NULL;

-- One row per person per day. A day that is not marked has no row
CREATE TABLE attendance (
    staff_id integer NOT NULL REFERENCES staff (id) ON DELETE RESTRICT,
    day date NOT NULL,
    status text NOT NULL CHECK (status IN ('present', 'half_day', 'leave', 'absent')),
    marked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (staff_id, day)
);

CREATE INDEX attendance_day ON attendance (day);

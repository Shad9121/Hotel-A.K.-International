-- Maintenance work: what is broken, who is fixing it, and everything that happened since.
-- Only new tables. Nothing here changes or removes what is already stored.

-- A category is turned off, never deleted, so old records keep their name
CREATE TABLE maintenance_categories (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX maintenance_categories_name ON maintenance_categories (lower(name));

INSERT INTO maintenance_categories (name) VALUES
    ('Electrical'), ('Plumbing'), ('AC and Cooling'), ('Furniture'), ('Housekeeping'), ('Painting'), ('Civil Work'),
    ('Internet and Networking'), ('Kitchen Equipment'), ('Bathroom Maintenance'), ('General Maintenance'), ('Other');

-- People from outside the hotel. They have no login
CREATE TABLE maintenance_technicians (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 20),
    company text NOT NULL DEFAULT '' CHECK (char_length(company) <= 100),
    info text NOT NULL DEFAULT '' CHECK (char_length(info) <= 300),
    created_at timestamptz NOT NULL DEFAULT now(),
    -- The same details are kept once. Different details make a new row, so old records never change
    UNIQUE (name, phone, company, info)
);

CREATE TABLE maintenance (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 2000),
    category_id integer NOT NULL REFERENCES maintenance_categories (id) ON DELETE RESTRICT,
    location text NOT NULL CHECK (char_length(location) BETWEEN 1 AND 80),
    room_id integer REFERENCES rooms (id) ON DELETE RESTRICT,
    close_room boolean NOT NULL DEFAULT false,
    priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
    issued_on date NOT NULL,
    estimated_cost integer CHECK (estimated_cost BETWEEN 0 AND 10000000),
    actual_cost integer CHECK (actual_cost BETWEEN 0 AND 10000000),
    notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
    -- The owner's own fields, as [name, value] pairs
    custom jsonb NOT NULL DEFAULT '[]',
    completed_at timestamptz,
    remarks text NOT NULL DEFAULT '' CHECK (char_length(remarks) <= 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
    CHECK (NOT close_room OR room_id IS NOT NULL)
);
CREATE INDEX maintenance_status ON maintenance (status);
CREATE INDEX maintenance_category ON maintenance (category_id);
CREATE INDEX maintenance_issued_on ON maintenance (issued_on);
CREATE INDEX maintenance_completed_at ON maintenance (completed_at);
CREATE INDEX maintenance_room ON maintenance (room_id);

-- Who the work was given to. Changing it ends one row and starts another
CREATE TABLE maintenance_assignments (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    maintenance_id integer NOT NULL REFERENCES maintenance (id) ON DELETE RESTRICT,
    staff_id integer REFERENCES staff (id) ON DELETE RESTRICT,
    technician_id integer REFERENCES maintenance_technicians (id) ON DELETE RESTRICT,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    CHECK (num_nonnulls(staff_id, technician_id) = 1)
);
CREATE UNIQUE INDEX maintenance_assignments_current ON maintenance_assignments (maintenance_id) WHERE ended_at IS NULL;
CREATE INDEX maintenance_assignments_record ON maintenance_assignments (maintenance_id);

-- Photos and PDF files, kept in the database like the Gallery photos
CREATE TABLE maintenance_files (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    maintenance_id integer NOT NULL REFERENCES maintenance (id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    data bytea NOT NULL CHECK (octet_length(data) <= 3145728),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX maintenance_files_record ON maintenance_files (maintenance_id);

CREATE TABLE maintenance_history (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    maintenance_id integer NOT NULL REFERENCES maintenance (id) ON DELETE RESTRICT,
    happened_at timestamptz NOT NULL DEFAULT now(),
    note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 1500)
);
CREATE INDEX maintenance_history_record ON maintenance_history (maintenance_id, id);

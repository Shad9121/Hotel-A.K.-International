-- Restaurant menu and food ordering from the room. Only adds tables: nothing that exists is changed

CREATE TABLE restaurant_categories (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
    sort_order integer NOT NULL
);
CREATE UNIQUE INDEX restaurant_categories_name ON restaurant_categories (lower(name));

INSERT INTO restaurant_categories (name, sort_order) VALUES
    ('Breakfast', 1), ('Lunch', 2), ('Dinner', 3), ('Snacks', 4), ('Beverages', 5), ('Desserts', 6);

CREATE TABLE restaurant_dishes (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
    -- Whole rupees, as room prices are
    price integer NOT NULL CHECK (price BETWEEN 1 AND 100000),
    veg boolean NOT NULL,
    -- "available": can be ordered today. "shown": appears on the website at all
    available boolean NOT NULL DEFAULT true,
    shown boolean NOT NULL DEFAULT true,
    -- A dish that was ever ordered is not erased: it is only marked as removed, so old orders stay complete
    removed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX restaurant_dishes_name ON restaurant_dishes (lower(name)) WHERE removed_at IS NULL;

-- One dish can be in several categories, for example Lunch and Dinner
CREATE TABLE restaurant_dish_categories (
    dish_id integer NOT NULL REFERENCES restaurant_dishes (id) ON DELETE CASCADE,
    -- A category that still holds a dish cannot be deleted
    category_id integer NOT NULL REFERENCES restaurant_categories (id) ON DELETE RESTRICT,
    PRIMARY KEY (dish_id, category_id)
);
CREATE INDEX restaurant_dish_categories_category ON restaurant_dish_categories (category_id);

-- Kept apart from the dish, so reading the menu does not load the pictures
CREATE TABLE restaurant_dish_images (
    dish_id integer PRIMARY KEY REFERENCES restaurant_dishes (id) ON DELETE CASCADE,
    image bytea NOT NULL CHECK (octet_length(image) <= 1048576),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The PIN a checked-in guest orders food with. The number itself is never stored as readable text:
-- pin_hash is a fingerprint used to look it up, pin_sealed is locked with the server's PIN_SECRET
CREATE TABLE guest_pins (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id integer NOT NULL REFERENCES bookings (id) ON DELETE RESTRICT,
    pin_hash text NOT NULL,
    pin_sealed text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);
-- A booking has one working PIN, and no two guests have the same one at the same time
CREATE UNIQUE INDEX guest_pins_one_per_booking ON guest_pins (booking_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX guest_pins_unique_active ON guest_pins (pin_hash) WHERE revoked_at IS NULL;
CREATE INDEX guest_pins_booking ON guest_pins (booking_id);

-- The pass a browser gets after typing a correct PIN. Only a fingerprint of the pass is stored
CREATE TABLE guest_sessions (
    token_hash text PRIMARY KEY,
    pin_id integer NOT NULL REFERENCES guest_pins (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX guest_sessions_pin ON guest_sessions (pin_id);

-- Orders are never deleted. Guest name and room are copied as they were when the order was placed
CREATE TABLE food_orders (
    id integer GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    booking_id integer NOT NULL REFERENCES bookings (id) ON DELETE RESTRICT,
    guest_name text NOT NULL,
    room_number text NOT NULL,
    total integer NOT NULL CHECK (total > 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN
        ('pending', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'rejected', 'cancelled')),
    -- Made in the browser for one order: sending it twice saves one order
    request_key text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (booking_id, request_key)
);
CREATE INDEX food_orders_status ON food_orders (status, id);
CREATE INDEX food_orders_created ON food_orders (created_at);

-- Dish name and price are copied, so a later change to the menu leaves old orders alone
CREATE TABLE food_order_items (
    order_id integer NOT NULL REFERENCES food_orders (id) ON DELETE RESTRICT,
    dish_id integer NOT NULL REFERENCES restaurant_dishes (id) ON DELETE RESTRICT,
    dish_name text NOT NULL,
    unit_price integer NOT NULL CHECK (unit_price > 0),
    quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 20),
    PRIMARY KEY (order_id, dish_id)
);
CREATE INDEX food_order_items_dish ON food_order_items (dish_id);

CREATE TABLE food_order_history (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id integer NOT NULL REFERENCES food_orders (id) ON DELETE RESTRICT,
    status text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX food_order_history_order ON food_order_history (order_id);

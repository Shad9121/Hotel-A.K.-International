CREATE TABLE gallery_photos (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    caption text NOT NULL CHECK (char_length(caption) BETWEEN 1 AND 80),
    category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 30),
    -- Either a photo that came with the website (a name in public/images) or one uploaded from the admin panel
    file_name text,
    image bytea CHECK (octet_length(image) <= 2097152),
    sort_order integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(file_name, image) = 1)
);

-- The photos that were on the Gallery page when it moved into the database
INSERT INTO gallery_photos (file_name, caption, category, sort_order) VALUES
    ('gallery-hotel', 'The hotel', 'Hotel', 1),
    ('reception', 'Reception', 'Hotel', 2),
    ('celebration-hall', 'Lounge', 'Hotel', 3),
    ('room-suite', 'Suite', 'Rooms', 4),
    ('2-bed', 'Room with two beds', 'Rooms', 5),
    ('1-bed', 'Room with a double bed', 'Rooms', 6),
    ('cafe', 'Restaurant', 'Dining', 7),
    ('cafe2', 'Dining room', 'Dining', 8),
    ('jhumar', 'Chandelier', 'Dining', 9),
    ('conference-room', 'Conference room', 'Meetings', 10);

-- =====================================================================
-- Hotel A.K. International: database design
--
-- REFERENCE ONLY. This is not a migration and nothing runs it automatically.
-- During implementation each feature adds its own tables through db/migrations.
--
-- Target: PostgreSQL 16 or newer (tested on 19.0)
-- Money:  whole paise in bigint columns (Rs 1,234.50 is stored as 123450)
-- Time:   timestamptz for moments, date for hotel nights (Asia/Kolkata)
-- =====================================================================

-- Lets one exclusion constraint compare a room number and a date range together
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END $$;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% rows can never be changed or deleted', TG_TABLE_NAME USING ERRCODE = 'AK002';
END $$;

CREATE FUNCTION hotel_today() RETURNS date LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date
$$;

-- =====================================================================
-- GROUP: Staff and access
-- =====================================================================

-- PURPOSE: One account for each staff member who can log in.
CREATE TABLE staff_users (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name            text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120), -- person's name
    email                text NOT NULL CHECK (position('@' IN email) > 1), -- used to log in
    phone                text, -- contact number
    password_hash        text NOT NULL, -- scrambled form of the password, never the password itself
    is_active            boolean NOT NULL DEFAULT true, -- false means this person cannot log in
    must_change_password boolean NOT NULL DEFAULT true, -- true for a temporary password
    failed_login_count   integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0), -- wrong passwords in a row
    locked_until         timestamptz, -- login is blocked until this time
    last_login_at        timestamptz, -- last successful login
    created_by           bigint REFERENCES staff_users, -- who created this account
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_users_email_key ON staff_users (lower(email));

-- PURPOSE: Job types: Super Admin, Manager, Receptionist, Restaurant Staff, Content Manager.
CREATE TABLE roles (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z_]+$'), -- fixed short name used by the program
    name        text NOT NULL, -- name shown on screen
    description text, -- what this job does
    is_system   boolean NOT NULL DEFAULT false, -- built-in roles cannot be removed
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- PURPOSE: Every single action that can be allowed, for example "refund a payment".
CREATE TABLE permissions (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z_]+\.[a-z_]+$'), -- such as payments.refund
    description text NOT NULL -- the action in plain words
);

-- PURPOSE: Which role may do which action.
CREATE TABLE role_permissions (
    role_id       bigint NOT NULL REFERENCES roles ON DELETE CASCADE, -- the role
    permission_id bigint NOT NULL REFERENCES permissions ON DELETE CASCADE, -- the allowed action
    PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX role_permissions_permission_idx ON role_permissions (permission_id);

-- PURPOSE: Which staff member has which role. One person may have more than one.
CREATE TABLE staff_user_roles (
    staff_user_id bigint NOT NULL REFERENCES staff_users ON DELETE CASCADE, -- the staff member
    role_id       bigint NOT NULL REFERENCES roles, -- the role given
    assigned_by   bigint REFERENCES staff_users, -- who gave it
    assigned_at   timestamptz NOT NULL DEFAULT now(), -- when it was given
    PRIMARY KEY (staff_user_id, role_id)
);
CREATE INDEX staff_user_roles_role_idx ON staff_user_roles (role_id);

-- PURPOSE: Login sessions for staff pages and form protection. Filled by the connect-pg-simple library.
CREATE TABLE web_sessions (
    sid    varchar PRIMARY KEY, -- random session id held in the browser cookie
    sess   json NOT NULL, -- session data such as which staff member is logged in
    expire timestamp(6) NOT NULL -- when the session stops working
);
CREATE INDEX web_sessions_expire_idx ON web_sessions (expire);

-- PURPOSE: One-time links for resetting a staff password.
CREATE TABLE staff_password_resets (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_user_id bigint NOT NULL REFERENCES staff_users ON DELETE CASCADE, -- whose password
    token_hash    bytea NOT NULL UNIQUE, -- fingerprint of the secret in the link
    expires_at    timestamptz NOT NULL, -- link stops working after this
    used_at       timestamptz, -- set once used, so it cannot be used again
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_password_resets_user_idx ON staff_password_resets (staff_user_id);

-- PURPOSE: A permanent diary of important actions: who did what, to which record, and when.
CREATE TABLE audit_logs (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_type     text NOT NULL CHECK (actor_type IN ('staff','guest','system')), -- who acted
    actor_staff_id bigint REFERENCES staff_users, -- the staff member, when staff acted
    action         text NOT NULL, -- such as booking.cancelled
    entity_type    text NOT NULL, -- kind of record, such as booking
    entity_id      bigint, -- id of that record
    changes        jsonb, -- old and new values
    ip             inet, -- internet address of the request
    user_agent     text, -- browser or device
    request_id     text, -- links to the server log
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT audit_logs_staff_actor_check CHECK (actor_type <> 'staff' OR actor_staff_id IS NOT NULL)
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_staff_id, created_at);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at);
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- =====================================================================
-- GROUP: Images
-- =====================================================================

-- PURPOSE: A record of every uploaded picture. The file itself is kept in file storage, not in the database.
CREATE TABLE media_assets (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    storage_provider text NOT NULL CHECK (storage_provider IN ('local','s3')), -- which storage holds the file
    storage_key      text NOT NULL, -- where the file is inside that storage
    mime_type        text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','image/avif')), -- file type
    size_bytes       integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760), -- at most 10 MB
    width            integer CHECK (width > 0), -- pixels
    height           integer CHECK (height > 0), -- pixels
    alt_text         text NOT NULL DEFAULT '', -- description read aloud to blind visitors
    uploaded_by      bigint REFERENCES staff_users, -- who uploaded it
    created_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz, -- hidden first, file removed later
    CONSTRAINT media_assets_storage_key UNIQUE (storage_provider, storage_key)
);

-- =====================================================================
-- GROUP: Rooms and prices
-- =====================================================================

-- PURPOSE: The kinds of room the hotel sells, such as Deluxe or Suite. Not individual rooms.
CREATE TABLE room_types (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- used in web addresses
    name               text NOT NULL UNIQUE, -- such as Deluxe Room
    short_description  text, -- one line for lists
    description        text, -- full description
    bed_type           text, -- such as one double bed
    size_sqft          integer CHECK (size_sqft > 0), -- room size
    max_adults         smallint CHECK (max_adults >= 1), -- most adults allowed
    max_children       smallint NOT NULL DEFAULT 0 CHECK (max_children >= 0), -- most children allowed
    max_occupancy      smallint CHECK (max_occupancy >= 1), -- most people allowed
    base_rate_paise    bigint CHECK (base_rate_paise >= 0), -- normal price per night, empty until confirmed
    is_active          boolean NOT NULL DEFAULT true, -- false means this type is retired
    is_bookable_online boolean NOT NULL DEFAULT false, -- can guests book it on the website
    sort_order         integer NOT NULL DEFAULT 0,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT room_types_bookable_check CHECK (
        NOT is_bookable_online
        OR (base_rate_paise IS NOT NULL AND max_adults IS NOT NULL AND max_occupancy IS NOT NULL)),
    CONSTRAINT room_types_occupancy_check CHECK (max_occupancy >= max_adults)
);

-- PURPOSE: A master list of room facilities, such as AC, TV or kettle.
CREATE TABLE amenities (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text NOT NULL, -- such as Air conditioning
    icon       text, -- name of the small drawing used on the website
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX amenities_name_key ON amenities (lower(name));

-- PURPOSE: Which room type has which facility.
CREATE TABLE room_type_amenities (
    room_type_id bigint NOT NULL REFERENCES room_types ON DELETE CASCADE, -- the room type
    amenity_id   bigint NOT NULL REFERENCES amenities ON DELETE CASCADE, -- the facility it has
    PRIMARY KEY (room_type_id, amenity_id)
);
CREATE INDEX room_type_amenities_amenity_idx ON room_type_amenities (amenity_id);

-- PURPOSE: The real rooms in the building, one row per door number.
CREATE TABLE rooms (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_type_id        bigint NOT NULL REFERENCES room_types, -- which kind of room this is
    room_number         text NOT NULL UNIQUE CHECK (length(room_number) BETWEEN 1 AND 10), -- door number
    floor               smallint,
    housekeeping_status text NOT NULL DEFAULT 'clean'
                        CHECK (housekeeping_status IN ('clean','dirty','cleaning','inspected')), -- cleaning state
    is_active           boolean NOT NULL DEFAULT true, -- false means not counted as a room for sale
    notes               text, -- for staff only
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rooms_type_idx ON rooms (room_type_id) WHERE is_active;

-- PURPOSE: Pictures of each room type, in order.
CREATE TABLE room_type_images (
    room_type_id bigint NOT NULL REFERENCES room_types ON DELETE CASCADE, -- the room type
    media_id     bigint NOT NULL REFERENCES media_assets, -- the picture
    sort_order   integer NOT NULL DEFAULT 0,
    is_cover     boolean NOT NULL DEFAULT false, -- the main picture
    PRIMARY KEY (room_type_id, media_id)
);
CREATE UNIQUE INDEX room_type_images_one_cover ON room_type_images (room_type_id) WHERE is_cover;
CREATE INDEX room_type_images_media_idx ON room_type_images (media_id);

-- PURPOSE: Special prices for certain dates or weekdays, such as a season or a weekend.
CREATE TABLE rate_rules (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_type_id bigint NOT NULL REFERENCES room_types, -- whose price changes
    name         text NOT NULL, -- such as Weekend
    starts_on    date NOT NULL, -- first night
    ends_on      date NOT NULL, -- last night, included
    weekdays     smallint[], -- 1 is Monday and 7 is Sunday, empty means every day
    rate_paise   bigint NOT NULL CHECK (rate_paise >= 0), -- price per night
    priority     integer NOT NULL DEFAULT 0, -- higher wins when two rules overlap
    is_active    boolean NOT NULL DEFAULT true,
    created_by   bigint REFERENCES staff_users, -- who added it
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT rate_rules_dates_check CHECK (ends_on >= starts_on),
    CONSTRAINT rate_rules_weekdays_check CHECK (weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[])
);
CREATE INDEX rate_rules_lookup_idx ON rate_rules (room_type_id, starts_on, ends_on) WHERE is_active;

-- PURPOSE: Tax percentages such as GST, with the dates and price ranges they apply to.
CREATE TABLE tax_rules (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name             text NOT NULL, -- such as GST
    applies_to       text NOT NULL CHECK (applies_to IN ('room','food','service')), -- what is taxed
    min_amount_paise bigint NOT NULL DEFAULT 0 CHECK (min_amount_paise >= 0), -- lowest price per night or item
    max_amount_paise bigint, -- highest price, empty means no limit
    rate_percent     numeric(5,2) NOT NULL CHECK (rate_percent BETWEEN 0 AND 100), -- tax percent
    effective_from   date NOT NULL, -- first day it applies
    effective_to     date, -- last day, empty means until changed
    is_active        boolean NOT NULL DEFAULT true,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tax_rules_amount_check CHECK (max_amount_paise >= min_amount_paise),
    CONSTRAINT tax_rules_dates_check CHECK (effective_to >= effective_from),
    -- Two active rules can never both apply to the same price on the same day
    CONSTRAINT tax_rules_no_overlap EXCLUDE USING gist (
        applies_to WITH =,
        daterange(effective_from, effective_to, '[]') WITH &&,
        int8range(min_amount_paise, max_amount_paise, '[]') WITH &&) WHERE (is_active)
);

-- PURPOSE: Cancellation rules shown to guests.
CREATE TABLE cancellation_policies (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text NOT NULL UNIQUE, -- such as Flexible
    description text NOT NULL, -- exact words shown to the guest
    is_default  boolean NOT NULL DEFAULT false, -- used when nothing else is chosen
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cancellation_policies_one_default ON cancellation_policies (is_default) WHERE is_default;

-- PURPOSE: The steps of a cancellation rule: cancel this early, get this much back.
CREATE TABLE cancellation_policy_rules (
    policy_id            bigint NOT NULL REFERENCES cancellation_policies ON DELETE CASCADE, -- which policy
    hours_before_checkin integer NOT NULL CHECK (hours_before_checkin >= 0), -- notice needed
    refund_percent       smallint NOT NULL CHECK (refund_percent BETWEEN 0 AND 100), -- money returned
    PRIMARY KEY (policy_id, hours_before_checkin)
);

-- =====================================================================
-- GROUP: Website content
-- =====================================================================

-- PURPOSE: Tabs on the Facilities page.
CREATE TABLE facility_groups (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug       text NOT NULL UNIQUE, -- used in web addresses
    name       text NOT NULL, -- tab title
    sort_order integer NOT NULL DEFAULT 0
);

-- PURPOSE: Hotel services and facilities shown on the website.
CREATE TABLE facilities (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    facility_group_id   bigint NOT NULL REFERENCES facility_groups, -- which tab
    slug                text NOT NULL UNIQUE,
    name                text NOT NULL, -- such as Room service
    heading             text, -- optional longer title
    description         text NOT NULL DEFAULT '', -- opening line
    points              text[] NOT NULL DEFAULT '{}', -- bullet points
    icon                text, -- small drawing for cards without a photo
    media_id            bigint REFERENCES media_assets, -- photo, if any
    show_enquire_button boolean NOT NULL DEFAULT false, -- adds a "Talk to the hotel" button
    needs_confirmation  boolean NOT NULL DEFAULT false, -- shows "To be confirmed"
    is_published        boolean NOT NULL DEFAULT true,
    sort_order          integer NOT NULL DEFAULT 0,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX facilities_group_idx ON facilities (facility_group_id, sort_order);

-- PURPOSE: Filter buttons on the Gallery page.
CREATE TABLE gallery_categories (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       text NOT NULL UNIQUE, -- such as Rooms
    sort_order integer NOT NULL DEFAULT 0
);

-- PURPOSE: The photos on the Gallery page.
CREATE TABLE gallery_items (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id  bigint NOT NULL REFERENCES gallery_categories, -- which filter button
    media_id     bigint NOT NULL REFERENCES media_assets, -- the picture
    caption      text NOT NULL, -- what the photo shows
    sort_order   integer NOT NULL DEFAULT 0,
    is_published boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gallery_items_category_idx ON gallery_items (category_id, sort_order) WHERE is_published;

-- PURPOSE: Groups of blog articles.
CREATE TABLE blog_categories (
    id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL
);

-- PURPOSE: Blog articles written in the admin panel.
CREATE TABLE blog_posts (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    blog_category_id bigint REFERENCES blog_categories, -- its group
    slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- web address
    title            text NOT NULL,
    excerpt          text, -- short summary
    body_markdown    text NOT NULL DEFAULT '', -- article text
    cover_media_id   bigint REFERENCES media_assets, -- main picture
    author_staff_id  bigint REFERENCES staff_users, -- who wrote it
    status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
    published_at     timestamptz, -- when it went live
    meta_title       text, -- title for search engines
    meta_description text, -- summary for search engines
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT blog_posts_published_check CHECK (status <> 'published' OR published_at IS NOT NULL)
);
CREATE INDEX blog_posts_published_idx ON blog_posts (published_at DESC) WHERE status = 'published';

-- PURPOSE: Promotional offers. With a promo code, the discount can be applied to a booking.
CREATE TABLE offers (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug           text NOT NULL UNIQUE,
    title          text NOT NULL,
    description    text NOT NULL DEFAULT '',
    media_id       bigint REFERENCES media_assets, -- offer picture
    room_type_id   bigint REFERENCES room_types, -- empty means all room types
    starts_on      date NOT NULL, -- first stay date it covers
    ends_on        date NOT NULL, -- last stay date it covers
    promo_code     text, -- code the guest types
    discount_type  text CHECK (discount_type IN ('percent','flat')), -- percent off, or fixed amount per night
    discount_value bigint CHECK (discount_value > 0), -- percent, or paise per night
    min_nights     smallint NOT NULL DEFAULT 1 CHECK (min_nights >= 1), -- shortest stay that qualifies
    is_published   boolean NOT NULL DEFAULT false,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT offers_dates_check CHECK (ends_on >= starts_on),
    CONSTRAINT offers_discount_check CHECK ((discount_type IS NULL) = (discount_value IS NULL)),
    CONSTRAINT offers_percent_check CHECK (discount_type <> 'percent' OR discount_value <= 100),
    CONSTRAINT offers_code_check CHECK (promo_code IS NULL OR discount_type IS NOT NULL)
);
CREATE UNIQUE INDEX offers_promo_code_key ON offers (upper(promo_code));

-- PURPOSE: Pop-up messages shown to website visitors.
CREATE TABLE popups (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title         text NOT NULL,
    body          text NOT NULL DEFAULT '',
    media_id      bigint REFERENCES media_assets, -- picture
    button_label  text,
    button_url    text CHECK (button_url ~ '^(/$|/[^/]|https://)'), -- only our pages or secure links
    starts_at     timestamptz NOT NULL, -- show from this time
    ends_at       timestamptz NOT NULL, -- stop showing after this time
    show_on_pages text[] NOT NULL DEFAULT '{home}', -- where it appears
    frequency     text NOT NULL DEFAULT 'once_per_day'
                  CHECK (frequency IN ('once_per_visitor','once_per_day','every_visit')), -- how often one visitor sees it
    priority      integer NOT NULL DEFAULT 0, -- higher is shown first
    is_published  boolean NOT NULL DEFAULT false,
    created_by    bigint REFERENCES staff_users, -- who made it
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT popups_time_check CHECK (ends_at > starts_at)
);
CREATE INDEX popups_active_idx ON popups (starts_at, ends_at) WHERE is_published;

-- PURPOSE: Editable pieces of website text, such as the home page introduction.
CREATE TABLE content_blocks (
    key        text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'), -- such as home.about
    title      text,
    body       text NOT NULL DEFAULT '',
    data       jsonb NOT NULL DEFAULT '{}', -- extra settings for this block
    media_id   bigint REFERENCES media_assets, -- picture
    updated_by bigint REFERENCES staff_users, -- who last edited it
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- PURPOSE: Question topics on the home page.
CREATE TABLE faq_groups (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug       text NOT NULL UNIQUE,
    name       text NOT NULL, -- such as Food
    sort_order integer NOT NULL DEFAULT 0
);

-- PURPOSE: Frequently asked questions and their answers.
CREATE TABLE faqs (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    faq_group_id bigint NOT NULL REFERENCES faq_groups, -- which topic
    question     text NOT NULL,
    answer       text NOT NULL,
    sort_order   integer NOT NULL DEFAULT 0,
    is_published boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX faqs_group_idx ON faqs (faq_group_id, sort_order);

-- PURPOSE: Hotel-wide values such as phone, address, check-in time and how long a room is held.
CREATE TABLE hotel_settings (
    key        text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'), -- such as hotel.phone
    value      jsonb NOT NULL, -- the value
    is_public  boolean NOT NULL DEFAULT false, -- may be shown on the website
    updated_by bigint REFERENCES staff_users, -- who last changed it
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
-- GROUP: Guests and bookings
-- =====================================================================

-- PURPOSE: People who book or stay. Guests do not have passwords.
CREATE TABLE guests (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name         text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
    phone             text NOT NULL CHECK (phone ~ '^\+?[0-9]{8,15}$'), -- digits only
    email             text CHECK (position('@' IN email) > 1),
    nationality       text, -- needed for foreign-guest records
    address           text, -- home address
    id_type           text CHECK (id_type IN ('aadhaar','passport','driving_licence','voter_id','other')), -- ID shown
    id_last4          text CHECK (length(id_last4) <= 4), -- only the last 4 characters, never the full number
    notes             text, -- for staff only
    marketing_consent boolean NOT NULL DEFAULT false, -- agreed to receive offers
    anonymised_at     timestamptz, -- personal details erased on request
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guests_phone_idx ON guests (phone);
CREATE INDEX guests_email_idx ON guests (lower(email));
CREATE INDEX guests_name_idx ON guests (lower(full_name) text_pattern_ops);

-- PURPOSE: One reservation: who booked and its current status. The rooms are in booking_rooms.
CREATE TABLE bookings (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference           text NOT NULL UNIQUE CHECK (reference ~ '^AK-[0-9A-HJKMNP-TV-Z]{6}$'), -- such as AK-7QK4M9
    guest_id            bigint NOT NULL REFERENCES guests, -- the person who booked
    status              text NOT NULL CHECK (status IN
                        ('pending_payment','requested','confirmed','checked_in','checked_out',
                         'cancelled','rejected','expired','no_show')), -- where the booking has reached
    source              text NOT NULL CHECK (source IN ('website','walk_in','phone','whatsapp','ota')), -- how it arrived
    offer_id            bigint REFERENCES offers, -- offer used, if any
    cancellation_policy jsonb, -- copy of the rule at the time of booking
    special_requests    text CHECK (length(special_requests) <= 1000), -- what the guest asked for
    internal_notes      text, -- for staff only
    hold_expires_at     timestamptz, -- an unpaid or unconfirmed booking releases its rooms after this
    access_version      integer NOT NULL DEFAULT 1, -- raise it to cancel old private links
    idempotency_key     text UNIQUE, -- stops a double click from making two bookings
    created_by_staff_id bigint REFERENCES staff_users, -- empty for website bookings
    confirmed_at        timestamptz, -- when the booking was confirmed
    cancelled_at        timestamptz, -- when it was cancelled
    cancel_reason       text, -- why it was cancelled
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bookings_hold_check CHECK (status NOT IN ('pending_payment','requested') OR hold_expires_at IS NOT NULL),
    CONSTRAINT bookings_cancel_check CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL)
);
CREATE INDEX bookings_guest_idx ON bookings (guest_id);
CREATE INDEX bookings_status_idx ON bookings (status, created_at);
CREATE INDEX bookings_created_idx ON bookings (created_at);
CREATE INDEX bookings_hold_idx ON bookings (hold_expires_at) WHERE status IN ('pending_payment','requested');

-- PURPOSE: One room wanted inside a booking: which type, which nights, how many people.
CREATE TABLE booking_rooms (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id   bigint NOT NULL REFERENCES bookings, -- which booking
    room_type_id bigint NOT NULL REFERENCES room_types, -- the type that was sold
    check_in     date NOT NULL, -- arrival date
    check_out    date NOT NULL, -- departure date
    adults       smallint NOT NULL CHECK (adults >= 1),
    children     smallint NOT NULL DEFAULT 0 CHECK (children >= 0),
    cancelled_at timestamptz, -- this one room was removed from the booking
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT booking_rooms_dates_check CHECK (check_out > check_in AND check_out - check_in <= 60)
);
CREATE INDEX booking_rooms_booking_idx ON booking_rooms (booking_id);
CREATE INDEX booking_rooms_type_dates_idx ON booking_rooms (room_type_id, check_in, check_out) WHERE cancelled_at IS NULL;
CREATE INDEX booking_rooms_checkin_idx ON booking_rooms (check_in) WHERE cancelled_at IS NULL;
CREATE INDEX booking_rooms_checkout_idx ON booking_rooms (check_out) WHERE cancelled_at IS NULL;

-- PURPOSE: The price of every single night, copied at booking time so later price changes cannot alter it.
CREATE TABLE booking_room_nights (
    booking_room_id bigint NOT NULL REFERENCES booking_rooms ON DELETE CASCADE, -- which room of which booking
    stay_date       date NOT NULL, -- the night that starts on this date
    rate_paise      bigint NOT NULL CHECK (rate_paise >= 0), -- price before discount
    discount_paise  bigint NOT NULL DEFAULT 0 CHECK (discount_paise >= 0), -- money taken off this night
    tax_percent     numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent BETWEEN 0 AND 100), -- tax rate used for this night
    tax_paise       bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    PRIMARY KEY (booking_room_id, stay_date),
    CONSTRAINT booking_room_nights_discount_check CHECK (discount_paise <= rate_paise)
);
CREATE INDEX booking_room_nights_date_idx ON booking_room_nights (stay_date);

-- PURPOSE: Every status change of every booking. Rows are only ever added.
CREATE TABLE booking_status_history (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id  bigint NOT NULL REFERENCES bookings, -- which booking
    from_status text, -- empty for a new booking
    to_status   text NOT NULL, -- the new status
    source      text NOT NULL CHECK (source IN ('guest','staff','system','payment')), -- what caused it
    staff_id    bigint REFERENCES staff_users, -- staff member, if staff did it
    reason      text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_status_history_booking_idx ON booking_status_history (booking_id, created_at);
CREATE TRIGGER booking_status_history_append_only BEFORE UPDATE OR DELETE ON booking_status_history
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- PURPOSE: A request to cancel a booking and what was decided.
CREATE TABLE cancellation_requests (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id         bigint NOT NULL REFERENCES bookings, -- which booking
    requested_by       text NOT NULL CHECK (requested_by IN ('guest','staff')), -- guest or staff
    reason             text,
    status             text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','approved','rejected','withdrawn')),
    refund_quote_paise bigint CHECK (refund_quote_paise >= 0), -- refund worked out from the policy
    decided_by         bigint REFERENCES staff_users, -- empty when approved automatically
    decided_at         timestamptz, -- when it was approved or rejected
    decision_note      text, -- note from whoever decided
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT cancellation_requests_decided_check CHECK (status = 'pending' OR decided_at IS NOT NULL)
);
CREATE INDEX cancellation_requests_booking_idx ON cancellation_requests (booking_id);
CREATE UNIQUE INDEX cancellation_requests_one_pending ON cancellation_requests (booking_id) WHERE status = 'pending';

-- PURPOSE: Messages from the contact form, so staff can follow up. WhatsApp still opens as today.
CREATE TABLE enquiries (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type       text NOT NULL CHECK (type IN ('room','party','meeting','other')), -- what the enquiry is about
    full_name  text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
    phone      text NOT NULL,
    email      text,
    details    jsonb NOT NULL DEFAULT '{}', -- answers that depend on the enquiry type
    message    text CHECK (length(message) <= 1000), -- the visitor's own words
    status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','converted','closed')),
    handled_by bigint REFERENCES staff_users, -- who followed up
    booking_id bigint REFERENCES bookings, -- booking it turned into
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX enquiries_status_idx ON enquiries (status, created_at);
CREATE INDEX enquiries_booking_idx ON enquiries (booking_id);

-- =====================================================================
-- GROUP: Stays and room assignment
-- =====================================================================

-- PURPOSE: A real visit, created at check-in and closed at checkout. QR access and food orders belong to it.
CREATE TABLE stays (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_room_id bigint NOT NULL UNIQUE REFERENCES booking_rooms, -- the booked room being used
    room_id         bigint NOT NULL REFERENCES rooms, -- the room the guests are in now
    status          text NOT NULL DEFAULT 'in_house' CHECK (status IN ('in_house','checked_out')),
    checked_in_at   timestamptz NOT NULL DEFAULT now(), -- actual arrival
    checked_in_by   bigint NOT NULL REFERENCES staff_users, -- staff member who checked the guest in
    checked_out_at  timestamptz, -- actual departure
    checked_out_by  bigint REFERENCES staff_users, -- staff member who did the checkout
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT stays_checkout_check CHECK ((status = 'checked_out') = (checked_out_at IS NOT NULL)),
    CONSTRAINT stays_time_check CHECK (checked_out_at >= checked_in_at)
);
-- A physical room can never have two current stays
CREATE UNIQUE INDEX stays_one_in_house_per_room ON stays (room_id) WHERE status = 'in_house';
CREATE INDEX stays_room_idx ON stays (room_id);

-- PURPOSE: Everyone staying in the room during a stay, for the hotel's ID records.
CREATE TABLE stay_guests (
    stay_id        bigint NOT NULL REFERENCES stays ON DELETE CASCADE, -- which stay
    guest_id       bigint NOT NULL REFERENCES guests, -- which person
    is_primary     boolean NOT NULL DEFAULT false, -- the main guest
    id_verified_at timestamptz, -- when their ID was checked
    PRIMARY KEY (stay_id, guest_id)
);
CREATE UNIQUE INDEX stay_guests_one_primary ON stay_guests (stay_id) WHERE is_primary;
CREATE INDEX stay_guests_guest_idx ON stay_guests (guest_id);

-- PURPOSE: Which physical room is taken on which nights, by a guest or by a repair block.
CREATE TABLE room_allocations (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id         bigint NOT NULL REFERENCES rooms, -- the physical room
    kind            text NOT NULL CHECK (kind IN ('guest','block')), -- a guest, or blocked
    booking_room_id bigint REFERENCES booking_rooms, -- set for guests only
    start_date      date NOT NULL, -- first night
    end_date        date NOT NULL, -- leaving date, when the next guest may arrive
    block_reason    text, -- set for blocks only, such as AC repair
    released_at     timestamptz, -- unassigned or cancelled, so it no longer holds the room
    created_by      bigint REFERENCES staff_users, -- who assigned or blocked the room
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT room_allocations_dates_check CHECK (end_date > start_date),
    CONSTRAINT room_allocations_owner_check CHECK (
        (kind = 'guest' AND booking_room_id IS NOT NULL AND block_reason IS NULL)
        OR (kind = 'block' AND booking_room_id IS NULL AND block_reason IS NOT NULL)),
    -- The same room can never be taken twice on the same night
    CONSTRAINT room_allocations_no_overlap EXCLUDE USING gist (
        room_id WITH =, daterange(start_date, end_date) WITH &&) WHERE (released_at IS NULL),
    -- One booked room can never be in two physical rooms on the same night
    CONSTRAINT room_allocations_one_place EXCLUDE USING gist (
        booking_room_id WITH =, daterange(start_date, end_date) WITH &&) WHERE (released_at IS NULL)
);
CREATE INDEX room_allocations_booking_room_idx ON room_allocations (booking_room_id) WHERE released_at IS NULL;
CREATE INDEX room_allocations_dates_idx ON room_allocations (start_date, end_date) WHERE released_at IS NULL;

-- =====================================================================
-- GROUP: Money
-- =====================================================================

-- PURPOSE: Every payment attempt, online or at the desk. A retry is a new row, so history is kept.
CREATE TABLE payments (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id          bigint NOT NULL REFERENCES bookings, -- what is being paid for
    amount_paise        bigint NOT NULL CHECK (amount_paise > 0),
    currency            char(3) NOT NULL DEFAULT 'INR',
    method              text NOT NULL CHECK (method IN ('online','cash','upi','card','bank_transfer')), -- how paid
    status              text NOT NULL DEFAULT 'created'
                        CHECK (status IN ('created','pending','succeeded','failed','expired')),
    provider            text, -- payment company, for online payments
    provider_order_id   text, -- their id for the request
    provider_payment_id text, -- their id for the money
    idempotency_key     text NOT NULL UNIQUE, -- stops the same payment being started twice
    failure_reason      text, -- why the payment failed
    received_by         bigint REFERENCES staff_users, -- staff member, for desk payments
    paid_at             timestamptz, -- when the money was confirmed
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payments_online_provider_check CHECK (method <> 'online' OR provider IS NOT NULL),
    CONSTRAINT payments_paid_at_check CHECK (status <> 'succeeded' OR paid_at IS NOT NULL)
);
CREATE UNIQUE INDEX payments_provider_order_key ON payments (provider, provider_order_id);
CREATE UNIQUE INDEX payments_provider_payment_key ON payments (provider, provider_payment_id);
CREATE INDEX payments_booking_idx ON payments (booking_id);
CREATE INDEX payments_status_idx ON payments (status, created_at);
CREATE INDEX payments_paid_idx ON payments (paid_at) WHERE status = 'succeeded';

-- PURPOSE: Messages received from the payment company. Each message can be stored only once.
CREATE TABLE payment_webhook_events (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provider     text NOT NULL, -- payment company
    event_id     text NOT NULL, -- their id for this message
    event_type   text NOT NULL, -- such as payment captured
    payload      jsonb NOT NULL, -- the message as received
    received_at  timestamptz NOT NULL DEFAULT now(), -- when the message arrived
    processed_at timestamptz, -- empty until handled
    attempts     integer NOT NULL DEFAULT 0, -- how many tries to handle it
    last_error   text, -- why handling it failed
    CONSTRAINT payment_webhook_events_once UNIQUE (provider, event_id)
);
CREATE INDEX payment_webhook_events_todo_idx ON payment_webhook_events (received_at) WHERE processed_at IS NULL;

-- PURPOSE: Every status change of every payment. Rows are only ever added.
CREATE TABLE payment_status_history (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_id       bigint NOT NULL REFERENCES payments, -- which payment
    from_status      text, -- the old status
    to_status        text NOT NULL, -- the new status
    source           text NOT NULL CHECK (source IN ('api','webhook','staff','system')), -- what caused it
    webhook_event_id bigint REFERENCES payment_webhook_events, -- message that caused it, if any
    note             text, -- extra detail
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_status_history_payment_idx ON payment_status_history (payment_id, created_at);
CREATE TRIGGER payment_status_history_append_only BEFORE UPDATE OR DELETE ON payment_status_history
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- PURPOSE: Money returned, fully or partly, against one successful payment.
CREATE TABLE refunds (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_id         bigint NOT NULL REFERENCES payments, -- the payment being returned
    amount_paise       bigint NOT NULL CHECK (amount_paise > 0),
    status             text NOT NULL DEFAULT 'requested'
                       CHECK (status IN ('requested','processing','succeeded','failed')),
    reason             text NOT NULL,
    provider_refund_id text, -- the payment company's id for the refund
    idempotency_key    text NOT NULL UNIQUE, -- stops the same refund being sent twice
    requested_by       bigint REFERENCES staff_users, -- empty for automatic refunds
    approved_by        bigint REFERENCES staff_users, -- manager who approved it
    processed_at       timestamptz, -- when the money went back
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX refunds_provider_refund_key ON refunds (payment_id, provider_refund_id);
CREATE INDEX refunds_open_idx ON refunds (status) WHERE status IN ('requested','processing');

-- PURPOSE: Extra charges on a bill, such as room-service food, laundry, fees and corrections.
CREATE TABLE folio_charges (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id        bigint NOT NULL REFERENCES bookings, -- whose bill
    stay_id           bigint REFERENCES stays, -- which room visit
    food_order_id     bigint UNIQUE, -- the food order, so it is never billed twice
    charge_type       text NOT NULL CHECK (charge_type IN ('food','service','fee','adjustment')), -- food, service, fee or correction
    description       text NOT NULL,
    quantity          integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit_amount_paise bigint NOT NULL, -- only a correction may be negative
    tax_percent       numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent BETWEEN 0 AND 100), -- tax rate used
    tax_paise         bigint NOT NULL DEFAULT 0,
    voided_at         timestamptz, -- cancelled charges stay visible
    voided_by         bigint REFERENCES staff_users, -- who cancelled the charge
    void_reason       text, -- why the charge was cancelled
    created_by        bigint REFERENCES staff_users, -- who added the charge
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT folio_charges_negative_check CHECK (charge_type = 'adjustment' OR unit_amount_paise >= 0),
    CONSTRAINT folio_charges_food_check CHECK (food_order_id IS NULL OR charge_type = 'food'),
    CONSTRAINT folio_charges_void_check CHECK (voided_at IS NULL OR void_reason IS NOT NULL)
);
CREATE INDEX folio_charges_booking_idx ON folio_charges (booking_id) WHERE voided_at IS NULL;
CREATE INDEX folio_charges_stay_idx ON folio_charges (stay_id);

-- PURPOSE: The final bill given to a guest: a frozen copy that does not change.
CREATE TABLE invoices (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id     bigint NOT NULL REFERENCES bookings, -- whose bill
    invoice_number text NOT NULL UNIQUE, -- consecutive, such as AK/26-27/00001
    status         text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','cancelled')),
    subtotal_paise bigint NOT NULL CHECK (subtotal_paise >= 0), -- before tax
    tax_paise      bigint NOT NULL CHECK (tax_paise >= 0),
    total_paise    bigint NOT NULL CHECK (total_paise >= 0),
    details        jsonb NOT NULL, -- guest and line items exactly as billed
    issued_at      timestamptz NOT NULL DEFAULT now(), -- when the bill was made
    issued_by      bigint NOT NULL REFERENCES staff_users, -- who made the bill
    cancelled_at   timestamptz, -- when the bill was cancelled
    cancel_reason  text, -- why the bill was cancelled
    CONSTRAINT invoices_total_check CHECK (total_paise = subtotal_paise + tax_paise),
    CONSTRAINT invoices_cancel_check CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE UNIQUE INDEX invoices_one_active_per_booking ON invoices (booking_id) WHERE status = 'issued';
CREATE INDEX invoices_booking_idx ON invoices (booking_id);

-- PURPOSE: The last number used, for gap-free invoice and order numbers.
CREATE TABLE document_sequences (
    name       text NOT NULL, -- such as invoice
    period     text NOT NULL, -- such as 2026-27
    last_value bigint NOT NULL CHECK (last_value > 0), -- last number given out
    PRIMARY KEY (name, period)
);

-- =====================================================================
-- GROUP: Room service and restaurant
-- =====================================================================

-- PURPOSE: The QR sticker of each room. The code names the room; it is not a password.
CREATE TABLE room_qr_codes (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id     bigint NOT NULL REFERENCES rooms, -- the room the sticker is in
    public_code text NOT NULL UNIQUE CHECK (length(public_code) >= 20), -- random text inside the QR link
    created_by  bigint NOT NULL REFERENCES staff_users, -- who made the sticker
    created_at  timestamptz NOT NULL DEFAULT now(),
    revoked_at  timestamptz, -- old sticker switched off
    revoked_by  bigint REFERENCES staff_users -- who switched it off
);
CREATE UNIQUE INDEX room_qr_codes_one_active ON room_qr_codes (room_id) WHERE revoked_at IS NULL;
CREATE INDEX room_qr_codes_room_idx ON room_qr_codes (room_id);

-- PURPOSE: The 6-digit PIN of one stay, needed together with the room QR. Only its fingerprint is stored.
CREATE TABLE stay_access_codes (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    stay_id         bigint NOT NULL REFERENCES stays, -- whose PIN
    code_hash       bytea NOT NULL, -- fingerprint of the PIN made with a server secret
    failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0), -- wrong PINs entered
    locked_until    timestamptz, -- blocked until this time after too many wrong PINs
    created_by      bigint NOT NULL REFERENCES staff_users, -- who gave the PIN
    created_at      timestamptz NOT NULL DEFAULT now(),
    revoked_at      timestamptz -- switched off by checkout or a new PIN
);
CREATE UNIQUE INDEX stay_access_codes_one_active ON stay_access_codes (stay_id) WHERE revoked_at IS NULL;

-- PURPOSE: A guest phone that has logged in to room service. It ends at checkout.
CREATE TABLE guest_sessions (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    stay_id      bigint NOT NULL REFERENCES stays, -- which stay it belongs to
    token_hash   bytea NOT NULL UNIQUE, -- fingerprint of the secret in the phone's cookie
    user_agent   text, -- phone and browser
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(), -- last time the phone used the portal
    expires_at   timestamptz NOT NULL, -- ends even if checkout is forgotten
    revoked_at   timestamptz -- ended by checkout or staff
);
CREATE INDEX guest_sessions_stay_idx ON guest_sessions (stay_id) WHERE revoked_at IS NULL;

-- PURPOSE: Menu sections, such as Breakfast or Main Course.
CREATE TABLE menu_categories (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text NOT NULL UNIQUE,
    description text,
    media_id    bigint REFERENCES media_assets, -- picture
    sort_order  integer NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- PURPOSE: Dishes and drinks.
CREATE TABLE menu_items (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id  bigint NOT NULL REFERENCES menu_categories, -- menu section
    name         text NOT NULL,
    description  text NOT NULL DEFAULT '',
    price_paise  bigint NOT NULL CHECK (price_paise >= 0), -- used when the dish has no sizes
    food_type    text NOT NULL CHECK (food_type IN ('veg','non_veg','egg')), -- veg or non-veg mark
    is_available boolean NOT NULL DEFAULT true, -- false means sold out today
    is_active    boolean NOT NULL DEFAULT true, -- false means removed from the menu
    media_id     bigint REFERENCES media_assets, -- picture
    sort_order   integer NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX menu_items_name_key ON menu_items (category_id, lower(name));

-- PURPOSE: Sizes of a dish, such as Half and Full, each with its own price.
CREATE TABLE menu_item_variants (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    menu_item_id bigint NOT NULL REFERENCES menu_items ON DELETE CASCADE, -- the dish
    name         text NOT NULL, -- such as Half
    price_paise  bigint NOT NULL CHECK (price_paise >= 0),
    is_available boolean NOT NULL DEFAULT true, -- false means this size is sold out
    sort_order   integer NOT NULL DEFAULT 0,
    CONSTRAINT menu_item_variants_name_key UNIQUE (menu_item_id, name)
);

-- PURPOSE: One room-service order.
CREATE TABLE food_orders (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_number         text NOT NULL UNIQUE, -- such as RS-261224-007
    stay_id              bigint NOT NULL REFERENCES stays, -- who ordered
    room_id              bigint NOT NULL REFERENCES rooms, -- where to deliver, copied at order time
    guest_session_id     bigint REFERENCES guest_sessions, -- guest phone that ordered
    placed_by_staff_id   bigint REFERENCES staff_users, -- staff member who took the order instead
    status               text NOT NULL DEFAULT 'received'
                         CHECK (status IN ('received','preparing','ready','out_for_delivery','delivered','cancelled')),
    special_instructions text CHECK (length(special_instructions) <= 500), -- the guest's note to the kitchen
    subtotal_paise       bigint NOT NULL CHECK (subtotal_paise >= 0), -- before tax
    tax_paise            bigint NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    total_paise          bigint NOT NULL,
    handled_by_staff_id  bigint REFERENCES staff_users, -- staff looking after it
    cancel_reason        text, -- why it was cancelled
    cancelled_at         timestamptz, -- when it was cancelled
    delivered_at         timestamptz, -- when it reached the room
    idempotency_key      text NOT NULL, -- stops a double tap ordering twice
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT food_orders_total_check CHECK (total_paise = subtotal_paise + tax_paise),
    CONSTRAINT food_orders_placer_check CHECK (num_nonnulls(guest_session_id, placed_by_staff_id) = 1),
    CONSTRAINT food_orders_cancel_check CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
    CONSTRAINT food_orders_delivered_check CHECK (status <> 'delivered' OR delivered_at IS NOT NULL),
    CONSTRAINT food_orders_once UNIQUE (stay_id, idempotency_key)
);
CREATE INDEX food_orders_open_idx ON food_orders (status, created_at) WHERE status NOT IN ('delivered','cancelled');
CREATE INDEX food_orders_created_idx ON food_orders (created_at);
ALTER TABLE folio_charges ADD CONSTRAINT folio_charges_food_order_id_fkey
    FOREIGN KEY (food_order_id) REFERENCES food_orders;

-- PURPOSE: The dishes inside an order, with name and price copied at order time.
CREATE TABLE food_order_items (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    food_order_id    bigint NOT NULL REFERENCES food_orders ON DELETE CASCADE, -- which order
    menu_item_id     bigint NOT NULL REFERENCES menu_items, -- which dish
    variant_id       bigint REFERENCES menu_item_variants ON DELETE SET NULL, -- which size
    item_name        text NOT NULL, -- copied dish name
    variant_name     text, -- copied size name
    unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0), -- copied price
    quantity         smallint NOT NULL CHECK (quantity BETWEEN 1 AND 50),
    tax_percent      numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent BETWEEN 0 AND 100), -- tax rate used
    line_total_paise bigint GENERATED ALWAYS AS (unit_price_paise * quantity) STORED, -- worked out by the database
    notes            text -- such as less spicy
);
CREATE INDEX food_order_items_order_idx ON food_order_items (food_order_id);
CREATE INDEX food_order_items_item_idx ON food_order_items (menu_item_id);

-- PURPOSE: Every status change of every food order. Rows are only ever added.
CREATE TABLE food_order_status_history (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    food_order_id       bigint NOT NULL REFERENCES food_orders, -- which order
    from_status         text, -- the old status
    to_status           text NOT NULL, -- the new status
    changed_by_staff_id bigint REFERENCES staff_users, -- empty means the guest or the system
    note                text, -- extra detail
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX food_order_status_history_order_idx ON food_order_status_history (food_order_id, created_at);
CREATE TRIGGER food_order_status_history_append_only BEFORE UPDATE OR DELETE ON food_order_status_history
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- =====================================================================
-- GROUP: Notifications
-- =====================================================================

-- PURPOSE: Emails waiting to be sent. Written together with the event, so no email is silently lost.
CREATE TABLE notification_outbox (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    channel             text NOT NULL DEFAULT 'email' CHECK (channel IN ('email')), -- only email for now
    template            text NOT NULL, -- such as booking_confirmed
    recipient           text NOT NULL, -- email address
    payload             jsonb NOT NULL DEFAULT '{}', -- values filled into the email
    booking_id          bigint REFERENCES bookings, -- related booking
    dedupe_key          text NOT NULL UNIQUE, -- the same event is never queued twice
    status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','sending','sent','failed','cancelled')),
    attempts            smallint NOT NULL DEFAULT 0, -- tries so far
    max_attempts        smallint NOT NULL DEFAULT 8, -- give up after this many
    next_attempt_at     timestamptz NOT NULL DEFAULT now(), -- when to try next
    locked_at           timestamptz, -- a worker is sending it now
    last_error          text, -- why sending failed
    provider_message_id text, -- the email service's id
    sent_at             timestamptz, -- when it was sent
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_outbox_due_idx ON notification_outbox (next_attempt_at) WHERE status IN ('pending','sending');
CREATE INDEX notification_outbox_booking_idx ON notification_outbox (booking_id);

-- =====================================================================
-- Availability: the heart of the booking engine
-- =====================================================================

-- A booking keeps its rooms only in these situations
CREATE FUNCTION booking_holds_rooms(p_status text, p_hold_expires_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT p_status IN ('confirmed','checked_in')
        OR (p_status IN ('pending_payment','requested') AND p_hold_expires_at > now())
$$;

-- Rooms of one type for each night: total, booked, blocked and free
CREATE FUNCTION room_type_availability(p_room_type_id bigint, p_from date, p_to date)
RETURNS TABLE (night date, total_rooms int, booked int, blocked int, free int)
LANGUAGE sql STABLE AS $$
    WITH nights AS (
        SELECT generate_series(p_from, p_to - 1, interval '1 day')::date AS night
    ),
    total AS (
        SELECT count(*)::int AS n FROM rooms WHERE room_type_id = p_room_type_id AND is_active
    )
    SELECT d.night, total.n, b.n, k.n, total.n - b.n - k.n
    FROM nights d
    CROSS JOIN total
    CROSS JOIN LATERAL (
        SELECT count(*)::int AS n
        FROM booking_rooms br
        JOIN bookings bk ON bk.id = br.booking_id
        LEFT JOIN room_allocations ra
               ON ra.booking_room_id = br.id AND ra.released_at IS NULL
              AND d.night >= ra.start_date AND d.night < ra.end_date
        LEFT JOIN rooms assigned ON assigned.id = ra.room_id
        WHERE br.cancelled_at IS NULL
          AND d.night >= br.check_in
          -- A guest still in the room after the departure date also takes it tonight
          AND (d.night < br.check_out OR (d.night = hotel_today() AND br.check_out < d.night AND EXISTS (
                SELECT 1 FROM stays s WHERE s.booking_room_id = br.id AND s.status = 'in_house')))
          AND booking_holds_rooms(bk.status, bk.hold_expires_at)
          AND NOT EXISTS (SELECT 1 FROM stays s WHERE s.booking_room_id = br.id AND s.status = 'checked_out')
          -- A guest moved or upgraded to another type uses a room of that type instead
          AND coalesce(assigned.room_type_id, br.room_type_id) = p_room_type_id
    ) b
    CROSS JOIN LATERAL (
        SELECT count(*)::int AS n
        FROM room_allocations ra
        JOIN rooms r ON r.id = ra.room_id
        WHERE ra.kind = 'block' AND ra.released_at IS NULL
          AND r.room_type_id = p_room_type_id AND r.is_active
          AND d.night >= ra.start_date AND d.night < ra.end_date
    ) k
    ORDER BY d.night
$$;

-- Refuses to sell more rooms of a type than the hotel has
CREATE FUNCTION assert_room_type_capacity(p_room_type_id bigint, p_from date, p_to date)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    full_night date;
BEGIN
    IF p_from >= p_to THEN
        RETURN;
    END IF;
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'room changes must run at read committed isolation' USING ERRCODE = 'AK004';
    END IF;
    -- One change at a time per room type: others wait here until this transaction ends
    PERFORM 1 FROM room_types WHERE id = p_room_type_id FOR NO KEY UPDATE;
    SELECT night INTO full_night
    FROM room_type_availability(p_room_type_id, p_from, p_to)
    WHERE free < 0
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'no room of type % is left on %', p_room_type_id, full_night USING ERRCODE = 'AK001';
    END IF;
END $$;

-- A booked room was added, moved to other dates or restored
CREATE FUNCTION check_booking_room_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    line booking_rooms%ROWTYPE;
    booking bookings%ROWTYPE;
BEGIN
    SELECT * INTO line FROM booking_rooms WHERE id = NEW.id;
    IF NOT FOUND OR line.cancelled_at IS NOT NULL THEN
        RETURN NULL;
    END IF;
    SELECT * INTO booking FROM bookings WHERE id = line.booking_id;
    IF NOT booking_holds_rooms(booking.status, booking.hold_expires_at) THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.cancelled_at IS NULL AND OLD.booking_id = line.booking_id
       AND OLD.room_type_id = line.room_type_id THEN
        -- Only nights the line did not have before are new demand
        PERFORM assert_room_type_capacity(line.room_type_id, line.check_in, LEAST(line.check_out, OLD.check_in));
        PERFORM assert_room_type_capacity(line.room_type_id, GREATEST(line.check_in, OLD.check_out), line.check_out);
    ELSE
        PERFORM assert_room_type_capacity(line.room_type_id, line.check_in, line.check_out);
    END IF;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER booking_rooms_capacity
    AFTER INSERT OR UPDATE ON booking_rooms
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_booking_room_capacity();

-- A booking that was not firm starts holding rooms (confirmed after payment, or an old hold revived)
CREATE FUNCTION check_booking_status_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    booking bookings%ROWTYPE;
    line record;
BEGIN
    IF OLD.status IN ('confirmed','checked_in') THEN
        RETURN NULL;
    END IF;
    SELECT * INTO booking FROM bookings WHERE id = NEW.id;
    IF NOT booking_holds_rooms(booking.status, booking.hold_expires_at) THEN
        RETURN NULL;
    END IF;
    FOR line IN
        SELECT room_type_id, check_in, check_out FROM booking_rooms
        WHERE booking_id = NEW.id AND cancelled_at IS NULL
        ORDER BY room_type_id
    LOOP
        PERFORM assert_room_type_capacity(line.room_type_id, line.check_in, line.check_out);
    END LOOP;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER bookings_capacity
    AFTER UPDATE OF status, hold_expires_at ON bookings
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_booking_status_capacity();

-- A guest was given a room of a different type, or taken back out of one
CREATE FUNCTION check_allocation_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    allocation room_allocations%ROWTYPE;
    line record;
    assigned_type bigint;
BEGIN
    SELECT * INTO allocation FROM room_allocations WHERE id = NEW.id;
    -- A repair block is always allowed: a broken room is broken
    IF NOT FOUND OR allocation.kind <> 'guest' THEN
        RETURN NULL;
    END IF;
    SELECT br.id, br.room_type_id, br.cancelled_at, bk.status, bk.hold_expires_at INTO line
    FROM booking_rooms br JOIN bookings bk ON bk.id = br.booking_id
    WHERE br.id = allocation.booking_room_id;
    IF line.cancelled_at IS NOT NULL
       OR NOT booking_holds_rooms(line.status, line.hold_expires_at)
       OR EXISTS (SELECT 1 FROM stays WHERE booking_room_id = line.id AND status = 'checked_out') THEN
        RETURN NULL;
    END IF;
    SELECT room_type_id INTO assigned_type FROM rooms WHERE id = allocation.room_id;
    -- A room of the booked type changes nothing about how many are left
    IF assigned_type = line.room_type_id THEN
        RETURN NULL;
    END IF;
    IF allocation.released_at IS NOT NULL THEN
        PERFORM assert_room_type_capacity(line.room_type_id, allocation.start_date, allocation.end_date);
        RETURN NULL;
    END IF;
    PERFORM assert_room_type_capacity(assigned_type, allocation.start_date, allocation.end_date);
    IF TG_OP = 'UPDATE' THEN
        PERFORM assert_room_type_capacity(line.room_type_id, OLD.start_date, LEAST(OLD.end_date, allocation.start_date));
        PERFORM assert_room_type_capacity(line.room_type_id, GREATEST(OLD.start_date, allocation.end_date), OLD.end_date);
    END IF;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER room_allocations_capacity
    AFTER INSERT OR UPDATE ON room_allocations
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_allocation_capacity();

-- =====================================================================
-- Other safety rules enforced by the database itself
-- =====================================================================

-- Refunds can never add up to more than the payment
CREATE FUNCTION check_refund_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    paid payments%ROWTYPE;
    total numeric;
BEGIN
    -- Lock the payment so two refunds cannot pass this check at the same moment
    SELECT * INTO paid FROM payments WHERE id = NEW.payment_id FOR NO KEY UPDATE;
    IF paid.status <> 'succeeded' THEN
        RAISE EXCEPTION 'payment % was not successful, so it cannot be refunded', NEW.payment_id USING ERRCODE = 'AK003';
    END IF;
    SELECT coalesce(sum(amount_paise), 0) INTO total
    FROM refunds WHERE payment_id = NEW.payment_id AND status <> 'failed';
    IF total > paid.amount_paise THEN
        RAISE EXCEPTION 'refunds (%) would be more than the payment (%)', total, paid.amount_paise USING ERRCODE = 'AK003';
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER refunds_total_check AFTER INSERT OR UPDATE ON refunds
    FOR EACH ROW WHEN (NEW.status <> 'failed') EXECUTE FUNCTION check_refund_total();

-- A food order only moves forward
CREATE FUNCTION check_food_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (OLD.status, NEW.status) NOT IN (
        ('received','preparing'), ('received','cancelled'),
        ('preparing','ready'), ('preparing','cancelled'),
        ('ready','out_for_delivery'), ('ready','cancelled'),
        ('out_for_delivery','delivered'), ('out_for_delivery','cancelled')
    ) THEN
        RAISE EXCEPTION 'a food order cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'AK005';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER food_orders_status_flow BEFORE UPDATE OF status ON food_orders
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION check_food_order_status();

-- Checkout switches off room-service access immediately
CREATE FUNCTION end_guest_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE guest_sessions SET revoked_at = now() WHERE stay_id = NEW.id AND revoked_at IS NULL;
    UPDATE stay_access_codes SET revoked_at = now() WHERE stay_id = NEW.id AND revoked_at IS NULL;
    RETURN NULL;
END $$;

CREATE TRIGGER stays_end_guest_access AFTER UPDATE OF status ON stays
    FOR EACH ROW WHEN (NEW.status = 'checked_out') EXECUTE FUNCTION end_guest_access();

-- Checkout frees the physical room for the nights that were not used
CREATE FUNCTION free_room_after_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- Nights already slept stay as history
    UPDATE room_allocations SET end_date = hotel_today()
    WHERE booking_room_id = NEW.booking_room_id AND released_at IS NULL
      AND start_date < hotel_today() AND end_date > hotel_today();
    -- Nothing was slept in these, so they are released
    UPDATE room_allocations SET released_at = now()
    WHERE booking_room_id = NEW.booking_room_id AND released_at IS NULL AND start_date >= hotel_today();
    RETURN NULL;
END $$;

CREATE TRIGGER stays_free_room AFTER UPDATE OF status ON stays
    FOR EACH ROW WHEN (NEW.status = 'checked_out') EXECUTE FUNCTION free_room_after_checkout();

-- A booking that ends, or a room removed from it, lets go of its physical rooms
CREATE FUNCTION release_booked_rooms() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    lines bigint[];
BEGIN
    IF TG_TABLE_NAME = 'bookings' THEN
        SELECT array_agg(id) INTO lines FROM booking_rooms WHERE booking_id = NEW.id;
    ELSE
        lines := ARRAY[NEW.id];
    END IF;
    IF EXISTS (SELECT 1 FROM stays WHERE booking_room_id = ANY (lines) AND status = 'in_house') THEN
        RAISE EXCEPTION 'check the guest out before ending this booking' USING ERRCODE = 'AK006';
    END IF;
    UPDATE room_allocations SET released_at = now()
    WHERE booking_room_id = ANY (lines) AND released_at IS NULL;
    RETURN NULL;
END $$;

CREATE TRIGGER bookings_release_rooms AFTER UPDATE OF status ON bookings
    FOR EACH ROW WHEN (NEW.status IN ('cancelled','rejected','expired','no_show'))
    EXECUTE FUNCTION release_booked_rooms();

CREATE TRIGGER booking_rooms_release_rooms AFTER UPDATE OF cancelled_at ON booking_rooms
    FOR EACH ROW WHEN (NEW.cancelled_at IS NOT NULL)
    EXECUTE FUNCTION release_booked_rooms();

-- Gives the next number without gaps. A rolled-back transaction gives its number back
CREATE FUNCTION next_document_number(p_name text, p_period text) RETURNS bigint LANGUAGE sql AS $$
    INSERT INTO document_sequences (name, period, last_value) VALUES (p_name, p_period, 1)
    ON CONFLICT (name, period) DO UPDATE SET last_value = document_sequences.last_value + 1
    RETURNING last_value
$$;

-- Keep updated_at correct on every table that has it
DO $$
DECLARE
    name text;
BEGIN
    FOR name IN
        SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = current_schema() AND c.column_name = 'updated_at' AND t.table_type = 'BASE TABLE'
    LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
                       name || '_updated_at', name);
    END LOOP;
END $$;

-- =====================================================================
-- Views: answers that are always calculated, never stored
-- =====================================================================

-- The situation of every room right now
CREATE VIEW v_room_status AS
SELECT r.id AS room_id, r.room_number, r.floor, t.id AS room_type_id, t.name AS room_type,
       r.housekeeping_status, s.id AS stay_id,
       CASE
           WHEN NOT r.is_active THEN 'inactive'
           WHEN s.id IS NOT NULL THEN 'occupied'
           WHEN blocked.id IS NOT NULL THEN 'out_of_order'
           WHEN arriving.id IS NOT NULL THEN 'arriving_today'
           WHEN r.housekeeping_status IN ('dirty','cleaning') THEN 'needs_cleaning'
           ELSE 'available'
       END AS status
FROM rooms r
JOIN room_types t ON t.id = r.room_type_id
LEFT JOIN stays s ON s.room_id = r.id AND s.status = 'in_house'
LEFT JOIN LATERAL (
    SELECT ra.id FROM room_allocations ra
    WHERE ra.room_id = r.id AND ra.kind = 'block' AND ra.released_at IS NULL
      AND hotel_today() >= ra.start_date AND hotel_today() < ra.end_date
    LIMIT 1
) blocked ON true
LEFT JOIN LATERAL (
    SELECT ra.id FROM room_allocations ra
    JOIN booking_rooms br ON br.id = ra.booking_room_id
    JOIN bookings b ON b.id = br.booking_id
    WHERE ra.room_id = r.id AND ra.released_at IS NULL AND ra.start_date = hotel_today()
      AND b.status IN ('confirmed','checked_in')
      AND NOT EXISTS (SELECT 1 FROM stays x WHERE x.booking_room_id = br.id)
    LIMIT 1
) arriving ON true;

-- One line per booking with its dates and money
CREATE VIEW v_booking_summary AS
SELECT b.id AS booking_id, b.reference, b.status, b.source, b.created_at,
       g.full_name AS guest_name, g.phone AS guest_phone,
       l.check_in, l.check_out, l.rooms, l.people,
       m.room_paise, m.room_tax_paise, c.extra_paise,
       m.room_paise + m.room_tax_paise + c.extra_paise AS bill_paise,
       p.paid_paise, f.refunded_paise,
       m.room_paise + m.room_tax_paise + c.extra_paise - p.paid_paise + f.refunded_paise AS balance_paise
FROM bookings b
JOIN guests g ON g.id = b.guest_id
CROSS JOIN LATERAL (
    SELECT min(check_in) AS check_in, max(check_out) AS check_out,
           count(*) AS rooms, sum(adults + children) AS people
    FROM booking_rooms WHERE booking_id = b.id AND cancelled_at IS NULL
) l
CROSS JOIN LATERAL (
    -- A cancelled booking owes nothing for rooms; any fee is added as an extra charge
    SELECT coalesce(sum(n.rate_paise - n.discount_paise), 0)::bigint AS room_paise,
           coalesce(sum(n.tax_paise), 0)::bigint AS room_tax_paise
    FROM booking_rooms br JOIN booking_room_nights n ON n.booking_room_id = br.id
    WHERE br.booking_id = b.id AND br.cancelled_at IS NULL
      AND b.status NOT IN ('cancelled','rejected','expired','no_show')
) m
CROSS JOIN LATERAL (
    SELECT coalesce(sum(quantity * unit_amount_paise + tax_paise), 0)::bigint AS extra_paise
    FROM folio_charges WHERE booking_id = b.id AND voided_at IS NULL
) c
CROSS JOIN LATERAL (
    SELECT coalesce(sum(amount_paise), 0)::bigint AS paid_paise
    FROM payments WHERE booking_id = b.id AND status = 'succeeded'
) p
CROSS JOIN LATERAL (
    SELECT coalesce(sum(r.amount_paise), 0)::bigint AS refunded_paise
    FROM refunds r JOIN payments pm ON pm.id = r.payment_id
    WHERE pm.booking_id = b.id AND r.status = 'succeeded'
) f;

-- =====================================================================
-- Fixed reference data: roles and what each may do
-- =====================================================================

INSERT INTO roles (code, name, description, is_system) VALUES
    ('super_admin', 'Super Admin', 'Full control', true),
    ('manager', 'Manager', 'Runs daily operations and sees reports', true),
    ('receptionist', 'Receptionist', 'Bookings, check-in, checkout and payments', true),
    ('restaurant', 'Restaurant Staff', 'Food orders and item availability', true),
    ('content_manager', 'Content Manager', 'Website content, gallery, blog and offers', true);

INSERT INTO permissions (code, description) VALUES
    ('dashboard.view', 'See the dashboard'),
    ('reports.view', 'See revenue and reports'),
    ('bookings.view', 'See bookings'),
    ('bookings.manage', 'Create and change bookings'),
    ('bookings.cancel', 'Cancel bookings and decide cancellation requests'),
    ('frontdesk.checkin', 'Check guests in'),
    ('frontdesk.checkout', 'Check guests out'),
    ('frontdesk.assign_room', 'Assign and move rooms'),
    ('guests.view', 'See guest details'),
    ('guests.manage', 'Change guest details'),
    ('guests.anonymise', 'Erase a guest''s personal details for good'),
    ('payments.view', 'See payments'),
    ('payments.record', 'Record payments and extra charges'),
    ('payments.refund', 'Refund money'),
    ('invoices.issue', 'Issue invoices'),
    ('rooms.view', 'See rooms'),
    ('rooms.manage', 'Change room types, rooms and repair blocks'),
    ('rates.manage', 'Change prices, taxes and cancellation rules'),
    ('housekeeping.update', 'Change cleaning status'),
    ('orders.view', 'See food orders'),
    ('orders.update', 'Move food orders forward or cancel them'),
    ('orders.create', 'Place an order for a guest'),
    ('menu.manage', 'Change menu items and prices'),
    ('menu.availability', 'Mark dishes available or sold out'),
    ('content.manage', 'Change website content and images'),
    ('enquiries.view', 'See enquiries'),
    ('enquiries.manage', 'Follow up enquiries'),
    ('settings.manage', 'Change hotel settings'),
    ('staff.view', 'See staff accounts'),
    ('staff.manage', 'Add, disable and reset staff accounts'),
    ('roles.manage', 'Change what each role may do'),
    ('audit.view', 'Read the audit diary');

-- Super Admin gets everything
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'super_admin';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'dashboard.view','reports.view','bookings.view','bookings.manage','bookings.cancel','frontdesk.checkin',
    'frontdesk.checkout','frontdesk.assign_room','guests.view','guests.manage','payments.view','payments.record',
    'payments.refund','invoices.issue','rooms.view','rooms.manage','rates.manage','housekeeping.update',
    'orders.view','orders.update','orders.create','menu.manage','menu.availability','content.manage',
    'enquiries.view','enquiries.manage','staff.view','audit.view'])
WHERE r.code = 'manager';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'dashboard.view','bookings.view','bookings.manage','bookings.cancel','frontdesk.checkin','frontdesk.checkout',
    'frontdesk.assign_room','guests.view','guests.manage','payments.view','payments.record','invoices.issue',
    'rooms.view','housekeeping.update','orders.view','orders.create','enquiries.view','enquiries.manage'])
WHERE r.code = 'receptionist';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'orders.view','orders.update','orders.create','menu.availability'])
WHERE r.code = 'restaurant';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY['content.manage'])
WHERE r.code = 'content_manager';

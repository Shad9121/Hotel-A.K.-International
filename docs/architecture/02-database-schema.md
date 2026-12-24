# Database schema (data dictionary)

Har table ka poora hisaab. Yeh file tested database se **automatic bani hai** ([schema.sql](schema.sql) ke comments ke saath), isliye haath se edit mat karna.

Total: **57 tables**, 88 foreign keys (links). Iske alawa `schema_migrations` table pehle se banti hai (migration ka record).

**Kaise padhein:** *Required* = yes matlab khaali nahi chhod sakte. *Links to* = yeh column kisi doosri table ki row ki taraf ishara karta hai. *Rules* = database khud inhe lagata hai. Money hamesha paise mein (₹100 = 10000).

## Contents

**Staff and access** (8): [`staff_users`](#staff_users), [`roles`](#roles), [`permissions`](#permissions), [`role_permissions`](#role_permissions), [`staff_user_roles`](#staff_user_roles), [`web_sessions`](#web_sessions), [`staff_password_resets`](#staff_password_resets), [`audit_logs`](#audit_logs)

**Images** (1): [`media_assets`](#media_assets)

**Rooms and prices** (9): [`room_types`](#room_types), [`amenities`](#amenities), [`room_type_amenities`](#room_type_amenities), [`rooms`](#rooms), [`room_type_images`](#room_type_images), [`rate_rules`](#rate_rules), [`tax_rules`](#tax_rules), [`cancellation_policies`](#cancellation_policies), [`cancellation_policy_rules`](#cancellation_policy_rules)

**Website content** (12): [`facility_groups`](#facility_groups), [`facilities`](#facilities), [`gallery_categories`](#gallery_categories), [`gallery_items`](#gallery_items), [`blog_categories`](#blog_categories), [`blog_posts`](#blog_posts), [`offers`](#offers), [`popups`](#popups), [`content_blocks`](#content_blocks), [`faq_groups`](#faq_groups), [`faqs`](#faqs), [`hotel_settings`](#hotel_settings)

**Guests and bookings** (7): [`guests`](#guests), [`bookings`](#bookings), [`booking_rooms`](#booking_rooms), [`booking_room_nights`](#booking_room_nights), [`booking_status_history`](#booking_status_history), [`cancellation_requests`](#cancellation_requests), [`enquiries`](#enquiries)

**Stays and room assignment** (3): [`stays`](#stays), [`stay_guests`](#stay_guests), [`room_allocations`](#room_allocations)

**Money** (7): [`payments`](#payments), [`payment_webhook_events`](#payment_webhook_events), [`payment_status_history`](#payment_status_history), [`refunds`](#refunds), [`folio_charges`](#folio_charges), [`invoices`](#invoices), [`document_sequences`](#document_sequences)

**Room service and restaurant** (9): [`room_qr_codes`](#room_qr_codes), [`stay_access_codes`](#stay_access_codes), [`guest_sessions`](#guest_sessions), [`menu_categories`](#menu_categories), [`menu_items`](#menu_items), [`menu_item_variants`](#menu_item_variants), [`food_orders`](#food_orders), [`food_order_items`](#food_order_items), [`food_order_status_history`](#food_order_status_history)

**Notifications** (1): [`notification_outbox`](#notification_outbox)

---

## Staff and access

### staff_users

One account for each staff member who can log in.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `full_name` | text | yes |  | Person's name |
| `email` | text | yes |  | Used to log in |
| `phone` | text |  |  | Contact number |
| `password_hash` | text | yes |  | Scrambled form of the password, never the password itself |
| `is_active` | boolean | yes | `true` | False means this person cannot log in |
| `must_change_password` | boolean | yes | `true` | True for a temporary password |
| `failed_login_count` | integer | yes | `0` | Wrong passwords in a row |
| `locked_until` | timestamptz |  |  | Login is blocked until this time |
| `last_login_at` | timestamptz |  |  | Last successful login |
| `created_by` | bigint |  |  | Who created this account |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `created_by` → `staff_users`
- **Constraints:**
  - `CHECK ((POSITION(('@') IN (email)) > 1))`
  - `CHECK ((failed_login_count >= 0))`
  - `CHECK (((length(full_name) >= 1) AND (length(full_name) <= 120)))`
  - Unique index: `(lower(email))`

### roles

Job types: Super Admin, Manager, Receptionist, Restaurant Staff, Content Manager.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `code` | text | yes |  | Fixed short name used by the program |
| `name` | text | yes |  | Name shown on screen |
| `description` | text |  |  | What this job does |
| `is_system` | boolean | yes | `false` | Built-in roles cannot be removed |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `code`
  - `CHECK ((code ~ '^[a-z_]+$'))`

### permissions

Every single action that can be allowed, for example "refund a payment".

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `code` | text | yes |  | Such as payments.refund |
| `description` | text | yes |  | The action in plain words |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `code`
  - `CHECK ((code ~ '^[a-z_]+\.[a-z_]+$'))`

### role_permissions

Which role may do which action.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `role_id` | bigint | yes |  | The role |
| `permission_id` | bigint | yes |  | The allowed action |

- **Primary key:** `role_id` + `permission_id`
- **Foreign keys:** `permission_id` → `permissions` (deleting the parent deletes these rows too); `role_id` → `roles` (deleting the parent deletes these rows too)
- **Indexes (for speed):** `(permission_id)`

### staff_user_roles

Which staff member has which role. One person may have more than one.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `staff_user_id` | bigint | yes |  | The staff member |
| `role_id` | bigint | yes |  | The role given |
| `assigned_by` | bigint |  |  | Who gave it |
| `assigned_at` | timestamptz | yes | current time | When it was given |

- **Primary key:** `staff_user_id` + `role_id`
- **Foreign keys:** `assigned_by` → `staff_users`; `role_id` → `roles`; `staff_user_id` → `staff_users` (deleting the parent deletes these rows too)
- **Indexes (for speed):** `(role_id)`

### web_sessions

Login sessions for staff pages and form protection. Filled by the connect-pg-simple library.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `sid` | varchar | yes |  | Random session id held in the browser cookie |
| `sess` | json | yes |  | Session data such as which staff member is logged in |
| `expire` | timestamp(6) | yes |  | When the session stops working |

- **Primary key:** `sid`
- **Indexes (for speed):** `(expire)`

### staff_password_resets

One-time links for resetting a staff password.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `staff_user_id` | bigint | yes |  | Whose password |
| `token_hash` | bytea | yes |  | Fingerprint of the secret in the link |
| `expires_at` | timestamptz | yes |  | Link stops working after this |
| `used_at` | timestamptz |  |  | Set once used, so it cannot be used again |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `staff_user_id` → `staff_users` (deleting the parent deletes these rows too)
- **Constraints:**
  - Unique: `token_hash`
- **Indexes (for speed):** `(staff_user_id)`

### audit_logs

A permanent diary of important actions: who did what, to which record, and when.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `actor_type` | text | yes |  | Who acted |
| `actor_staff_id` | bigint |  |  | The staff member, when staff acted |
| `action` | text | yes |  | Such as booking.cancelled |
| `entity_type` | text | yes |  | Kind of record, such as booking |
| `entity_id` | bigint |  |  | Id of that record |
| `changes` | jsonb |  |  | Old and new values |
| `ip` | inet |  |  | Internet address of the request |
| `user_agent` | text |  |  | Browser or device |
| `request_id` | text |  |  | Links to the server log |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `actor_staff_id` → `staff_users`
- **Constraints:**
  - `actor_type` must be one of: staff, guest, system
  - `CHECK (((actor_type <> 'staff') OR (actor_staff_id IS NOT NULL)))`
- **Indexes (for speed):** `(actor_staff_id, created_at)`, `(created_at)`, `(entity_type, entity_id)`
- **Automatic (trigger):** Rows can never be changed or deleted; The table cannot be emptied

---

## Images

### media_assets

A record of every uploaded picture. The file itself is kept in file storage, not in the database.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `storage_provider` | text | yes |  | Which storage holds the file |
| `storage_key` | text | yes |  | Where the file is inside that storage |
| `mime_type` | text | yes |  | File type |
| `size_bytes` | integer | yes |  | At most 10 MB |
| `width` | integer |  |  | Pixels |
| `height` | integer |  |  | Pixels |
| `alt_text` | text | yes | `''` | Description read aloud to blind visitors |
| `uploaded_by` | bigint |  |  | Who uploaded it |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `deleted_at` | timestamptz |  |  | Hidden first, file removed later |

- **Primary key:** `id`
- **Foreign keys:** `uploaded_by` → `staff_users`
- **Constraints:**
  - Unique: `storage_provider` + `storage_key`
  - `CHECK ((height > 0))`
  - `mime_type` must be one of: image/jpeg, image/png, image/webp, image/avif
  - `CHECK (((size_bytes >= 1) AND (size_bytes <= 10485760)))`
  - `storage_provider` must be one of: local, s3
  - `CHECK ((width > 0))`

---

## Rooms and prices

### room_types

The kinds of room the hotel sells, such as Deluxe or Suite. Not individual rooms.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `slug` | text | yes |  | Used in web addresses |
| `name` | text | yes |  | Such as Deluxe Room |
| `short_description` | text |  |  | One line for lists |
| `description` | text |  |  | Full description |
| `bed_type` | text |  |  | Such as one double bed |
| `size_sqft` | integer |  |  | Room size |
| `max_adults` | smallint |  |  | Most adults allowed |
| `max_children` | smallint | yes | `0` | Most children allowed |
| `max_occupancy` | smallint |  |  | Most people allowed |
| `base_rate_paise` | bigint |  |  | Normal price per night, empty until confirmed |
| `is_active` | boolean | yes | `true` | False means this type is retired |
| `is_bookable_online` | boolean | yes | `false` | Can guests book it on the website |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `name`
  - Unique: `slug`
  - `CHECK ((base_rate_paise >= 0))`
  - `CHECK (((NOT is_bookable_online) OR ((base_rate_paise IS NOT NULL) AND (max_adults IS NOT NULL) AND (max_occupancy IS NOT NULL))))`
  - `CHECK ((max_adults >= 1))`
  - `CHECK ((max_children >= 0))`
  - `CHECK ((max_occupancy >= 1))`
  - `CHECK ((max_occupancy >= max_adults))`
  - `CHECK ((size_sqft > 0))`
  - `CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))`

### amenities

A master list of room facilities, such as AC, TV or kettle.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `name` | text | yes |  | Such as Air conditioning |
| `icon` | text |  |  | Name of the small drawing used on the website |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Constraints:**
  - Unique index: `(lower(name))`

### room_type_amenities

Which room type has which facility.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `room_type_id` | bigint | yes |  | The room type |
| `amenity_id` | bigint | yes |  | The facility it has |

- **Primary key:** `room_type_id` + `amenity_id`
- **Foreign keys:** `amenity_id` → `amenities` (deleting the parent deletes these rows too); `room_type_id` → `room_types` (deleting the parent deletes these rows too)
- **Indexes (for speed):** `(amenity_id)`

### rooms

The real rooms in the building, one row per door number.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `room_type_id` | bigint | yes |  | Which kind of room this is |
| `room_number` | text | yes |  | Door number |
| `floor` | smallint |  |  | Floor number |
| `housekeeping_status` | text | yes | `'clean'` | Cleaning state |
| `is_active` | boolean | yes | `true` | False means not counted as a room for sale |
| `notes` | text |  |  | For staff only |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `room_type_id` → `room_types`
- **Constraints:**
  - Unique: `room_number`
  - `housekeeping_status` must be one of: clean, dirty, cleaning, inspected
  - `CHECK (((length(room_number) >= 1) AND (length(room_number) <= 10)))`
- **Indexes (for speed):** `(room_type_id) WHERE is_active`

### room_type_images

Pictures of each room type, in order.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `room_type_id` | bigint | yes |  | The room type |
| `media_id` | bigint | yes |  | The picture |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `is_cover` | boolean | yes | `false` | The main picture |

- **Primary key:** `room_type_id` + `media_id`
- **Foreign keys:** `media_id` → `media_assets`; `room_type_id` → `room_types` (deleting the parent deletes these rows too)
- **Constraints:**
  - Unique index: `(room_type_id) WHERE is_cover`
- **Indexes (for speed):** `(media_id)`

### rate_rules

Special prices for certain dates or weekdays, such as a season or a weekend.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `room_type_id` | bigint | yes |  | Whose price changes |
| `name` | text | yes |  | Such as Weekend |
| `starts_on` | date | yes |  | First night |
| `ends_on` | date | yes |  | Last night, included |
| `weekdays` | smallint[] |  |  | 1 is Monday and 7 is Sunday, empty means every day |
| `rate_paise` | bigint | yes |  | Price per night |
| `priority` | integer | yes | `0` | Higher wins when two rules overlap |
| `is_active` | boolean | yes | `true` | False means no longer used |
| `created_by` | bigint |  |  | Who added it |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `created_by` → `staff_users`; `room_type_id` → `room_types`
- **Constraints:**
  - `CHECK ((ends_on >= starts_on))`
  - `CHECK ((rate_paise >= 0))`
  - `CHECK ((weekdays <@ ARRAY[(1), (2), (3), (4), (5), (6), (7)]))`
- **Indexes (for speed):** `(room_type_id, starts_on, ends_on) WHERE is_active`

### tax_rules

Tax percentages such as GST, with the dates and price ranges they apply to.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `name` | text | yes |  | Such as GST |
| `applies_to` | text | yes |  | What is taxed |
| `min_amount_paise` | bigint | yes | `0` | Lowest price per night or item |
| `max_amount_paise` | bigint |  |  | Highest price, empty means no limit |
| `rate_percent` | numeric(5,2) | yes |  | Tax percent |
| `effective_from` | date | yes |  | First day it applies |
| `effective_to` | date |  |  | Last day, empty means until changed |
| `is_active` | boolean | yes | `true` | False means no longer used |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Constraints:**
  - `CHECK ((max_amount_paise >= min_amount_paise))`
  - `applies_to` must be one of: room, food, service
  - `CHECK ((effective_to >= effective_from))`
  - `CHECK ((min_amount_paise >= 0))`
  - `CHECK (((rate_percent >= (0)) AND (rate_percent <= (100))))`
  - No overlap (`tax_rules_no_overlap`): `EXCLUDE USING gist (applies_to WITH =, daterange(effective_from, effective_to, '[]') WITH &&, int8range(min_amount_paise, max_amount_paise, '[]') WITH &&) WHERE (is_active)`

### cancellation_policies

Cancellation rules shown to guests.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `name` | text | yes |  | Such as Flexible |
| `description` | text | yes |  | Exact words shown to the guest |
| `is_default` | boolean | yes | `false` | Used when nothing else is chosen |
| `is_active` | boolean | yes | `true` | False means no longer used |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `name`
  - Unique index: `(is_default) WHERE is_default`

### cancellation_policy_rules

The steps of a cancellation rule: cancel this early, get this much back.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `policy_id` | bigint | yes |  | Which policy |
| `hours_before_checkin` | integer | yes |  | Notice needed |
| `refund_percent` | smallint | yes |  | Money returned |

- **Primary key:** `policy_id` + `hours_before_checkin`
- **Foreign keys:** `policy_id` → `cancellation_policies` (deleting the parent deletes these rows too)
- **Constraints:**
  - `CHECK ((hours_before_checkin >= 0))`
  - `CHECK (((refund_percent >= 0) AND (refund_percent <= 100)))`

---

## Website content

### facility_groups

Tabs on the Facilities page.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `slug` | text | yes |  | Used in web addresses |
| `name` | text | yes |  | Tab title |
| `sort_order` | integer | yes | `0` | Display order, smaller first |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `slug`

### facilities

Hotel services and facilities shown on the website.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `facility_group_id` | bigint | yes |  | Which tab |
| `slug` | text | yes |  | Short name used in the web address |
| `name` | text | yes |  | Such as Room service |
| `heading` | text |  |  | Optional longer title |
| `description` | text | yes | `''` | Opening line |
| `points` | text[] | yes | `'{}'[]` | Bullet points |
| `icon` | text |  |  | Small drawing for cards without a photo |
| `media_id` | bigint |  |  | Photo, if any |
| `show_enquire_button` | boolean | yes | `false` | Adds a "Talk to the hotel" button |
| `needs_confirmation` | boolean | yes | `false` | Shows "To be confirmed" |
| `is_published` | boolean | yes | `true` | True means visible on the website |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `facility_group_id` → `facility_groups`; `media_id` → `media_assets`
- **Constraints:**
  - Unique: `slug`
- **Indexes (for speed):** `(facility_group_id, sort_order)`

### gallery_categories

Filter buttons on the Gallery page.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `name` | text | yes |  | Such as Rooms |
| `sort_order` | integer | yes | `0` | Display order, smaller first |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `name`

### gallery_items

The photos on the Gallery page.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `category_id` | bigint | yes |  | Which filter button |
| `media_id` | bigint | yes |  | The picture |
| `caption` | text | yes |  | What the photo shows |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `is_published` | boolean | yes | `true` | True means visible on the website |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `category_id` → `gallery_categories`; `media_id` → `media_assets`
- **Indexes (for speed):** `(category_id, sort_order) WHERE is_published`

### blog_categories

Groups of blog articles.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `slug` | text | yes |  | Short name used in the web address |
| `name` | text | yes |  | Name |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `slug`

### blog_posts

Blog articles written in the admin panel.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `blog_category_id` | bigint |  |  | Its group |
| `slug` | text | yes |  | Web address |
| `title` | text | yes |  | Title |
| `excerpt` | text |  |  | Short summary |
| `body_markdown` | text | yes | `''` | Article text |
| `cover_media_id` | bigint |  |  | Main picture |
| `author_staff_id` | bigint |  |  | Who wrote it |
| `status` | text | yes | `'draft'` | Current stage |
| `published_at` | timestamptz |  |  | When it went live |
| `meta_title` | text |  |  | Title for search engines |
| `meta_description` | text |  |  | Summary for search engines |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `author_staff_id` → `staff_users`; `blog_category_id` → `blog_categories`; `cover_media_id` → `media_assets`
- **Constraints:**
  - Unique: `slug`
  - `CHECK (((status <> 'published') OR (published_at IS NOT NULL)))`
  - `CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))`
  - `status` must be one of: draft, published, archived
- **Indexes (for speed):** `(published_at DESC) WHERE (status = 'published')`

### offers

Promotional offers. With a promo code, the discount can be applied to a booking.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `slug` | text | yes |  | Short name used in the web address |
| `title` | text | yes |  | Title |
| `description` | text | yes | `''` | Description |
| `media_id` | bigint |  |  | Offer picture |
| `room_type_id` | bigint |  |  | Empty means all room types |
| `starts_on` | date | yes |  | First stay date it covers |
| `ends_on` | date | yes |  | Last stay date it covers |
| `promo_code` | text |  |  | Code the guest types |
| `discount_type` | text |  |  | Percent off, or fixed amount per night |
| `discount_value` | bigint |  |  | Percent, or paise per night |
| `min_nights` | smallint | yes | `1` | Shortest stay that qualifies |
| `is_published` | boolean | yes | `false` | True means visible on the website |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `media_id` → `media_assets`; `room_type_id` → `room_types`
- **Constraints:**
  - Unique: `slug`
  - `CHECK (((promo_code IS NULL) OR (discount_type IS NOT NULL)))`
  - `CHECK ((ends_on >= starts_on))`
  - `CHECK (((discount_type IS NULL) = (discount_value IS NULL)))`
  - `discount_type` must be one of: percent, flat
  - `CHECK ((discount_value > 0))`
  - `CHECK ((min_nights >= 1))`
  - `CHECK (((discount_type <> 'percent') OR (discount_value <= 100)))`
  - Unique index: `(upper(promo_code))`

### popups

Pop-up messages shown to website visitors.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `title` | text | yes |  | Title |
| `body` | text | yes | `''` | Main text |
| `media_id` | bigint |  |  | Picture |
| `button_label` | text |  |  | Words on the button |
| `button_url` | text |  |  | Only our pages or secure links |
| `starts_at` | timestamptz | yes |  | Show from this time |
| `ends_at` | timestamptz | yes |  | Stop showing after this time |
| `show_on_pages` | text[] | yes | `'{home}'[]` | Where it appears |
| `frequency` | text | yes | `'once_per_day'` | How often one visitor sees it |
| `priority` | integer | yes | `0` | Higher is shown first |
| `is_published` | boolean | yes | `false` | True means visible on the website |
| `created_by` | bigint |  |  | Who made it |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `created_by` → `staff_users`; `media_id` → `media_assets`
- **Constraints:**
  - `CHECK ((button_url ~ '^(/$\|/[^/]\|https://)'))`
  - `frequency` must be one of: once_per_visitor, once_per_day, every_visit
  - `CHECK ((ends_at > starts_at))`
- **Indexes (for speed):** `(starts_at, ends_at) WHERE is_published`

### content_blocks

Editable pieces of website text, such as the home page introduction.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `key` | text | yes |  | Such as home.about |
| `title` | text |  |  | Title |
| `body` | text | yes | `''` | Main text |
| `data` | jsonb | yes | `'{}'` | Extra settings for this block |
| `media_id` | bigint |  |  | Picture |
| `updated_by` | bigint |  |  | Who last edited it |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `key`
- **Foreign keys:** `media_id` → `media_assets`; `updated_by` → `staff_users`
- **Constraints:**
  - `CHECK ((key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'))`

### faq_groups

Question topics on the home page.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `slug` | text | yes |  | Short name used in the web address |
| `name` | text | yes |  | Such as Food |
| `sort_order` | integer | yes | `0` | Display order, smaller first |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `slug`

### faqs

Frequently asked questions and their answers.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `faq_group_id` | bigint | yes |  | Which topic |
| `question` | text | yes |  | The question |
| `answer` | text | yes |  | The answer |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `is_published` | boolean | yes | `true` | True means visible on the website |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `faq_group_id` → `faq_groups`
- **Indexes (for speed):** `(faq_group_id, sort_order)`

### hotel_settings

Hotel-wide values such as phone, address, check-in time and how long a room is held.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `key` | text | yes |  | Such as hotel.phone |
| `value` | jsonb | yes |  | The value |
| `is_public` | boolean | yes | `false` | May be shown on the website |
| `updated_by` | bigint |  |  | Who last changed it |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `key`
- **Foreign keys:** `updated_by` → `staff_users`
- **Constraints:**
  - `CHECK ((key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'))`

---

## Guests and bookings

### guests

People who book or stay. Guests do not have passwords.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `full_name` | text | yes |  | Person's name |
| `phone` | text | yes |  | Digits only |
| `email` | text |  |  | Email address |
| `nationality` | text |  |  | Needed for foreign-guest records |
| `address` | text |  |  | Home address |
| `id_type` | text |  |  | ID shown |
| `id_last4` | text |  |  | Only the last 4 characters, never the full number |
| `notes` | text |  |  | For staff only |
| `marketing_consent` | boolean | yes | `false` | Agreed to receive offers |
| `anonymised_at` | timestamptz |  |  | Personal details erased on request |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Constraints:**
  - `CHECK ((POSITION(('@') IN (email)) > 1))`
  - `CHECK (((length(full_name) >= 1) AND (length(full_name) <= 120)))`
  - `CHECK ((length(id_last4) <= 4))`
  - `id_type` must be one of: aadhaar, passport, driving_licence, voter_id, other
  - `CHECK ((phone ~ '^\+?[0-9]{8,15}$'))`
- **Indexes (for speed):** `(lower(email))`, `(lower(full_name) text_pattern_ops)`, `(phone)`

### bookings

One reservation: who booked and its current status. The rooms are in booking_rooms.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `reference` | text | yes |  | Such as AK-7QK4M9 |
| `guest_id` | bigint | yes |  | The person who booked |
| `status` | text | yes |  | Where the booking has reached |
| `source` | text | yes |  | How it arrived |
| `offer_id` | bigint |  |  | Offer used, if any |
| `cancellation_policy` | jsonb |  |  | Copy of the rule at the time of booking |
| `special_requests` | text |  |  | What the guest asked for |
| `internal_notes` | text |  |  | For staff only |
| `hold_expires_at` | timestamptz |  |  | An unpaid or unconfirmed booking releases its rooms after this |
| `access_version` | integer | yes | `1` | Raise it to cancel old private links |
| `idempotency_key` | text |  |  | Stops a double click from making two bookings |
| `created_by_staff_id` | bigint |  |  | Empty for website bookings |
| `confirmed_at` | timestamptz |  |  | When the booking was confirmed |
| `cancelled_at` | timestamptz |  |  | When it was cancelled |
| `cancel_reason` | text |  |  | Why it was cancelled |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `created_by_staff_id` → `staff_users`; `guest_id` → `guests`; `offer_id` → `offers`
- **Constraints:**
  - Unique: `idempotency_key`
  - Unique: `reference`
  - `CHECK (((status <> 'cancelled') OR (cancelled_at IS NOT NULL)))`
  - `CHECK (((status <> ALL (ARRAY['pending_payment', 'requested'])) OR (hold_expires_at IS NOT NULL)))`
  - `CHECK ((reference ~ '^AK-[0-9A-HJKMNP-TV-Z]{6}$'))`
  - `source` must be one of: website, walk_in, phone, whatsapp, ota
  - `CHECK ((length(special_requests) <= 1000))`
  - `status` must be one of: pending_payment, requested, confirmed, checked_in, checked_out, cancelled, rejected, expired, no_show
- **Indexes (for speed):** `(created_at)`, `(guest_id)`, `(hold_expires_at) WHERE (status = ANY (ARRAY['pending_payment', 'requested']))`, `(status, created_at)`
- **Automatic (trigger):** Re-checks capacity when an unconfirmed booking becomes confirmed or a hold is revived; When a booking is cancelled, rejected, expired or a no-show, frees its assigned rooms (refused while a guest is still in the room)

### booking_rooms

One room wanted inside a booking: which type, which nights, how many people.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | Which booking |
| `room_type_id` | bigint | yes |  | The type that was sold |
| `check_in` | date | yes |  | Arrival date |
| `check_out` | date | yes |  | Departure date |
| `adults` | smallint | yes |  | Number of adults |
| `children` | smallint | yes | `0` | Number of children |
| `cancelled_at` | timestamptz |  |  | This one room was removed from the booking |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `room_type_id` → `room_types`
- **Constraints:**
  - `CHECK ((adults >= 1))`
  - `CHECK ((children >= 0))`
  - `CHECK (((check_out > check_in) AND ((check_out - check_in) <= 60)))`
- **Indexes (for speed):** `(booking_id)`, `(check_in) WHERE (cancelled_at IS NULL)`, `(check_out) WHERE (cancelled_at IS NULL)`, `(room_type_id, check_in, check_out) WHERE (cancelled_at IS NULL)`
- **Automatic (trigger):** Refuses a booking that would oversell the room type (checked at commit); When one room is removed from a booking, frees the physical room (refused while a guest is in it)

### booking_room_nights

The price of every single night, copied at booking time so later price changes cannot alter it.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `booking_room_id` | bigint | yes |  | Which room of which booking |
| `stay_date` | date | yes |  | The night that starts on this date |
| `rate_paise` | bigint | yes |  | Price before discount |
| `discount_paise` | bigint | yes | `0` | Money taken off this night |
| `tax_percent` | numeric(5,2) | yes | `0` | Tax rate used for this night |
| `tax_paise` | bigint | yes | `0` | Tax amount in paise |

- **Primary key:** `booking_room_id` + `stay_date`
- **Foreign keys:** `booking_room_id` → `booking_rooms` (deleting the parent deletes these rows too)
- **Constraints:**
  - `CHECK ((discount_paise <= rate_paise))`
  - `CHECK ((discount_paise >= 0))`
  - `CHECK ((rate_paise >= 0))`
  - `CHECK ((tax_paise >= 0))`
  - `CHECK (((tax_percent >= (0)) AND (tax_percent <= (100))))`
- **Indexes (for speed):** `(stay_date)`

### booking_status_history

Every status change of every booking. Rows are only ever added.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | Which booking |
| `from_status` | text |  |  | Empty for a new booking |
| `to_status` | text | yes |  | The new status |
| `source` | text | yes |  | What caused it |
| `staff_id` | bigint |  |  | Staff member, if staff did it |
| `reason` | text |  |  | Why |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `staff_id` → `staff_users`
- **Constraints:**
  - `source` must be one of: guest, staff, system, payment
- **Indexes (for speed):** `(booking_id, created_at)`
- **Automatic (trigger):** Rows can never be changed or deleted

### cancellation_requests

A request to cancel a booking and what was decided.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | Which booking |
| `requested_by` | text | yes |  | Guest or staff |
| `reason` | text |  |  | Why |
| `status` | text | yes | `'pending'` | Current stage |
| `refund_quote_paise` | bigint |  |  | Refund worked out from the policy |
| `decided_by` | bigint |  |  | Empty when approved automatically |
| `decided_at` | timestamptz |  |  | When it was approved or rejected |
| `decision_note` | text |  |  | Note from whoever decided |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `decided_by` → `staff_users`
- **Constraints:**
  - `CHECK (((status = 'pending') OR (decided_at IS NOT NULL)))`
  - `CHECK ((refund_quote_paise >= 0))`
  - `requested_by` must be one of: guest, staff
  - `status` must be one of: pending, approved, rejected, withdrawn
  - Unique index: `(booking_id) WHERE (status = 'pending')`
- **Indexes (for speed):** `(booking_id)`

### enquiries

Messages from the contact form, so staff can follow up. WhatsApp still opens as today.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `type` | text | yes |  | What the enquiry is about |
| `full_name` | text | yes |  | Person's name |
| `phone` | text | yes |  | Phone number |
| `email` | text |  |  | Email address |
| `details` | jsonb | yes | `'{}'` | Answers that depend on the enquiry type |
| `message` | text |  |  | The visitor's own words |
| `status` | text | yes | `'new'` | Current stage |
| `handled_by` | bigint |  |  | Who followed up |
| `booking_id` | bigint |  |  | Booking it turned into |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `handled_by` → `staff_users`
- **Constraints:**
  - `CHECK (((length(full_name) >= 1) AND (length(full_name) <= 120)))`
  - `CHECK ((length(message) <= 1000))`
  - `status` must be one of: new, contacted, converted, closed
  - `type` must be one of: room, party, meeting, other
- **Indexes (for speed):** `(booking_id)`, `(status, created_at)`

---

## Stays and room assignment

### stays

A real visit, created at check-in and closed at checkout. QR access and food orders belong to it.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_room_id` | bigint | yes |  | The booked room being used |
| `room_id` | bigint | yes |  | The room the guests are in now |
| `status` | text | yes | `'in_house'` | Current stage |
| `checked_in_at` | timestamptz | yes | current time | Actual arrival |
| `checked_in_by` | bigint | yes |  | Staff member who checked the guest in |
| `checked_out_at` | timestamptz |  |  | Actual departure |
| `checked_out_by` | bigint |  |  | Staff member who did the checkout |
| `notes` | text |  |  | Notes |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_room_id` → `booking_rooms`; `checked_in_by` → `staff_users`; `checked_out_by` → `staff_users`; `room_id` → `rooms`
- **Constraints:**
  - Unique: `booking_room_id`
  - `CHECK (((status = 'checked_out') = (checked_out_at IS NOT NULL)))`
  - `status` must be one of: in_house, checked_out
  - `CHECK ((checked_out_at >= checked_in_at))`
  - Unique index: `(room_id) WHERE (status = 'in_house')`
- **Indexes (for speed):** `(room_id)`
- **Automatic (trigger):** At checkout, ends room-service logins and the PIN; At checkout, frees the physical room for the nights not used

### stay_guests

Everyone staying in the room during a stay, for the hotel's ID records.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `stay_id` | bigint | yes |  | Which stay |
| `guest_id` | bigint | yes |  | Which person |
| `is_primary` | boolean | yes | `false` | The main guest |
| `id_verified_at` | timestamptz |  |  | When their ID was checked |

- **Primary key:** `stay_id` + `guest_id`
- **Foreign keys:** `guest_id` → `guests`; `stay_id` → `stays` (deleting the parent deletes these rows too)
- **Constraints:**
  - Unique index: `(stay_id) WHERE is_primary`
- **Indexes (for speed):** `(guest_id)`

### room_allocations

Which physical room is taken on which nights, by a guest or by a repair block.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `room_id` | bigint | yes |  | The physical room |
| `kind` | text | yes |  | A guest, or blocked |
| `booking_room_id` | bigint |  |  | Set for guests only |
| `start_date` | date | yes |  | First night |
| `end_date` | date | yes |  | Leaving date, when the next guest may arrive |
| `block_reason` | text |  |  | Set for blocks only, such as AC repair |
| `released_at` | timestamptz |  |  | Unassigned or cancelled, so it no longer holds the room |
| `created_by` | bigint |  |  | Who assigned or blocked the room |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_room_id` → `booking_rooms`; `created_by` → `staff_users`; `room_id` → `rooms`
- **Constraints:**
  - `CHECK ((end_date > start_date))`
  - `kind` must be one of: guest, block
  - `CHECK ((((kind = 'guest') AND (booking_room_id IS NOT NULL) AND (block_reason IS NULL)) OR ((kind = 'block') AND (booking_room_id IS NULL) AND (block_reason IS NOT NULL))))`
  - No overlap (`room_allocations_no_overlap`): `EXCLUDE USING gist (room_id WITH =, daterange(start_date, end_date) WITH &&) WHERE ((released_at IS NULL))`
  - No overlap (`room_allocations_one_place`): `EXCLUDE USING gist (booking_room_id WITH =, daterange(start_date, end_date) WITH &&) WHERE ((released_at IS NULL))`
- **Indexes (for speed):** `(booking_room_id) WHERE (released_at IS NULL)`, `(start_date, end_date) WHERE (released_at IS NULL)`
- **Automatic (trigger):** Refuses an upgrade into a room type that has nothing left

---

## Money

### payments

Every payment attempt, online or at the desk. A retry is a new row, so history is kept.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | What is being paid for |
| `amount_paise` | bigint | yes |  | Amount in paise |
| `currency` | char(3) | yes | `'INR'` | Currency code |
| `method` | text | yes |  | How paid |
| `status` | text | yes | `'created'` | Current stage |
| `provider` | text |  |  | Payment company, for online payments |
| `provider_order_id` | text |  |  | Their id for the request |
| `provider_payment_id` | text |  |  | Their id for the money |
| `idempotency_key` | text | yes |  | Stops the same payment being started twice |
| `failure_reason` | text |  |  | Why the payment failed |
| `received_by` | bigint |  |  | Staff member, for desk payments |
| `paid_at` | timestamptz |  |  | When the money was confirmed |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `received_by` → `staff_users`
- **Constraints:**
  - Unique: `idempotency_key`
  - `CHECK ((amount_paise > 0))`
  - `method` must be one of: online, cash, upi, card, bank_transfer
  - `CHECK (((method <> 'online') OR (provider IS NOT NULL)))`
  - `CHECK (((status <> 'succeeded') OR (paid_at IS NOT NULL)))`
  - `status` must be one of: created, pending, succeeded, failed, expired
  - Unique index: `(provider, provider_order_id)`
  - Unique index: `(provider, provider_payment_id)`
- **Indexes (for speed):** `(booking_id)`, `(paid_at) WHERE (status = 'succeeded')`, `(status, created_at)`

### payment_webhook_events

Messages received from the payment company. Each message can be stored only once.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `provider` | text | yes |  | Payment company |
| `event_id` | text | yes |  | Their id for this message |
| `event_type` | text | yes |  | Such as payment captured |
| `payload` | jsonb | yes |  | The message as received |
| `received_at` | timestamptz | yes | current time | When the message arrived |
| `processed_at` | timestamptz |  |  | Empty until handled |
| `attempts` | integer | yes | `0` | How many tries to handle it |
| `last_error` | text |  |  | Why handling it failed |

- **Primary key:** `id`
- **Constraints:**
  - Unique: `provider` + `event_id`
- **Indexes (for speed):** `(received_at) WHERE (processed_at IS NULL)`

### payment_status_history

Every status change of every payment. Rows are only ever added.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `payment_id` | bigint | yes |  | Which payment |
| `from_status` | text |  |  | The old status |
| `to_status` | text | yes |  | The new status |
| `source` | text | yes |  | What caused it |
| `webhook_event_id` | bigint |  |  | Message that caused it, if any |
| `note` | text |  |  | Extra detail |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `payment_id` → `payments`; `webhook_event_id` → `payment_webhook_events`
- **Constraints:**
  - `source` must be one of: api, webhook, staff, system
- **Indexes (for speed):** `(payment_id, created_at)`
- **Automatic (trigger):** Rows can never be changed or deleted

### refunds

Money returned, fully or partly, against one successful payment.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `payment_id` | bigint | yes |  | The payment being returned |
| `amount_paise` | bigint | yes |  | Amount in paise |
| `status` | text | yes | `'requested'` | Current stage |
| `reason` | text | yes |  | Why |
| `provider_refund_id` | text |  |  | The payment company's id for the refund |
| `idempotency_key` | text | yes |  | Stops the same refund being sent twice |
| `requested_by` | bigint |  |  | Empty for automatic refunds |
| `approved_by` | bigint |  |  | Manager who approved it |
| `processed_at` | timestamptz |  |  | When the money went back |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `approved_by` → `staff_users`; `payment_id` → `payments`; `requested_by` → `staff_users`
- **Constraints:**
  - Unique: `idempotency_key`
  - `CHECK ((amount_paise > 0))`
  - `status` must be one of: requested, processing, succeeded, failed
  - Unique index: `(payment_id, provider_refund_id)`
- **Indexes (for speed):** `(status) WHERE (status = ANY (ARRAY['requested', 'processing']))`
- **Automatic (trigger):** Refuses refunds that add up to more than the payment

### folio_charges

Extra charges on a bill, such as room-service food, laundry, fees and corrections.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | Whose bill |
| `stay_id` | bigint |  |  | Which room visit |
| `food_order_id` | bigint |  |  | The food order, so it is never billed twice |
| `charge_type` | text | yes |  | Food, service, fee or correction |
| `description` | text | yes |  | Description |
| `quantity` | integer | yes | `1` | How many |
| `unit_amount_paise` | bigint | yes |  | Only a correction may be negative |
| `tax_percent` | numeric(5,2) | yes | `0` | Tax rate used |
| `tax_paise` | bigint | yes | `0` | Tax amount in paise |
| `voided_at` | timestamptz |  |  | Cancelled charges stay visible |
| `voided_by` | bigint |  |  | Who cancelled the charge |
| `void_reason` | text |  |  | Why the charge was cancelled |
| `created_by` | bigint |  |  | Who added the charge |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `created_by` → `staff_users`; `food_order_id` → `food_orders`; `stay_id` → `stays`; `voided_by` → `staff_users`
- **Constraints:**
  - Unique: `food_order_id`
  - `charge_type` must be one of: food, service, fee, adjustment
  - `CHECK (((food_order_id IS NULL) OR (charge_type = 'food')))`
  - `CHECK (((charge_type = 'adjustment') OR (unit_amount_paise >= 0)))`
  - `CHECK ((quantity > 0))`
  - `CHECK (((tax_percent >= (0)) AND (tax_percent <= (100))))`
  - `CHECK (((voided_at IS NULL) OR (void_reason IS NOT NULL)))`
- **Indexes (for speed):** `(booking_id) WHERE (voided_at IS NULL)`, `(stay_id)`

### invoices

The final bill given to a guest: a frozen copy that does not change.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `booking_id` | bigint | yes |  | Whose bill |
| `invoice_number` | text | yes |  | Consecutive, such as AK/26-27/00001 |
| `status` | text | yes | `'issued'` | Current stage |
| `subtotal_paise` | bigint | yes |  | Before tax |
| `tax_paise` | bigint | yes |  | Tax amount in paise |
| `total_paise` | bigint | yes |  | Final amount |
| `details` | jsonb | yes |  | Guest and line items exactly as billed |
| `issued_at` | timestamptz | yes | current time | When the bill was made |
| `issued_by` | bigint | yes |  | Who made the bill |
| `cancelled_at` | timestamptz |  |  | When the bill was cancelled |
| `cancel_reason` | text |  |  | Why the bill was cancelled |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`; `issued_by` → `staff_users`
- **Constraints:**
  - Unique: `invoice_number`
  - `CHECK (((status = 'cancelled') = (cancelled_at IS NOT NULL)))`
  - `status` must be one of: issued, cancelled
  - `CHECK ((subtotal_paise >= 0))`
  - `CHECK ((tax_paise >= 0))`
  - `CHECK ((total_paise = (subtotal_paise + tax_paise)))`
  - `CHECK ((total_paise >= 0))`
  - Unique index: `(booking_id) WHERE (status = 'issued')`
- **Indexes (for speed):** `(booking_id)`

### document_sequences

The last number used, for gap-free invoice and order numbers.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `name` | text | yes |  | Such as invoice |
| `period` | text | yes |  | Such as 2026-27 |
| `last_value` | bigint | yes |  | Last number given out |

- **Primary key:** `name` + `period`
- **Constraints:**
  - `CHECK ((last_value > 0))`

---

## Room service and restaurant

### room_qr_codes

The QR sticker of each room. The code names the room; it is not a password.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `room_id` | bigint | yes |  | The room the sticker is in |
| `public_code` | text | yes |  | Random text inside the QR link |
| `created_by` | bigint | yes |  | Who made the sticker |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `revoked_at` | timestamptz |  |  | Old sticker switched off |
| `revoked_by` | bigint |  |  | Who switched it off |

- **Primary key:** `id`
- **Foreign keys:** `created_by` → `staff_users`; `revoked_by` → `staff_users`; `room_id` → `rooms`
- **Constraints:**
  - Unique: `public_code`
  - `CHECK ((length(public_code) >= 20))`
  - Unique index: `(room_id) WHERE (revoked_at IS NULL)`
- **Indexes (for speed):** `(room_id)`

### stay_access_codes

The 6-digit PIN of one stay, needed together with the room QR. Only its fingerprint is stored.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `stay_id` | bigint | yes |  | Whose PIN |
| `code_hash` | bytea | yes |  | Fingerprint of the PIN made with a server secret |
| `failed_attempts` | integer | yes | `0` | Wrong PINs entered |
| `locked_until` | timestamptz |  |  | Blocked until this time after too many wrong PINs |
| `created_by` | bigint | yes |  | Who gave the PIN |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `revoked_at` | timestamptz |  |  | Switched off by checkout or a new PIN |

- **Primary key:** `id`
- **Foreign keys:** `created_by` → `staff_users`; `stay_id` → `stays`
- **Constraints:**
  - `CHECK ((failed_attempts >= 0))`
  - Unique index: `(stay_id) WHERE (revoked_at IS NULL)`

### guest_sessions

A guest phone that has logged in to room service. It ends at checkout.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `stay_id` | bigint | yes |  | Which stay it belongs to |
| `token_hash` | bytea | yes |  | Fingerprint of the secret in the phone's cookie |
| `user_agent` | text |  |  | Phone and browser |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `last_seen_at` | timestamptz | yes | current time | Last time the phone used the portal |
| `expires_at` | timestamptz | yes |  | Ends even if checkout is forgotten |
| `revoked_at` | timestamptz |  |  | Ended by checkout or staff |

- **Primary key:** `id`
- **Foreign keys:** `stay_id` → `stays`
- **Constraints:**
  - Unique: `token_hash`
- **Indexes (for speed):** `(stay_id) WHERE (revoked_at IS NULL)`

### menu_categories

Menu sections, such as Breakfast or Main Course.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `name` | text | yes |  | Name |
| `description` | text |  |  | Description |
| `media_id` | bigint |  |  | Picture |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `is_active` | boolean | yes | `true` | False means no longer used |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `media_id` → `media_assets`
- **Constraints:**
  - Unique: `name`

### menu_items

Dishes and drinks.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `category_id` | bigint | yes |  | Menu section |
| `name` | text | yes |  | Name |
| `description` | text | yes | `''` | Description |
| `price_paise` | bigint | yes |  | Used when the dish has no sizes |
| `food_type` | text | yes |  | Veg or non-veg mark |
| `is_available` | boolean | yes | `true` | False means sold out today |
| `is_active` | boolean | yes | `true` | False means removed from the menu |
| `media_id` | bigint |  |  | Picture |
| `sort_order` | integer | yes | `0` | Display order, smaller first |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `category_id` → `menu_categories`; `media_id` → `media_assets`
- **Constraints:**
  - `food_type` must be one of: veg, non_veg, egg
  - `CHECK ((price_paise >= 0))`
  - Unique index: `(category_id, lower(name))`

### menu_item_variants

Sizes of a dish, such as Half and Full, each with its own price.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `menu_item_id` | bigint | yes |  | The dish |
| `name` | text | yes |  | Such as Half |
| `price_paise` | bigint | yes |  | Price in paise |
| `is_available` | boolean | yes | `true` | False means this size is sold out |
| `sort_order` | integer | yes | `0` | Display order, smaller first |

- **Primary key:** `id`
- **Foreign keys:** `menu_item_id` → `menu_items` (deleting the parent deletes these rows too)
- **Constraints:**
  - Unique: `menu_item_id` + `name`
  - `CHECK ((price_paise >= 0))`

### food_orders

One room-service order.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `order_number` | text | yes |  | Such as RS-261224-007 |
| `stay_id` | bigint | yes |  | Who ordered |
| `room_id` | bigint | yes |  | Where to deliver, copied at order time |
| `guest_session_id` | bigint |  |  | Guest phone that ordered |
| `placed_by_staff_id` | bigint |  |  | Staff member who took the order instead |
| `status` | text | yes | `'received'` | Current stage |
| `special_instructions` | text |  |  | The guest's note to the kitchen |
| `subtotal_paise` | bigint | yes |  | Before tax |
| `tax_paise` | bigint | yes | `0` | Tax amount in paise |
| `total_paise` | bigint | yes |  | Final amount |
| `handled_by_staff_id` | bigint |  |  | Staff looking after it |
| `cancel_reason` | text |  |  | Why it was cancelled |
| `cancelled_at` | timestamptz |  |  | When it was cancelled |
| `delivered_at` | timestamptz |  |  | When it reached the room |
| `idempotency_key` | text | yes |  | Stops a double tap ordering twice |
| `created_at` | timestamptz | yes | current time | When the row was added |
| `updated_at` | timestamptz | yes | current time | When it was last changed (set by the database) |

- **Primary key:** `id`
- **Foreign keys:** `guest_session_id` → `guest_sessions`; `handled_by_staff_id` → `staff_users`; `placed_by_staff_id` → `staff_users`; `room_id` → `rooms`; `stay_id` → `stays`
- **Constraints:**
  - Unique: `stay_id` + `idempotency_key`
  - Unique: `order_number`
  - `CHECK (((status = 'cancelled') = (cancelled_at IS NOT NULL)))`
  - `CHECK (((status <> 'delivered') OR (delivered_at IS NOT NULL)))`
  - `CHECK ((num_nonnulls(guest_session_id, placed_by_staff_id) = 1))`
  - `CHECK ((length(special_instructions) <= 500))`
  - `status` must be one of: received, preparing, ready, out_for_delivery, delivered, cancelled
  - `CHECK ((subtotal_paise >= 0))`
  - `CHECK ((tax_paise >= 0))`
  - `CHECK ((total_paise = (subtotal_paise + tax_paise)))`
- **Indexes (for speed):** `(created_at)`, `(status, created_at) WHERE (status <> ALL (ARRAY['delivered', 'cancelled']))`
- **Automatic (trigger):** Only allows the order to move forward

### food_order_items

The dishes inside an order, with name and price copied at order time.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `food_order_id` | bigint | yes |  | Which order |
| `menu_item_id` | bigint | yes |  | Which dish |
| `variant_id` | bigint |  |  | Which size |
| `item_name` | text | yes |  | Copied dish name |
| `variant_name` | text |  |  | Copied size name |
| `unit_price_paise` | bigint | yes |  | Copied price |
| `quantity` | smallint | yes |  | How many |
| `tax_percent` | numeric(5,2) | yes | `0` | Tax rate used |
| `line_total_paise` | bigint |  | calculated | Worked out by the database |
| `notes` | text |  |  | Such as less spicy |

- **Primary key:** `id`
- **Foreign keys:** `food_order_id` → `food_orders` (deleting the parent deletes these rows too); `menu_item_id` → `menu_items`; `variant_id` → `menu_item_variants` (deleting the parent clears the link)
- **Constraints:**
  - `CHECK (((quantity >= 1) AND (quantity <= 50)))`
  - `CHECK (((tax_percent >= (0)) AND (tax_percent <= (100))))`
  - `CHECK ((unit_price_paise >= 0))`
- **Indexes (for speed):** `(menu_item_id)`, `(food_order_id)`

### food_order_status_history

Every status change of every food order. Rows are only ever added.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `food_order_id` | bigint | yes |  | Which order |
| `from_status` | text |  |  | The old status |
| `to_status` | text | yes |  | The new status |
| `changed_by_staff_id` | bigint |  |  | Empty means the guest or the system |
| `note` | text |  |  | Extra detail |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `changed_by_staff_id` → `staff_users`; `food_order_id` → `food_orders`
- **Indexes (for speed):** `(food_order_id, created_at)`
- **Automatic (trigger):** Rows can never be changed or deleted

---

## Notifications

### notification_outbox

Emails waiting to be sent. Written together with the event, so no email is silently lost.

| Column | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | bigint | yes | auto number | Unique number of this row |
| `channel` | text | yes | `'email'` | Only email for now |
| `template` | text | yes |  | Such as booking_confirmed |
| `recipient` | text | yes |  | Email address |
| `payload` | jsonb | yes | `'{}'` | Values filled into the email |
| `booking_id` | bigint |  |  | Related booking |
| `dedupe_key` | text | yes |  | The same event is never queued twice |
| `status` | text | yes | `'pending'` | Current stage |
| `attempts` | smallint | yes | `0` | Tries so far |
| `max_attempts` | smallint | yes | `8` | Give up after this many |
| `next_attempt_at` | timestamptz | yes | current time | When to try next |
| `locked_at` | timestamptz |  |  | A worker is sending it now |
| `last_error` | text |  |  | Why sending failed |
| `provider_message_id` | text |  |  | The email service's id |
| `sent_at` | timestamptz |  |  | When it was sent |
| `created_at` | timestamptz | yes | current time | When the row was added |

- **Primary key:** `id`
- **Foreign keys:** `booking_id` → `bookings`
- **Constraints:**
  - Unique: `dedupe_key`
  - `CHECK ((channel = 'email'))`
  - `status` must be one of: pending, sending, sent, failed, cancelled
- **Indexes (for speed):** `(booking_id)`, `(next_attempt_at) WHERE (status = ANY (ARRAY['pending', 'sending']))`


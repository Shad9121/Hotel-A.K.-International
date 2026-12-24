# Entity relationship (ER) diagram

Yeh diagrams tested database se automatic bane hain. VS Code mein diagram dikhane ke liye "Markdown Preview Mermaid Support" extension chahiye, ya [diagrams.html](diagrams.html) ko Chrome mein kholiye.

**Line ke nishaan:** `||--o{` = ek parent, bahut saare child (link zaroori) · `|o--o{` = link optional · `||--o|` = ek ke saath zyada se zyada ek. Line par likha naam woh column hai jo jodta hai.

Group wale diagrams mein sirf main columns dikhaye hain (poore columns [02-database-schema.md](02-database-schema.md) mein), aur "kis staff ne kiya" wali lines sirf Staff group aur complete diagram mein hain.

## Big picture: how the nine groups connect

```mermaid
flowchart LR
    Staff["Staff and access"]
    Images["Images"]
    Rooms["Rooms and prices"]
    Content["Website content"]
    Booking["Guests and bookings"]
    Stay["Stays and room assignment"]
    Money["Money"]
    Service["Room service and restaurant"]
    Mail["Notifications"]
    Rooms -->|a booking asks for a room type| Booking
    Booking -->|check-in creates a stay| Stay
    Rooms -->|a stay uses a real room| Stay
    Booking -->|a booking is paid and billed| Money
    Stay -->|a stay can order food| Service
    Service -->|delivered food goes on the bill| Money
    Booking -->|events send emails| Mail
    Images -->|pictures for| Rooms
    Images -->|pictures for| Content
    Images -->|pictures for| Service
    Content -->|offers can be used in| Booking
    Staff -.->|who did each action| Booking
    Staff -.->|who did each action| Money
```

## Staff and access

```mermaid
erDiagram
    staff_users |o--o{ audit_logs : "actor_staff_id"
    permissions ||--o{ role_permissions : "permission_id"
    roles ||--o{ role_permissions : "role_id"
    staff_users ||--o{ staff_password_resets : "staff_user_id"
    staff_users |o--o{ staff_user_roles : "assigned_by"
    roles ||--o{ staff_user_roles : "role_id"
    staff_users ||--o{ staff_user_roles : "staff_user_id"
    staff_users |o--o{ staff_users : "created_by"
    staff_users {
        bigint id PK
        bigint created_by FK
    }
    roles {
        bigint id PK
        text code UK
        text name
    }
    permissions {
        bigint id PK
        text code UK
    }
    role_permissions {
        bigint role_id PK, FK
        bigint permission_id PK, FK
    }
    staff_user_roles {
        bigint staff_user_id PK, FK
        bigint role_id PK, FK
        bigint assigned_by FK
    }
    web_sessions {
        varchar sid PK
    }
    staff_password_resets {
        bigint id PK
        bigint staff_user_id FK
        bytea token_hash UK
    }
    audit_logs {
        bigint id PK
        bigint actor_staff_id FK
    }
```

## Images

```mermaid
erDiagram
    media_assets {
        bigint id PK
        bigint uploaded_by FK
    }
```

## Rooms and prices

```mermaid
erDiagram
    cancellation_policies ||--o{ cancellation_policy_rules : "policy_id"
    room_types ||--o{ rate_rules : "room_type_id"
    amenities ||--o{ room_type_amenities : "amenity_id"
    room_types ||--o{ room_type_amenities : "room_type_id"
    media_assets ||--o{ room_type_images : "media_id"
    room_types ||--o{ room_type_images : "room_type_id"
    room_types ||--o{ rooms : "room_type_id"
    room_types {
        bigint id PK
        text slug UK
        text name UK
    }
    amenities {
        bigint id PK
        text name
    }
    room_type_amenities {
        bigint room_type_id PK, FK
        bigint amenity_id PK, FK
    }
    rooms {
        bigint id PK
        bigint room_type_id FK
        text room_number UK
    }
    room_type_images {
        bigint room_type_id PK, FK
        bigint media_id PK, FK
    }
    rate_rules {
        bigint id PK
        bigint room_type_id FK
        text name
        bigint rate_paise
        bigint created_by FK
    }
    tax_rules {
        bigint id PK
        text name
    }
    cancellation_policies {
        bigint id PK
        text name UK
    }
    cancellation_policy_rules {
        bigint policy_id PK, FK
        integer hours_before_checkin PK
    }
```

## Website content

```mermaid
erDiagram
    blog_categories |o--o{ blog_posts : "blog_category_id"
    media_assets |o--o{ blog_posts : "cover_media_id"
    media_assets |o--o{ content_blocks : "media_id"
    facility_groups ||--o{ facilities : "facility_group_id"
    media_assets |o--o{ facilities : "media_id"
    faq_groups ||--o{ faqs : "faq_group_id"
    gallery_categories ||--o{ gallery_items : "category_id"
    media_assets ||--o{ gallery_items : "media_id"
    media_assets |o--o{ offers : "media_id"
    room_types |o--o{ offers : "room_type_id"
    media_assets |o--o{ popups : "media_id"
    facility_groups {
        bigint id PK
        text slug UK
        text name
    }
    facilities {
        bigint id PK
        bigint facility_group_id FK
        text slug UK
        text name
        bigint media_id FK
    }
    gallery_categories {
        bigint id PK
        text name UK
    }
    gallery_items {
        bigint id PK
        bigint category_id FK
        bigint media_id FK
    }
    blog_categories {
        bigint id PK
        text slug UK
        text name
    }
    blog_posts {
        bigint id PK
        bigint blog_category_id FK
        text slug UK
        bigint cover_media_id FK
        bigint author_staff_id FK
        text status
    }
    offers {
        bigint id PK
        text slug UK
        bigint media_id FK
        bigint room_type_id FK
    }
    popups {
        bigint id PK
        bigint media_id FK
        bigint created_by FK
    }
    content_blocks {
        text key PK
        bigint media_id FK
        bigint updated_by FK
    }
    faq_groups {
        bigint id PK
        text slug UK
        text name
    }
    faqs {
        bigint id PK
        bigint faq_group_id FK
    }
    hotel_settings {
        text key PK
        bigint updated_by FK
    }
```

## Guests and bookings

```mermaid
erDiagram
    booking_rooms ||--o{ booking_room_nights : "booking_room_id"
    bookings ||--o{ booking_rooms : "booking_id"
    room_types ||--o{ booking_rooms : "room_type_id"
    bookings ||--o{ booking_status_history : "booking_id"
    guests ||--o{ bookings : "guest_id"
    offers |o--o{ bookings : "offer_id"
    bookings ||--o{ cancellation_requests : "booking_id"
    bookings |o--o{ enquiries : "booking_id"
    guests {
        bigint id PK
    }
    bookings {
        bigint id PK
        text reference UK
        bigint guest_id FK
        text status
        bigint offer_id FK
        text idempotency_key UK
        bigint created_by_staff_id FK
    }
    booking_rooms {
        bigint id PK
        bigint booking_id FK
        bigint room_type_id FK
        date check_in
        date check_out
    }
    booking_room_nights {
        bigint booking_room_id PK, FK
        date stay_date PK
        bigint rate_paise
    }
    booking_status_history {
        bigint id PK
        bigint booking_id FK
        bigint staff_id FK
    }
    cancellation_requests {
        bigint id PK
        bigint booking_id FK
        text status
        bigint decided_by FK
    }
    enquiries {
        bigint id PK
        text status
        bigint handled_by FK
        bigint booking_id FK
    }
```

## Stays and room assignment

```mermaid
erDiagram
    booking_rooms |o--o{ room_allocations : "booking_room_id"
    rooms ||--o{ room_allocations : "room_id"
    guests ||--o{ stay_guests : "guest_id"
    stays ||--o{ stay_guests : "stay_id"
    booking_rooms ||--o| stays : "booking_room_id"
    rooms ||--o{ stays : "room_id"
    stays {
        bigint id PK
        bigint booking_room_id FK, UK
        bigint room_id FK
        text status
        bigint checked_in_by FK
        bigint checked_out_by FK
    }
    stay_guests {
        bigint stay_id PK, FK
        bigint guest_id PK, FK
    }
    room_allocations {
        bigint id PK
        bigint room_id FK
        text kind
        bigint booking_room_id FK
        date start_date
        date end_date
        bigint created_by FK
    }
```

## Money

```mermaid
erDiagram
    bookings ||--o{ folio_charges : "booking_id"
    food_orders |o--o| folio_charges : "food_order_id"
    stays |o--o{ folio_charges : "stay_id"
    bookings ||--o{ invoices : "booking_id"
    payments ||--o{ payment_status_history : "payment_id"
    payment_webhook_events |o--o{ payment_status_history : "webhook_event_id"
    bookings ||--o{ payments : "booking_id"
    payments ||--o{ refunds : "payment_id"
    payments {
        bigint id PK
        bigint booking_id FK
        bigint amount_paise
        text status
        text idempotency_key UK
        bigint received_by FK
    }
    payment_webhook_events {
        bigint id PK
    }
    payment_status_history {
        bigint id PK
        bigint payment_id FK
        bigint webhook_event_id FK
    }
    refunds {
        bigint id PK
        bigint payment_id FK
        bigint amount_paise
        text status
        text idempotency_key UK
        bigint requested_by FK
        bigint approved_by FK
    }
    folio_charges {
        bigint id PK
        bigint booking_id FK
        bigint stay_id FK
        bigint food_order_id FK, UK
        integer quantity
        bigint voided_by FK
        bigint created_by FK
    }
    invoices {
        bigint id PK
        bigint booking_id FK
        text invoice_number UK
        text status
        bigint total_paise
        bigint issued_by FK
    }
    document_sequences {
        text name PK
        text period PK
    }
```

## Room service and restaurant

```mermaid
erDiagram
    food_orders ||--o{ food_order_items : "food_order_id"
    menu_items ||--o{ food_order_items : "menu_item_id"
    menu_item_variants |o--o{ food_order_items : "variant_id"
    food_orders ||--o{ food_order_status_history : "food_order_id"
    guest_sessions |o--o{ food_orders : "guest_session_id"
    rooms ||--o{ food_orders : "room_id"
    stays ||--o{ food_orders : "stay_id"
    stays ||--o{ guest_sessions : "stay_id"
    media_assets |o--o{ menu_categories : "media_id"
    menu_items ||--o{ menu_item_variants : "menu_item_id"
    menu_categories ||--o| menu_items : "category_id"
    media_assets |o--o{ menu_items : "media_id"
    rooms ||--o{ room_qr_codes : "room_id"
    stays ||--o{ stay_access_codes : "stay_id"
    room_qr_codes {
        bigint id PK
        bigint room_id FK
        text public_code UK
        bigint created_by FK
        bigint revoked_by FK
    }
    stay_access_codes {
        bigint id PK
        bigint stay_id FK
        bigint created_by FK
    }
    guest_sessions {
        bigint id PK
        bigint stay_id FK
        bytea token_hash UK
    }
    menu_categories {
        bigint id PK
        text name UK
        bigint media_id FK
    }
    menu_items {
        bigint id PK
        bigint category_id FK, UK
        text name
        bigint price_paise
        bigint media_id FK
    }
    menu_item_variants {
        bigint id PK
        bigint menu_item_id FK
        text name
        bigint price_paise
    }
    food_orders {
        bigint id PK
        text order_number UK
        bigint stay_id FK
        bigint room_id FK
        bigint guest_session_id FK
        bigint placed_by_staff_id FK
        text status
        bigint total_paise
        bigint handled_by_staff_id FK
    }
    food_order_items {
        bigint id PK
        bigint food_order_id FK
        bigint menu_item_id FK
        bigint variant_id FK
        smallint quantity
    }
    food_order_status_history {
        bigint id PK
        bigint food_order_id FK
        bigint changed_by_staff_id FK
    }
```

## Notifications

```mermaid
erDiagram
    bookings |o--o{ notification_outbox : "booking_id"
    notification_outbox {
        bigint id PK
        bigint booking_id FK
        text dedupe_key UK
        text status
    }
```

## Complete diagram: all 57 tables and all 88 links

```mermaid
erDiagram
    staff_users |o--o{ audit_logs : "actor_staff_id"
    staff_users |o--o{ blog_posts : "author_staff_id"
    blog_categories |o--o{ blog_posts : "blog_category_id"
    media_assets |o--o{ blog_posts : "cover_media_id"
    booking_rooms ||--o{ booking_room_nights : "booking_room_id"
    bookings ||--o{ booking_rooms : "booking_id"
    room_types ||--o{ booking_rooms : "room_type_id"
    bookings ||--o{ booking_status_history : "booking_id"
    staff_users |o--o{ booking_status_history : "staff_id"
    staff_users |o--o{ bookings : "created_by_staff_id"
    guests ||--o{ bookings : "guest_id"
    offers |o--o{ bookings : "offer_id"
    cancellation_policies ||--o{ cancellation_policy_rules : "policy_id"
    bookings ||--o{ cancellation_requests : "booking_id"
    staff_users |o--o{ cancellation_requests : "decided_by"
    media_assets |o--o{ content_blocks : "media_id"
    staff_users |o--o{ content_blocks : "updated_by"
    bookings |o--o{ enquiries : "booking_id"
    staff_users |o--o{ enquiries : "handled_by"
    facility_groups ||--o{ facilities : "facility_group_id"
    media_assets |o--o{ facilities : "media_id"
    faq_groups ||--o{ faqs : "faq_group_id"
    bookings ||--o{ folio_charges : "booking_id"
    staff_users |o--o{ folio_charges : "created_by"
    food_orders |o--o| folio_charges : "food_order_id"
    stays |o--o{ folio_charges : "stay_id"
    staff_users |o--o{ folio_charges : "voided_by"
    food_orders ||--o{ food_order_items : "food_order_id"
    menu_items ||--o{ food_order_items : "menu_item_id"
    menu_item_variants |o--o{ food_order_items : "variant_id"
    staff_users |o--o{ food_order_status_history : "changed_by_staff_id"
    food_orders ||--o{ food_order_status_history : "food_order_id"
    guest_sessions |o--o{ food_orders : "guest_session_id"
    staff_users |o--o{ food_orders : "handled_by_staff_id"
    staff_users |o--o{ food_orders : "placed_by_staff_id"
    rooms ||--o{ food_orders : "room_id"
    stays ||--o{ food_orders : "stay_id"
    gallery_categories ||--o{ gallery_items : "category_id"
    media_assets ||--o{ gallery_items : "media_id"
    stays ||--o{ guest_sessions : "stay_id"
    staff_users |o--o{ hotel_settings : "updated_by"
    bookings ||--o{ invoices : "booking_id"
    staff_users ||--o{ invoices : "issued_by"
    staff_users |o--o{ media_assets : "uploaded_by"
    media_assets |o--o{ menu_categories : "media_id"
    menu_items ||--o{ menu_item_variants : "menu_item_id"
    menu_categories ||--o| menu_items : "category_id"
    media_assets |o--o{ menu_items : "media_id"
    bookings |o--o{ notification_outbox : "booking_id"
    media_assets |o--o{ offers : "media_id"
    room_types |o--o{ offers : "room_type_id"
    payments ||--o{ payment_status_history : "payment_id"
    payment_webhook_events |o--o{ payment_status_history : "webhook_event_id"
    bookings ||--o{ payments : "booking_id"
    staff_users |o--o{ payments : "received_by"
    staff_users |o--o{ popups : "created_by"
    media_assets |o--o{ popups : "media_id"
    staff_users |o--o{ rate_rules : "created_by"
    room_types ||--o{ rate_rules : "room_type_id"
    staff_users |o--o{ refunds : "approved_by"
    payments ||--o{ refunds : "payment_id"
    staff_users |o--o{ refunds : "requested_by"
    permissions ||--o{ role_permissions : "permission_id"
    roles ||--o{ role_permissions : "role_id"
    booking_rooms |o--o{ room_allocations : "booking_room_id"
    staff_users |o--o{ room_allocations : "created_by"
    rooms ||--o{ room_allocations : "room_id"
    staff_users ||--o{ room_qr_codes : "created_by"
    staff_users |o--o{ room_qr_codes : "revoked_by"
    rooms ||--o{ room_qr_codes : "room_id"
    amenities ||--o{ room_type_amenities : "amenity_id"
    room_types ||--o{ room_type_amenities : "room_type_id"
    media_assets ||--o{ room_type_images : "media_id"
    room_types ||--o{ room_type_images : "room_type_id"
    room_types ||--o{ rooms : "room_type_id"
    staff_users ||--o{ staff_password_resets : "staff_user_id"
    staff_users |o--o{ staff_user_roles : "assigned_by"
    roles ||--o{ staff_user_roles : "role_id"
    staff_users ||--o{ staff_user_roles : "staff_user_id"
    staff_users |o--o{ staff_users : "created_by"
    staff_users ||--o{ stay_access_codes : "created_by"
    stays ||--o{ stay_access_codes : "stay_id"
    guests ||--o{ stay_guests : "guest_id"
    stays ||--o{ stay_guests : "stay_id"
    booking_rooms ||--o| stays : "booking_room_id"
    staff_users ||--o{ stays : "checked_in_by"
    staff_users |o--o{ stays : "checked_out_by"
    rooms ||--o{ stays : "room_id"
    web_sessions
    tax_rules
    document_sequences
```


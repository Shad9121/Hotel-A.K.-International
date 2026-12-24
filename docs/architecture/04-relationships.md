# 4. Relationships: tables aapas mein kaise judte hain

**Relationship** ka matlab: ek table ki row doosri table ki kisi row ki taraf ishara karti hai. Ishara karne wale column ko **foreign key** kehte hain.

> Is file ke examples ke naam aur numbers **sirf samjhane ke liye banaye gaye hain**, hotel ka asli data nahi.

## Teen tarah ke rishte

| Rishta | Matlab | Hotel example |
|---|---|---|
| Ek se bahut (1-to-many) | Ek parent, kai children | Ek room type "Deluxe" ke kai rooms: 101, 102, 103 |
| Bahut se bahut (many-to-many) | Dono taraf kai | Ek room type mein kai facilities (AC, TV), aur "AC" kai room types mein. Beech mein `room_type_amenities` table |
| Ek se ek (1-to-1) | Zyada se zyada ek jodi | Ek booked room ka zyada se zyada ek stay (`booking_rooms` → `stays`) |

## Booking ki poori chain

```text
guest  "Priya"
  └─ booking  AK-7QK4M9            (kaun, kis status mein)
       ├─ booking_room  Deluxe, 10-12 Jan, 2 adults     (kaunsa type, kab)
       │    ├─ booking_room_nights  10 Jan ₹2000, 11 Jan ₹2000   (har raat ka price, save ho kar pakka)
       │    ├─ room_allocation      room 101, 10-12 Jan          (asli room)
       │    └─ stay                 check-in se checkout tak
       │          ├─ food_order  → food_order_items
       │          └─ guest_session (QR se login phone)
       ├─ payment  → refund
       ├─ folio_charges  (food, laundry jaise extra kharche)
       └─ invoice  (final bill)
```

## Kuch design faisle aur unki wajah

**1. Booking aur booked room alag kyun?** Ek booking mein 2-3 rooms ho sakte hain (family). `bookings` mein "kisne aur kis status mein", `booking_rooms` mein "kaunsa room type, kin tareekhon par".

**2. Room type aur physical room alag kyun?** Online guest "Deluxe" kharidta hai, "room 101" nahi. Room number check-in par (ya pehle) diya jaata hai. Isliye koi room kharab ho jaye to booking doosre Deluxe room mein shift ho sakti hai.

**3. Price copy kyun karte hain?** `booking_room_nights` aur `food_order_items` mein us waqt ka price likha jaata hai. Kal aap menu mein paneer ₹200 se ₹250 kar do, to purane order ka bill ₹200 hi rahega.

**4. `stays` alag kyun?** Booking "vaada" hai, stay "asliyat". QR access aur food orders stay se judte hain, isliye checkout hote hi band ho jaate hain aur agle guest ko pichhle ka kuch nahi dikhta.

**5. Roles aur permissions alag kyun?** Code kabhi nahi poochta "kya yeh manager hai?". Woh poochta hai "kya iske paas `payments.refund` ki permission hai?". Kal receptionist ko koi naya adhikar dena ho to sirf data badlega, code nahi.

**6. History tables kyun?** `booking_status_history`, `payment_status_history`, `food_order_status_history` aur `audit_logs` mein sirf nayi lines judti hain. Database inhe badalne ya mitane nahi deta, taaki "kisne kya kiya" hamesha pata chale.

## Delete ke niyam

- Zyaadatar links **delete rokte hain**: jis room ki booking hai, woh mitaya nahi ja sakta. Use `is_active = false` (band) kiya jaata hai.
- Jahan child ka parent ke bina koi matlab nahi (jaise booked room ki raatein, order ke items), wahan parent ke saath child bhi mit-ta hai. Poori list [02-database-schema.md](02-database-schema.md) mein "Foreign keys" line mein hai.
- Paise aur booking ke records aam kaam mein **delete nahi** hote, sirf status badalta hai.

## Poori list (saare links)

Padhne ka tarika: `rooms.room_type_id` ka matlab "`rooms` table ka `room_type_id` column". "optional" = yeh column khaali bhi ho sakta hai.

### Staff and access

| Column that links | Relationship | What it means |
|---|---|---|
| `audit_logs.actor_staff_id` | many `audit_logs` → one `staff_users` (optional) | the staff member, when staff acted |
| `role_permissions.permission_id` | many `role_permissions` → one `permissions` | the allowed action |
| `role_permissions.role_id` | many `role_permissions` → one `roles` | the role |
| `staff_password_resets.staff_user_id` | many `staff_password_resets` → one `staff_users` | whose password |
| `staff_user_roles.assigned_by` | many `staff_user_roles` → one `staff_users` (optional) | who gave it |
| `staff_user_roles.role_id` | many `staff_user_roles` → one `roles` | the role given |
| `staff_user_roles.staff_user_id` | many `staff_user_roles` → one `staff_users` | the staff member |
| `staff_users.created_by` | many `staff_users` → one `staff_users` (optional) | who created this account |

### Images

| Column that links | Relationship | What it means |
|---|---|---|
| `media_assets.uploaded_by` | many `media_assets` → one `staff_users` (optional) | who uploaded it |

### Rooms and prices

| Column that links | Relationship | What it means |
|---|---|---|
| `cancellation_policy_rules.policy_id` | many `cancellation_policy_rules` → one `cancellation_policies` | which policy |
| `rate_rules.created_by` | many `rate_rules` → one `staff_users` (optional) | who added it |
| `rate_rules.room_type_id` | many `rate_rules` → one `room_types` | whose price changes |
| `room_type_amenities.amenity_id` | many `room_type_amenities` → one `amenities` | the facility it has |
| `room_type_amenities.room_type_id` | many `room_type_amenities` → one `room_types` | the room type |
| `room_type_images.media_id` | many `room_type_images` → one `media_assets` | the picture |
| `room_type_images.room_type_id` | many `room_type_images` → one `room_types` | the room type |
| `rooms.room_type_id` | many `rooms` → one `room_types` | which kind of room this is |

### Website content

| Column that links | Relationship | What it means |
|---|---|---|
| `blog_posts.author_staff_id` | many `blog_posts` → one `staff_users` (optional) | who wrote it |
| `blog_posts.blog_category_id` | many `blog_posts` → one `blog_categories` (optional) | its group |
| `blog_posts.cover_media_id` | many `blog_posts` → one `media_assets` (optional) | main picture |
| `content_blocks.media_id` | many `content_blocks` → one `media_assets` (optional) | picture |
| `content_blocks.updated_by` | many `content_blocks` → one `staff_users` (optional) | who last edited it |
| `facilities.facility_group_id` | many `facilities` → one `facility_groups` | which tab |
| `facilities.media_id` | many `facilities` → one `media_assets` (optional) | photo, if any |
| `faqs.faq_group_id` | many `faqs` → one `faq_groups` | which topic |
| `gallery_items.category_id` | many `gallery_items` → one `gallery_categories` | which filter button |
| `gallery_items.media_id` | many `gallery_items` → one `media_assets` | the picture |
| `hotel_settings.updated_by` | many `hotel_settings` → one `staff_users` (optional) | who last changed it |
| `offers.media_id` | many `offers` → one `media_assets` (optional) | offer picture |
| `offers.room_type_id` | many `offers` → one `room_types` (optional) | empty means all room types |
| `popups.created_by` | many `popups` → one `staff_users` (optional) | who made it |
| `popups.media_id` | many `popups` → one `media_assets` (optional) | picture |

### Guests and bookings

| Column that links | Relationship | What it means |
|---|---|---|
| `booking_room_nights.booking_room_id` | many `booking_room_nights` → one `booking_rooms` | which room of which booking |
| `booking_rooms.booking_id` | many `booking_rooms` → one `bookings` | which booking |
| `booking_rooms.room_type_id` | many `booking_rooms` → one `room_types` | the type that was sold |
| `booking_status_history.booking_id` | many `booking_status_history` → one `bookings` | which booking |
| `booking_status_history.staff_id` | many `booking_status_history` → one `staff_users` (optional) | staff member, if staff did it |
| `bookings.created_by_staff_id` | many `bookings` → one `staff_users` (optional) | empty for website bookings |
| `bookings.guest_id` | many `bookings` → one `guests` | the person who booked |
| `bookings.offer_id` | many `bookings` → one `offers` (optional) | offer used, if any |
| `cancellation_requests.booking_id` | many `cancellation_requests` → one `bookings` | which booking |
| `cancellation_requests.decided_by` | many `cancellation_requests` → one `staff_users` (optional) | empty when approved automatically |
| `enquiries.booking_id` | many `enquiries` → one `bookings` (optional) | booking it turned into |
| `enquiries.handled_by` | many `enquiries` → one `staff_users` (optional) | who followed up |

### Stays and room assignment

| Column that links | Relationship | What it means |
|---|---|---|
| `room_allocations.booking_room_id` | many `room_allocations` → one `booking_rooms` (optional) | set for guests only |
| `room_allocations.created_by` | many `room_allocations` → one `staff_users` (optional) | who assigned or blocked the room |
| `room_allocations.room_id` | many `room_allocations` → one `rooms` | the physical room |
| `stay_guests.guest_id` | many `stay_guests` → one `guests` | which person |
| `stay_guests.stay_id` | many `stay_guests` → one `stays` | which stay |
| `stays.booking_room_id` | at most one `stays` → one `booking_rooms` | the booked room being used |
| `stays.checked_in_by` | many `stays` → one `staff_users` | staff member who checked the guest in |
| `stays.checked_out_by` | many `stays` → one `staff_users` (optional) | staff member who did the checkout |
| `stays.room_id` | many `stays` → one `rooms` | the room the guests are in now |

### Money

| Column that links | Relationship | What it means |
|---|---|---|
| `folio_charges.booking_id` | many `folio_charges` → one `bookings` | whose bill |
| `folio_charges.created_by` | many `folio_charges` → one `staff_users` (optional) | who added the charge |
| `folio_charges.food_order_id` | at most one `folio_charges` → one `food_orders` (optional) | the food order, so it is never billed twice |
| `folio_charges.stay_id` | many `folio_charges` → one `stays` (optional) | which room visit |
| `folio_charges.voided_by` | many `folio_charges` → one `staff_users` (optional) | who cancelled the charge |
| `invoices.booking_id` | many `invoices` → one `bookings` | whose bill |
| `invoices.issued_by` | many `invoices` → one `staff_users` | who made the bill |
| `payment_status_history.payment_id` | many `payment_status_history` → one `payments` | which payment |
| `payment_status_history.webhook_event_id` | many `payment_status_history` → one `payment_webhook_events` (optional) | message that caused it, if any |
| `payments.booking_id` | many `payments` → one `bookings` | what is being paid for |
| `payments.received_by` | many `payments` → one `staff_users` (optional) | staff member, for desk payments |
| `refunds.approved_by` | many `refunds` → one `staff_users` (optional) | manager who approved it |
| `refunds.payment_id` | many `refunds` → one `payments` | the payment being returned |
| `refunds.requested_by` | many `refunds` → one `staff_users` (optional) | empty for automatic refunds |

### Room service and restaurant

| Column that links | Relationship | What it means |
|---|---|---|
| `food_order_items.food_order_id` | many `food_order_items` → one `food_orders` | which order |
| `food_order_items.menu_item_id` | many `food_order_items` → one `menu_items` | which dish |
| `food_order_items.variant_id` | many `food_order_items` → one `menu_item_variants` (optional) | which size |
| `food_order_status_history.changed_by_staff_id` | many `food_order_status_history` → one `staff_users` (optional) | empty means the guest or the system |
| `food_order_status_history.food_order_id` | many `food_order_status_history` → one `food_orders` | which order |
| `food_orders.guest_session_id` | many `food_orders` → one `guest_sessions` (optional) | guest phone that ordered |
| `food_orders.handled_by_staff_id` | many `food_orders` → one `staff_users` (optional) | staff looking after it |
| `food_orders.placed_by_staff_id` | many `food_orders` → one `staff_users` (optional) | staff member who took the order instead |
| `food_orders.room_id` | many `food_orders` → one `rooms` | where to deliver, copied at order time |
| `food_orders.stay_id` | many `food_orders` → one `stays` | who ordered |
| `guest_sessions.stay_id` | many `guest_sessions` → one `stays` | which stay it belongs to |
| `menu_categories.media_id` | many `menu_categories` → one `media_assets` (optional) | picture |
| `menu_item_variants.menu_item_id` | many `menu_item_variants` → one `menu_items` | the dish |
| `menu_items.category_id` | at most one `menu_items` → one `menu_categories` | menu section |
| `menu_items.media_id` | many `menu_items` → one `media_assets` (optional) | picture |
| `room_qr_codes.created_by` | many `room_qr_codes` → one `staff_users` | who made the sticker |
| `room_qr_codes.revoked_by` | many `room_qr_codes` → one `staff_users` (optional) | who switched it off |
| `room_qr_codes.room_id` | many `room_qr_codes` → one `rooms` | the room the sticker is in |
| `stay_access_codes.created_by` | many `stay_access_codes` → one `staff_users` | who gave the PIN |
| `stay_access_codes.stay_id` | many `stay_access_codes` → one `stays` | whose PIN |

### Notifications

| Column that links | Relationship | What it means |
|---|---|---|
| `notification_outbox.booking_id` | many `notification_outbox` → one `bookings` (optional) | related booking |

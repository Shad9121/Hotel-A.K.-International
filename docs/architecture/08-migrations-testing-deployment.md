# 8. Migrations, testing aur deployment

## A. Database migration strategy

**Migration** = database ke structure ka ek badlav, ek numbered file mein likha hua. Jaise ghar ke renovation ki dated parchiyan: kaunsi ho chuki, database ko yaad rehta hai.

[schema.sql](schema.sql) **sirf design hai, migration nahi.** Use poora ek saath nahi chalayenge. Har feature apni tables apni migration se jodega.

**Kaise:**

1. Tables JavaScript mein likhi jaayengi (`src/db/schema/`).
2. `drizzle-kit generate` unse SQL file banata hai `db/migrations/` mein. Main use padh kar jaanchunga.
3. Jo cheezein Drizzle nahi banata (overlap rokne wale rules, functions, triggers, views), unke liye `drizzle-kit generate --custom` se khaali file aur usme haath se SQL.
4. **Chalata sirf humara `npm run migrate` hai** (pehle se bana hua): naye files, naam ke order mein, har ek transaction mein.

Ek chhoti baat: abhi [db/migrations/README.md](../../db/migrations/README.md) teen ankon wale naam (`001_`) kehti hai, Drizzle char ank (`0000_`) deta hai. Pehli migration ke waqt README update hogi.

**Niyam:**

- Chal chuki file kabhi edit nahi; nayi file.
- Aage hi badhte hain; galti sudharne ke liye nayi migration.
- Column hatana/badalna teen kadam mein: naya jodo → data le jao aur code badlo → purana hatao.
- Data mitane wala koi bhi kadam: pehle backup, aur **aapki saaf ijazat**.

### Suggested build order (aap badal sakte hain)

| # | Feature | Nayi tables |
|---|---|---|
| 0 | Database setup (ho chuka, approval baaki) | `schema_migrations` |
| 1 | Admin login aur roles | `staff_users`, `roles`, `permissions`, `role_permissions`, `staff_user_roles`, `web_sessions`, `staff_password_resets`, `audit_logs` (8) |
| 2 | Enquiries save aur admin list | `enquiries` (1) |
| 3 | Rooms aur prices | `media_assets`, `room_types`, `amenities`, `room_type_amenities`, `rooms`, `room_type_images`, `rate_rules`, `tax_rules`, `cancellation_policies`, `cancellation_policy_rules`, `hotel_settings` (11) |
| 4 | Availability aur booking | `guests`, `bookings`, `booking_rooms`, `booking_room_nights`, `booking_status_history`, `cancellation_requests`, `room_allocations`, `stays` (8) |
| 5 | Emails | `notification_outbox` (1) |
| 6 | Front desk: check-in, checkout | `stay_guests` (1) |
| 7 | Bill, desk payments, invoice | `payments`, `payment_webhook_events`, `payment_status_history`, `refunds`, `folio_charges`, `invoices`, `document_sequences` (7) |
| 8 | Room QR aur food ordering | `room_qr_codes`, `stay_access_codes`, `guest_sessions`, `menu_categories`, `menu_items`, `menu_item_variants`, `food_orders`, `food_order_items`, `food_order_status_history` (9) |
| 9 | Online payments (gateway chunne ke baad) | koi nayi table nahi |
| 10 | Website CMS, blog, offers, popups | `facility_groups`, `facilities`, `gallery_categories`, `gallery_items`, `blog_categories`, `blog_posts`, `offers`, `popups`, `content_blocks`, `faq_groups`, `faqs` (11) |

Total 57. Dashboard har feature ke saath badhta jaata hai.

Jahan ek link baad wale feature ki table par hai (jaise `enquiries.booking_id`, `bookings.offer_id`, `folio_charges.food_order_id`), woh column us feature ke saath judega. Booking online chalu tabhi hogi jab rooms ke price, emails aur desk ka tarika tayyar ho.

## B. Testing strategy

**Test** = chhota program jo check karta hai ki code wahi kar raha hai jo hona chahiye.

| Level | Kya jaanchta hai | Example |
|---|---|---|
| Unit | Akela hisaab | Price aur refund calculation |
| API | Request se database tak | Booking banao, sahi jawab aaye |
| Database rules | Constraints aur triggers | Room do baar na bik sake |
| Concurrency | Ek saath requests | Aakhri room 10 log, parallel check-in, do refund, do baar webhook |
| Security | Permission aur access | Receptionist refund na kar sake; checkout ke baad purana phone band |
| Browser | Screen par haath se | Mobile par QR order |
| Restore | Backup sach mein wapas aata hai | Har kuch mahine |

- Tools: Node ka built-in `node:test` (pehle se) aur `supertest`.
- Tests alag **test database** par, asli data par kabhi nahi. Payment company ki jagah nakli adapter sirf tests mein.
- Har feature: tests pass hone par hi "ho gaya", aur results bataye jaayenge.

**Is design par abhi tak:** `schema.sql` ko ek alag temporary database (PostgreSQL 19) mein load karke 18 behaviour tests ([schema.test.js](schema.test.js)) chalaye (sab pass), dashboard ki queries chalayi, aur saare diagrams browser mein draw karke dekhe. Aapka `ak_international` database chhua nahi gaya. **API aur app code abhi bana hi nahi, isliye woh tested nahi hai.**

## C. Deployment architecture

**Deployment** = website ko internet par lagana.

```mermaid
flowchart LR
    U["Visitors, guests, staff"] -->|HTTPS| H["Node.js app<br/>on a managed host"]
    H --> D[("Managed PostgreSQL<br/>with automatic backups")]
    H --> F["Image storage<br/>S3 compatible"]
    H --> M["Email service<br/>SMTP"]
    H <--> P["Payment gateway"]
```

| Hissa | Salah | Kyun |
|---|---|---|
| App | Managed Node host jo hamesha chalta ho (sirf "serverless" nahi) | Background jobs aur live updates ko chalta server chahiye |
| Database | Managed PostgreSQL, India ya Singapore region | Backups aur maintenance provider karta hai; paas hone se tez |
| Images | S3 jaisi storage | Server badalne par photos na khoyein |
| Domain | Apna domain + HTTPS | Bharosa aur security |

Apna VPS (khud server sambhalna) sasta lag sakta hai, par beginner ke liye nahi: updates, backups aur security sab khud karne padte hain.

- **Version:** design PostgreSQL 16 ya naye ke liye hai, test sirf 19 par hua. Bahut se hosting providers abhi 19 nahi dete; provider chunte waqt us version par tests chalayenge.
- **Do environment:** development (aapka laptop) aur production (live). Dono ke database aur secrets alag.
- **Release ke kadam:** tests → backup → `npm run migrate` → app start → `/health` check → ek chhota manual check. Production par release aapki ijazat ke bina nahi.
- **Backup:** roz automatic, "point-in-time recovery" (kisi bhi pal par wapas) ho to behtar; restore karke test zaroor.
- **Nazar:** app chal rahi hai, failed emails, na process hue payment messages, disk/database ka size, `npm audit`.

Hosting company aur kharcha abhi tay nahi; chunte waqt aaj ke daam dekh kar 2-3 options dunga.

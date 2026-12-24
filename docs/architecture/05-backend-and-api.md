# 5. Backend structure aur API

**Backend** = server par chalne wala code. **API** = us code ke darwaze, jinse frontend data maangta ya bhejta hai. Har darwaze ko **endpoint** kehte hain (jaise `GET /api/v1/availability`).

- `GET` = data dikhao · `POST` = naya banao ya koi kaam karo · `PATCH` = badlo · `PUT` = poora badal do · `DELETE` = hatao

## Folder structure

Jo files abhi hain woh wahi rahengi. Naye folders tabhi banenge jab us feature ki baari aayegi.

```text
Client-AK/
├── index.js              server start karta hai (pehle se)
├── data/                 hotel.js (pehle se; content baad mein database mein jayega)
├── db/
│   ├── pool.js           database connection (pehle se)
│   ├── migrate.js        migrations chalata hai (pehle se)
│   └── migrations/       numbered SQL files
├── src/
│   ├── app.js            Express app: middleware aur routes jodta hai
│   ├── config/           environment variables padhna aur jaanchna
│   ├── db/
│   │   ├── client.js     Drizzle, usi pool ke upar
│   │   └── schema/       tables ka JavaScript roop
│   ├── modules/
│   │   ├── auth/         login, logout, password
│   │   ├── staff/        staff accounts, roles
│   │   ├── enquiries/
│   │   ├── rooms/        room types, rooms, prices, taxes
│   │   ├── availability/ khaali rooms aur price calculation
│   │   ├── bookings/     booking, cancellation
│   │   ├── stays/        check-in, checkout, room badalna
│   │   ├── billing/      payments, refunds, charges, invoice
│   │   │   └── providers/  payment gateway adapters
│   │   ├── restaurant/   menu, food orders
│   │   ├── portal/       room QR wala guest portal
│   │   ├── content/      gallery, blog, offers, popups, FAQs, facilities
│   │   ├── media/        photo upload
│   │   ├── notifications/  email
│   │   ├── dashboard/
│   │   └── audit/
│   ├── middleware/       login check, permission check, validation, errors, rate limit
│   ├── shared/           errors, money, dates, transaction helper, logger
│   └── jobs/             background kaam
├── views/                purane pages + admin/ + portal/
├── public/               CSS, JS, images (pehle se)
├── uploads/              development ki photos (git mein nahi jayegi)
└── test/
```

Har module mein zaroorat ke hisaab se: `routes`, `controller`, `service`, `repository`, `validation` files.

## Layers: kaam kaise bata hua hai

```text
Request → Route → Middleware → Controller → Service → Repository → PostgreSQL
```

| Layer | Kaam | "Booking confirm" ka example |
|---|---|---|
| Route | URL ko sahi code se jodta hai | `POST /api/v1/admin/bookings/:id/confirm` |
| Middleware | Sabke liye common jaanch | Login hai? `bookings.manage` permission hai? |
| Controller | Request padhta hai, response bhejta hai | id nikala, service ko bulaya, jawab bheja |
| Service | Hotel ke niyam aur transaction | status check, confirm, history likho, email queue karo |
| Repository | Sirf database se baat | Drizzle queries |

**Kyun:** niyam ek hi jagah (service) rehte hain. Website, admin panel aur background job teeno wahi function use karte hain, to niyam teen jagah alag-alag nahi ho sakte. EJS pages bhi inhi services ko bulate hain.

## Common cheezein

**Database connection:** ek hi pool (`db/pool.js`, lagbhag 10 connections), query par time limit, aur transaction ke liye ek helper. Transaction ke andar kabhi network call (email, payment company) nahi. Deadlock jaise temporary error par 2 baar dobara koshish.

**Validation:** har request par zod se jaanch. Database ke constraints doosri deewar hain, taaki code mein chook ho to bhi galat data na ghuse.

**Response ka format:**

```json
{ "data": { "reference": "AK-7QK4M9", "status": "requested" }, "meta": {} }
```

```json
{ "error": { "code": "NO_ROOM_LEFT", "message": "Is room type ka koi room un tareekhon par khaali nahi hai.", "details": [] } }
```

**Status codes:** 200 theek · 201 naya bana · 204 theek, kuch lautana nahi · 400 request toot-phooti · 401 login chahiye · 403 permission nahi · 404 nahi mila · 409 takraav · 422 data galat · 429 bahut zyada requests · 500 server ki galti.

**Database ke mana karne par jawab:**

| Database code | Matlab | API |
|---|---|---|
| `AK001` | Us type ka room nahi bacha | 409 `NO_ROOM_LEFT` |
| `23P01` | Wahi physical room pehle se liya hua (ya tax rule overlap) | 409 `ALREADY_TAKEN` |
| `23505` | Duplicate (jaise dobara click) | 409, ya pehla wala result lautao |
| `23514` | Koi CHECK niyam toota | 422 |
| `23503` | Galat id, ya record abhi use mein hai | 409 |
| `AK003` | Refund payment se zyada | 409 `REFUND_TOO_LARGE` |
| `AK005` | Food order galat status mein ja raha tha | 409 `ORDER_STATUS_INVALID` |
| `AK006` | Guest room mein hai, booking khatam nahi kar sakte | 409 `GUEST_STILL_IN_ROOM` |
| `AK002`, `AK004` | Program ki galti (history badalne ki koshish, galat isolation) | 500 aur log |

**Lists:** `?page=1&limit=20` (zyada se zyada 100). **Paise:** hamesha integer paise (`amountPaise`). **Tareekh:** `2027-01-10`. **Double click se bachav:** booking, payment, refund aur food order ke saath `Idempotency-Key` header. Idempotency = ek hi request do baar aaye to kaam ek hi baar ho.

**Errors aur logs:** ek central error handler; user ko saaf message, andar ki details sirf log mein. Har request ki ek id. Password, cookie, token, PIN aur ID numbers log mein kabhi nahi.

## Background jobs

Yeh kaam kisi ke click ke bina chalte hain. Ek hi job do jagah saath na chale, iske liye database lock. Zaroorat ho to inhe alag `worker.js` program mein chalaya ja sakta hai.

| Job | Kab | Kaam |
|---|---|---|
| Send emails | har 30 second | `notification_outbox` se email bhejna, fail ho to baad mein dobara |
| Expire holds | har minute | Jin bookings ka hold time khatam, unhe `expired` |
| Check payments | har 10 minute | Atki `pending` payments ka status payment company se poochna |
| Retry webhooks | har 5 minute | Jo payment messages process nahi hue |
| Not arrived | roz subah | Kal ke na aaye guests staff ko dikhana |
| Arrival reminder | roz | Aane wale guests ko email (band/chalu setting) |
| Cleanup | roz | Purane login sessions aur reset links hatana |

## API endpoints

**Kaun** column: `Public` = koi bhi · `Link` = booking ka private link · `Guest` = room QR + PIN se login guest · baaki naam **staff permission** hain (login zaroori).

### Pages (server se bane, browser mein khulte hain)

| Method + path | Kaun | Kya |
|---|---|---|
| `GET /` `/facilities` `/gallery` `/contact` | Public | Pehle se hain |
| `GET /about` `/rooms` `/rooms/:slug` `/menu` `/offers` `/blog` `/blog/:slug` | Public | Naye pages (`/rooms` ke liye [README](README.md#aapko-yeh-tay-karna-hai) dekhiye) |
| `GET /book` | Public | Booking page |
| `GET /booking/:reference?token=` | Link | Apni booking dekhna |
| `GET /r/:code` | Public → Guest | Room QR: pehle PIN, phir menu |
| `GET /admin/...` | Staff | Admin screens (har screen apni permission ke saath) |

### Existing endpoints (behaviour wahi rahega)

| Method + path | Kaun | Kya |
|---|---|---|
| `GET /health` | Public | Server aur database theek hain? |
| `POST /contact` | Public | WhatsApp khulta hai (jaise abhi), aur enquiry database mein bhi save hogi. Database band ho to bhi WhatsApp khulega |

### Public API (`/api/v1`)

| Method + path | Kaun | Kya |
|---|---|---|
| `GET /room-types`, `GET /room-types/:slug` | Public | Room types, photos, facilities |
| `GET /availability?checkIn=&checkOut=&adults=&children=` | Public | Kaunse types khaali hain aur price |
| `POST /quotes` | Public | Price ka poora hisaab (kuch save nahi hota) |
| `POST /bookings` | Public | Booking ya booking request banana |
| `GET /bookings/:reference` | Link | Booking ka status aur details |
| `POST /bookings/access-link` | Public | "Mera link dobara bhejo" (jawab hamesha ek jaisa) |
| `POST /bookings/:reference/cancellation-requests` | Link | Cancel karne ki request |
| `POST /bookings/:reference/payments` | Link | Online payment shuru karna |
| `GET /bookings/:reference/payments/:id` | Link | Payment ka status |
| `GET /popups/active?page=home` | Public | Abhi dikhane wala popup |

Baaki website content (gallery, blog, menu, facilities) pages server par hi banate hain, isliye alag public API ki zaroorat nahi.

### Payment company se messages

| Method + path | Kaun | Kya |
|---|---|---|
| `POST /webhooks/payments/:provider` | Payment company (signature se pehchaan) | Payment safal/fail/refund ki khabar |

**Webhook** = payment company khud humare server ko batati hai ki paisa aaya. Browser ke "success" par bharosa nahi.

### Guest portal (`/api/v1/portal/:code`)

`:code` room sticker wala code hai.

| Method + path | Kaun | Kya |
|---|---|---|
| `POST /session` | Public + PIN | PIN se login |
| `DELETE /session` | Guest | Logout |
| `GET /menu` | Guest | Menu aur availability |
| `GET /orders`, `GET /orders/:id` | Guest | Is stay ke orders aur status |
| `POST /orders` | Guest | Naya order (cart browser mein rehta hai) |
| `POST /orders/:id/cancel` | Guest | Sirf jab tak `received` hai |
| `GET /events` | Guest | Live status updates |

### Staff login (`/api/v1/auth`)

| Method + path | Kaun | Kya |
|---|---|---|
| `POST /login`, `POST /logout` | Public / Staff | Login aur logout |
| `GET /me` | Staff | Main kaun hoon, meri permissions |
| `POST /change-password` | Staff | Password badalna |
| `POST /forgot-password`, `POST /reset-password` | Public | Email link se naya password |

### Admin API (`/api/v1/admin`)

**Dashboard aur reports**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /dashboard/summary` | `dashboard.view` | Occupancy, arrivals, departures, khaali rooms, open orders, pending paise |
| `GET /reports/revenue`, `GET /reports/occupancy` | `reports.view` | Tareekh ke hisaab se report |

**Rooms aur prices**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /room-types`, `GET /rooms`, `GET /rooms/calendar` | `rooms.view` | Lists aur calendar |
| `POST /room-types`, `PATCH /room-types/:id` | `rooms.manage` | Type, capacity, active, online bookable |
| `PATCH /room-types/:id/content`, `POST`/`DELETE /room-types/:id/images`, `GET`/`POST /amenities` | `content.manage` ya `rooms.manage` | Naam, description, photos, facilities |
| `PUT /room-types/:id/base-rate` | `rates.manage` | Normal price |
| `GET`/`POST`/`PATCH /rate-rules`, `/tax-rules`, `/cancellation-policies` | `rates.manage` | Special prices, tax, cancellation niyam |
| `POST /rooms`, `PATCH /rooms/:id` | `rooms.manage` | Naya room, band/chalu |
| `PATCH /rooms/:id/housekeeping` | `housekeeping.update` | Clean / dirty |
| `POST /room-blocks`, `POST /room-blocks/:id/release` | `rooms.manage` | Repair ke liye room band/chalu |
| `POST /rooms/:id/qr`, `GET /rooms/:id/qr.png` | `rooms.manage` | Naya QR sticker (purana band), print karna |

**Bookings aur front desk**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /bookings`, `GET /bookings/:id` | `bookings.view` | Search aur details |
| `POST /bookings` | `bookings.manage` | Walk-in / phone booking |
| `PATCH /bookings/:id`, `POST /bookings/:id/rooms`, `PATCH /booking-rooms/:id`, `POST /booking-rooms/:id/cancel` | `bookings.manage` | Details, tareekh, room jodna/hatana |
| `POST /bookings/:id/confirm`, `/reject`, `/no-show` | `bookings.manage` | Status badalna |
| `POST /bookings/:id/cancel` | `bookings.cancel` | Cancel |
| `GET /cancellation-requests` | `bookings.view` | Pending requests |
| `POST /cancellation-requests/:id/approve`, `/reject` | `bookings.cancel` | Faisla |
| `GET /front-desk/arrivals`, `/departures`, `/in-house` | `bookings.view` | Aaj ka kaam |
| `GET /booking-rooms/:id/available-rooms` | `frontdesk.assign_room` | Kaunse physical room de sakte hain |
| `POST /booking-rooms/:id/assign` | `frontdesk.assign_room` | Room dena (check-in se pehle) |
| `POST /booking-rooms/:id/check-in` | `frontdesk.checkin` | Check-in, PIN banana |
| `GET /stays/:id` | `bookings.view` | Stay ki details |
| `POST /stays/:id/guests` | `frontdesk.checkin` | Saath wale guests jodna |
| `POST /stays/:id/pin` | `frontdesk.checkin` | Naya PIN (purana band) |
| `POST /stays/:id/move` | `frontdesk.assign_room` | Room badalna |
| `POST /stays/:id/extend` | `bookings.manage` | Ruk-ne ke din badhana |
| `POST /stays/:id/check-out` | `frontdesk.checkout` | Checkout |

**Guests aur enquiries**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /guests`, `GET /guests/:id` | `guests.view` | Search, history |
| `PATCH /guests/:id` | `guests.manage` | Details sudharna |
| `POST /guests/:id/anonymise` | `guests.anonymise` | Personal details hamesha ke liye mitana |
| `GET /enquiries` | `enquiries.view` | Contact form ke messages |
| `PATCH /enquiries/:id` | `enquiries.manage` | Follow-up status |

**Paise**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /payments`, `/payments/:id`, `/refunds`, `/webhook-events` | `payments.view` | Records |
| `GET /bookings/:id/bill`, `GET /invoices/:id` | `payments.view` | Bill aur invoice |
| `POST /bookings/:id/payments` | `payments.record` | Desk par cash/UPI/card likhna |
| `POST /payments/:id/verify` | `payments.record` | Payment company se dobara status poochna |
| `POST /bookings/:id/charges` | `payments.record` | Laundry jaisa extra charge |
| `POST /charges/:id/void`, `POST /bookings/:id/adjustments` | `payments.refund` | Charge hatana ya discount (paisa kam karne wale kaam) |
| `POST /payments/:id/refunds`, `POST /refunds/:id/approve` | `payments.refund` | Refund banana aur manzoor karna |
| `POST /bookings/:id/invoice` | `invoices.issue` | Final invoice |
| `POST /invoices/:id/cancel` | `payments.refund` | Galat invoice cancel |

**Restaurant aur food orders**

| Method + path | Permission | Kya |
|---|---|---|
| `GET /menu` | `orders.view` | Poora menu |
| `POST`/`PATCH /menu/categories`, `/menu/items`, `/menu/variants` | `menu.manage` | Items, sizes, prices, photos |
| `PATCH /menu/items/:id/availability` | `menu.availability` | Sold out / available |
| `GET /orders`, `GET /orders/:id`, `GET /orders/stream` | `orders.view` | Orders, live nayi order |
| `POST /orders` | `orders.create` | Guest ke liye phone par order |
| `POST /orders/:id/status` | `orders.update` | Preparing, Ready, ... ya Cancel |

**Website content (CMS)**: sab `content.manage`

| Resource (har ek par `GET`, `POST`, `PATCH`, `DELETE`) | Note |
|---|---|
| `/media` (upload, delete) | Photos |
| `/gallery-categories`, `/gallery-items` | |
| `/blog-categories`, `/blog-posts`, `POST /blog-posts/:id/publish` | Blog "delete" = archive |
| `/offers` | Booking mein use ho chuka offer delete nahi, unpublish |
| `/popups` | Kab se kab tak, kis page par |
| `/facility-groups`, `/facilities` | |
| `/faq-groups`, `/faqs`, `/content-blocks` | Home page ka text |

**Settings, staff, audit**

| Method + path | Permission | Kya |
|---|---|---|
| `GET`/`PATCH /settings` | `settings.manage` | Phone, check-in time, hold time |
| `GET /staff`, `GET /roles` | `staff.view` | Accounts aur roles |
| `POST`/`PATCH /staff`, `POST /staff/:id/reset-password` | `staff.manage` | Naya staff, band karna |
| `PUT /roles/:id/permissions` | `roles.manage` | Role ke adhikar badalna |
| `GET /audit-logs` | `audit.view` | Kisne kya kiya |
| `GET /notifications` | `audit.view` | Emails ka status |
| `POST /notifications/:id/resend` | `bookings.manage` | Fail email dobara |

## Roles aur unki permissions (shuruaati)

| Role | Permissions |
|---|---|
| Super Admin | Sab 32 |
| Manager | 28: `settings.manage`, `staff.manage`, `roles.manage`, `guests.anonymise` chhod kar |
| Receptionist | 18: bookings, front desk, guests, desk payments, invoice, enquiries, housekeeping, order lena |
| Restaurant Staff | 4: orders dekhna, banana, aage badhana; item available/sold out |
| Content Manager | 1: website content |

Yeh database mein **data** hai, code mein pakka nahi. Badalna ho to code nahi chhedna padta. (Menu ke price Content Manager nahi badal sakta; chahiye to use `menu.manage` de sakte hain.)

# AK International: Hotel Management System Blueprint

Date: 24 December 2026. Status: **approval ke liye**. Abhi koi code nahi likha gaya hai.

Har baat ke saath ek tag hai:

- **[C] Confirmed**: code ya project documents mein likha hai.
- **[A] Assumption**: maine maana hai, aap ya hotel owner badal sakte hain.
- **[R] Recommendation**: meri salah.

---

## 1. Existing project analysis

### Abhi kya bana hai [C]

| Cheez | Haalat |
|---|---|
| Stack | Node.js, Express 5, EJS, PostgreSQL (`pg`), plain CSS aur JavaScript |
| Pages | `/`, `/facilities`, `/gallery`, `/contact`, 404 |
| Content | Sab hotel details [data/hotel.js](../data/hotel.js) mein |
| Booking bar | Dates aur guests `/contact` form mein bhar deta hai. Availability check nahi karta |
| Enquiry | `POST /contact` WhatsApp message banata hai. **Kahin save nahi hota** |
| Database | Sirf connection pool aur `/health`. Code mein koi table, model ya migration nahi |
| Login, admin, booking, payment, email | Kuch nahi |
| Tests | Koi nahi (`npm test` sirf error deta hai) |

### Jo cheezein bachani aur reuse karni hain [R]

- Public website, uska design ([DESIGN.md](../DESIGN.md)) aur partials.
- Database pool aur `logError` ([index.js](../index.js)), jo connection link log nahi hone deta.
- Server par input validation ka tareeka (`pick`, `text` helpers).
- `data/hotel.js` website ke content ke liye. Room categories baad mein database mein jayengi.

### Audit mein mili kamiyan

- Database check ke time `ECONNREFUSED` aaya, isliye **pata nahi ki database mein pehle se koi table hai ya nahi**. Database kaam shuru karne se pehle connection theek karna hoga.
- [PRODUCT.md](../PRODUCT.md) purana hai: usmein likha hai enquiry database ke bina nahi jaati, jabki ab WhatsApp se jaati hai.
- Saare routes ek file mein hain. Admin ke saath [R]: `routes/`, `services/` (business rules), `db/` (queries, migrations), `middleware/`.
- Default port `1000` hai. Kai servers par 1024 se neeche ke port ko special permission chahiye [R: 3000].

---

## 2. Admin panel architecture

**[R]** Admin usi Express app mein `/admin` par bane, EJS se server par render ho. Alag React app abhi zaroori nahi: ek hi codebase, ek hi deploy.

```
Browser → Route → Middleware (login, role, CSRF, validation)
        → Service (business rules) → Query (SQL) → PostgreSQL
```

| Module | Kya karega | Kab |
|---|---|---|
| Dashboard | Aaj ka haal, occupancy, pending payment | MVP |
| Enquiries | Website ki enquiry list, status, booking mein badalna | MVP |
| Rooms | Category, room number, photo, amenities, price, capacity, maintenance | MVP |
| Bookings | Manual booking, edit, cancel, search, filter | MVP |
| Front desk | Aaj ke arrivals/departures, check-in, check-out, extra charges | MVP |
| Guests | Profile, history, notes | MVP |
| Payments | Cash/UPI entry, balance, refund, invoice | MVP (online: Phase 2) |
| Staff | Account, role, activate/deactivate | MVP |
| Housekeeping | Cleaning list, room ready mark karna | MVP (simple) |
| Notifications | Email aur delivery status | Phase 2 |
| Restaurant | Menu, order, order tracking | Phase 3 |

### Dashboard ke numbers (sab asli data se)

| Card | Kaise nikalega |
|---|---|
| Total rooms | Active rooms |
| Occupied | `checked_in` bookings ke rooms |
| Reserved | Aaj ke `confirmed` arrivals jo abhi aaye nahi |
| Available | Total − occupied − reserved − blocked |
| Aaj check-in / check-out | Aaj ki date wali bookings |
| Revenue | Successful payments − refunds |
| Pending payment | Bill total − mila hua paisa |
| Occupancy % | Bike hue room-nights ÷ available room-nights |
| Food orders | Phase 3 |

### UI rules [R]

Left sidebar, saaf tables with search/filter, cancel aur refund par confirm dialog, har list ke liye empty/loading/error state, mobile par chalne layak (reception phone use kar sakta hai). Fake statistics nahi.

---

## 3. Online booking journey (Phase 2)

| Step | Page | Server kya karta hai | Gadbad hone par |
|---|---|---|---|
| 1. Dates, guests | Home booking bar | Format aur range check | Check-out ≤ check-in ya past date: error |
| 2. Available rooms | `/book` | Har category mein khaali rooms ginta hai | Kuch khaali nahi: doosri dates ya enquiry |
| 3. Compare, select | `/book` | Price server par calculate | Capacity se zyada guests: room select nahi hoga |
| 4. Guest details | `/book/details` | Validation | Galat field wahi dikhao, data na udey |
| 5. Review | `/book/review` | Total, tax, cancellation rule | Price badla ho to dobara dikhao |
| 6. Hold + pay | `/book/pay` | Room 15 minute hold [A], payment order | Room abhi kisi ne le liya: wapas step 2 |
| 7. Confirm | `/booking/:token` | Payment webhook verify karke `confirmed` | Payment fail: hold rehne tak retry |
| 8. Email | Background | Confirmation bhejna | Email fail: booking valid rahegi, retry |

Aapne pehle tay kiya tha ki public site par alag Rooms page nahi hoga [C]. Isliye room chunna `/book` flow ke andar hoga.

---

## 4. Database schema proposal

PostgreSQL. Paisa hamesha **paise mein integer**, taaki decimal ki galti na ho. Time `timestamptz`, stay dates `date`, hotel timezone `Asia/Kolkata`.

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Staff accounts
users (
  id            bigint identity PK,
  name          text NOT NULL,
  email         text NOT NULL,            -- UNIQUE on lower(email)
  phone         text,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN
                ('super_admin','manager','receptionist','restaurant','housekeeping')),
  department    text,
  active        boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
)
sessions (sid PK, sess json, expire timestamp)   -- connect-pg-simple ka standard table

room_categories (
  id bigint identity PK, slug text NOT NULL UNIQUE, name text NOT NULL,
  description text, max_adults smallint NOT NULL CHECK (max_adults > 0),
  max_guests smallint NOT NULL CHECK (max_guests >= max_adults),
  base_rate_paise integer NOT NULL CHECK (base_rate_paise >= 0),
  amenities text[] NOT NULL DEFAULT '{}', photos text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true
)
rooms (
  id bigint identity PK, category_id bigint NOT NULL FK room_categories,
  number text NOT NULL UNIQUE, floor smallint,
  housekeeping text NOT NULL DEFAULT 'clean' CHECK (housekeeping IN ('clean','cleaning')),
  active boolean NOT NULL DEFAULT true           -- delete nahi, deactivate
)

guests (
  id bigint identity PK, full_name text NOT NULL, phone text NOT NULL, email text,
  address text, id_type text, id_last4 text,     -- poora ID number save nahi karna
  notes text, created_at timestamptz NOT NULL DEFAULT now()
)  -- INDEX: phone, lower(full_name)

bookings (
  id bigint identity PK,
  reference text NOT NULL UNIQUE,                -- AK-2612-7QK4M
  access_token text NOT NULL UNIQUE,             -- guest ka private link
  idempotency_key text UNIQUE,                   -- double submit rokne ke liye
  guest_id bigint NOT NULL FK guests,
  check_in date NOT NULL, check_out date NOT NULL CHECK (check_out > check_in),
  status text NOT NULL CHECK (status IN ('pending_payment','confirmed',
         'checked_in','checked_out','cancelled','expired','no_show')),
  source text NOT NULL CHECK (source IN ('website','walk_in','phone','whatsapp','ota')),
  total_paise integer NOT NULL CHECK (total_paise >= 0),
  tax_paise integer NOT NULL DEFAULT 0,
  special_requests text, hold_expires_at timestamptz,
  checked_in_at timestamptz, checked_out_at timestamptz,
  cancelled_at timestamptz, cancel_reason text,
  created_by bigint FK users,                    -- website booking mein NULL
  created_at timestamptz NOT NULL DEFAULT now()
)  -- INDEX: (check_in), (check_out), (status), (guest_id)

booking_rooms (                                  -- kaunsa room kin raaton mein bandha hai
  id bigint identity PK,
  booking_id bigint FK bookings,                 -- NULL = maintenance block
  room_id bigint NOT NULL FK rooms,
  check_in date NOT NULL, check_out date NOT NULL CHECK (check_out > check_in),
  adults smallint CHECK (adults > 0), children smallint CHECK (children >= 0),
  rate_paise integer CHECK (rate_paise >= 0),    -- booking ke time ka rate
  block_reason text,
  holds_room boolean NOT NULL DEFAULT true,
  CHECK (booking_id IS NOT NULL OR block_reason IS NOT NULL),
  EXCLUDE USING gist (room_id WITH =, daterange(check_in, check_out) WITH &&)
          WHERE (holds_room)                     -- double booking database hi rok dega
)  -- INDEX: (booking_id)

charges (id PK, booking_id FK NOT NULL, description text NOT NULL,
         amount_paise integer NOT NULL, added_by FK users, created_at)

payments (
  id bigint identity PK, booking_id bigint NOT NULL FK bookings,
  kind text NOT NULL CHECK (kind IN ('payment','refund')),
  method text NOT NULL CHECK (method IN ('cash','upi','card','bank','gateway')),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL CHECK (status IN ('pending','success','failed')),
  gateway text, gateway_order_id text, gateway_payment_id text,
  recorded_by bigint FK users, created_at timestamptz NOT NULL DEFAULT now()
)  -- UNIQUE (gateway, gateway_payment_id); INDEX (booking_id)
payment_events (id PK, gateway text, event_id text, payload jsonb, received_at,
                UNIQUE (gateway, event_id))      -- same webhook do baar process na ho

invoices (id PK, booking_id FK UNIQUE, number text UNIQUE NOT NULL,
          snapshot jsonb NOT NULL, issued_at, issued_by FK users)

enquiries (id PK, type text CHECK (type IN ('room','party','meeting','other')),
           name text NOT NULL, phone text NOT NULL, email text,
           details jsonb NOT NULL, message text,
           status text NOT NULL DEFAULT 'new'
             CHECK (status IN ('new','contacted','booked','closed')),
           created_at)                           -- INDEX (status, created_at)

notifications (id PK, booking_id FK, type text, recipient text,
               status text CHECK (status IN ('queued','sent','failed')),
               attempts smallint DEFAULT 0, last_error text, created_at, sent_at)

hotel_settings (key text PK, value jsonb NOT NULL, updated_by FK users, updated_at)

audit_logs (id PK, user_id FK users, action text NOT NULL, entity text NOT NULL,
            entity_id bigint, changes jsonb, ip inet, created_at)
            -- INDEX (entity, entity_id), (created_at)

-- Phase 3
food_categories (id PK, name text UNIQUE, position smallint, active boolean)
food_items (id PK, category_id FK, name, price_paise CHECK (>= 0), available boolean)
food_orders (id PK, booking_id FK NULL, room_id FK NULL, total_paise,
             status CHECK (received|confirmed|preparing|ready|
                           out_for_delivery|delivered|cancelled), created_at)
food_order_items (id PK, order_id FK, item_id FK, qty CHECK (> 0), price_paise)
```

Foreign keys par delete `RESTRICT` rahega: booking aur payment ka record kabhi delete nahi hoga.

### Skill ki list se jo badla [R]

| List mein tha | Faisla | Wajah |
|---|---|---|
| `roles`, `permissions` | `users.role` + code mein permission map | 5 fixed roles ke liye alag tables zaroori nahi |
| `staff` | `users` mein | Ek insaan, ek record |
| `room_amenities` | `amenities text[]` | Sirf dikhane ke liye chahiye |
| `refunds` | `payments.kind = 'refund'` | Paise ka poora hisaab ek jagah |

**Room status** ek column mein nahi rakhenge. `Occupied` aur `Reserved` bookings se nikalenge, `Maintenance` block se, `Cleaning` rooms se. Isse status aur booking kabhi aapas mein ulte nahi honge.

### Validation rules

Phone: 10 se 15 digits. Email: sahi format. Check-in aaj ya baad (manager ko purani entry ki chhoot). Stay ki max length 30 raatein [A]. Guests ≤ room capacity. Amount client se kabhi nahi liya jaata. Text fields par length limit.

---

## 5. User roles aur permissions [A]

✅ poora, 👁 sirf dekhna, — nahi

| Kaam | Super Admin | Manager | Receptionist | Restaurant | Housekeeping |
|---|---|---|---|---|---|
| Staff accounts, roles | ✅ | 👁 | — | — | — |
| Hotel settings, tax | ✅ | 👁 | — | — | — |
| Rooms, prices | ✅ | ✅ | 👁 | — | 👁 |
| Bookings, check-in/out | ✅ | ✅ | ✅ | — | — |
| Guest details | ✅ | ✅ | ✅ | — | — |
| Payment lena | ✅ | ✅ | ✅ | — | — |
| Refund, discount | ✅ | ✅ | — | — | — |
| Revenue reports | ✅ | ✅ | — | — | — |
| Cleaning status | ✅ | ✅ | ✅ | — | ✅ |
| Food menu, orders | ✅ | ✅ | 👁 | ✅ | — |
| Audit logs | ✅ | 👁 | — | — | — |

Permission **server par** har request mein check hogi. Menu chhupana security nahi hai. Housekeeping ko guest ka phone ya amount nahi dikhega.

---

## 6. Reservation business logic

### Status ka safar

```
pending_payment → confirmed → checked_in → checked_out
       │              ├──→ cancelled
       └──→ expired   └──→ no_show
(staff ki manual booking seedha "confirmed")
```

`holds_room` `cancelled`, `expired` aur `no_show` par `false` ho jaata hai, to room turant khaali.

### Rules

1. Raatein `[check_in, check_out)` gini jaati hain: jis din ek guest jaata hai, usi din doosra aa sakta hai.
2. Availability = category ke active rooms − jin par un raaton mein hold ya block hai.
3. Booking ek **database transaction** mein banti hai: expired holds chhodo → khaali room chuno → booking aur `booking_rooms` insert karo. Do log ek saath aakhri room lein to exclusion constraint ek ko rok dega; app doosra room try karega, warna "sold out".
4. Customer category chunta hai, system room number deta hai, receptionist check-in par badal sakta hai.
5. Total server par banta hai: raatein × rate + tax. Rate booking mein save hota hai, baad mein price badalne se purani booking nahi badalti.
6. Har form ka ek `idempotency_key`: dobara click se dusri booking nahi.

### Exceptional situations

| Situation | Kya hoga |
|---|---|
| Hold khatam hone ke baad payment aaya | Room dobara hold karne ki koshish. Na mile to staff ko alert aur refund |
| Early check-out | `check_out` chhota, bachi raatein free. Paise ka faisla policy se |
| Stay extend | Wahi room khaali ho tabhi, warna doosra room |
| Room kharab, guest andar | `booking_rooms` mein raaton ko do hisson mein baant kar room badlo |
| Balance baaki, check-out | Warning; sirf manager override, audit log ke saath |
| Internet/database band | Booking confirm nahi hogi. Aadhi booking save nahi hoti |

---

## 7. Payment architecture

**Phase 1:** receptionist cash, UPI, card ya bank payment haath se record karega.

**Phase 2:** online gateway. Provider **tay nahi hai** [C]. Candidates: Razorpay, Cashfree, PhonePe.

```
services/payments/  →  createOrder() · verifyWebhook() · fetchStatus() · refund()
                       (provider badle to sirf yeh adapter badlega)
```

- Card details hamare server par kabhi nahi aayenge; gateway ka hosted checkout.
- Booking `confirmed` **sirf** signature-verified webhook ya server-side status check se. Browser ka "success" page saboot nahi.
- Webhook ka amount booking ke amount se match karna zaroori.
- Payment status (unpaid / partial / paid / refunded) `payments` se calculate hoga.
- Advance poora lena hai ya kuch hissa: **hotel se poochna hai**.
- Invoice number lagataar (FY ke hisaab se). GST rate aur GSTIN settings mein; rates **hotel ke CA se confirm** karne honge.

---

## 8. Email notification architecture (Phase 2)

Booking transaction ke andar `notifications` mein `queued` row banti hai. Ek background worker use bhejta hai, fail hone par 3 baar retry [A], phir `failed` aur admin mein dikhta hai.

| Email | Kab |
|---|---|
| Booking confirmation + check-in info | `confirmed` |
| Payment receipt | Successful payment |
| Cancellation / refund | `cancelled`, refund |
| Reminder | Check-in se 1 din pehle [A] |

Zaroorat: hotel ka email aur domain (abhi khaali hai [C]), aur ek provider (SMTP, Brevo, Resend ya Amazon SES). WhatsApp automatic messages ke liye WhatsApp Business API chahiye, woh Phase 3.

---

## 9. Page hierarchy

**Public**

```
/  /facilities  /gallery  /contact                    (bane hue)
/book → /book/details → /book/review → /book/pay      (Phase 2)
/booking/:token            booking dekhna, cancel request
/privacy  /terms  /cancellation-policy
```

**Admin**

```
/admin/login
/admin                         dashboard
/admin/enquiries
/admin/front-desk              aaj ke arrivals, departures
/admin/bookings  /new  /:id
/admin/calendar                room × date chart
/admin/rooms  /categories
/admin/housekeeping
/admin/guests  /:id
/admin/payments  /invoices/:id
/admin/reports                 (Phase 2)
/admin/restaurant/menu  /orders  (Phase 3)
/admin/staff  /settings  /audit
```

---

## 10. Security requirements

| Area | Plan |
|---|---|
| Password | `argon2` hash, kam se kam 10 characters |
| Session | Database mein, cookie `HttpOnly`, `Secure`, `SameSite=Lax`, login par naya session id |
| CSRF | Har admin aur booking form mein token |
| Rate limit | Login, enquiry, booking, lookup par |
| SQL injection | Sirf parameterised queries (`$1`, `$2`) |
| XSS | EJS `<%= %>`; `helmet` headers |
| Pehla admin | Command line script se, koi default password nahi |
| Secrets | `.env` mein (git se bahar hai [C]) |
| Guest data | Poora ID number nahi, privacy notice, access role se (DPDP Act ka dhyan) |
| Audit | Login, booking change, cancel, refund, price change, staff change |
| Backup | Roz database backup aur ek baar restore karke test |

---

## 11. Development roadmap

### Priority

- **MVP (hotel ka andar ka kaam):** login, rooms, enquiries, bookings, check-in/out, guests, manual payment, dashboard.
- **Phase 2 (online):** website se booking, payment gateway, email, reports, invoices with GST.
- **Phase 3:** restaurant, WhatsApp API, seasonal pricing, OTA/channel manager, analytics.

**[R]** Online booking se pehle front desk. Agar walk-in aur phone bookings system mein nahi hongi, to website aise rooms bechegi jo bhare hue hain.

### MVP tasks (ek-ek karke, har ek par aapka approval)

| # | Objective aur functionality | Files | Depends | Validation / Testing |
|---|---|---|---|---|
| 1 | Database connect karna, migration runner | `db/migrations/`, `db/migrate.js` | `DATABASE_URL` chalu | Khaali DB par do baar chalane par error nahi |
| 2 | Login, logout, roles, pehla admin | `routes/admin/auth.js`, `middleware/`, `views/admin/` | 1 | Galat password, rate limit, bina login `/admin` band |
| 3 | Enquiry save aur admin list (WhatsApp chalta rahe) | `index.js`, `services/enquiries.js` | 2 | DB band ho tab bhi WhatsApp khule |
| 4 | Categories aur rooms add/edit/deactivate | `services/rooms.js`, views | 2 | Duplicate room number, negative price reject |
| 5 | Manual booking + availability + cancel | `services/bookings.js`, `guests.js` | 4 | Overlap, same-day turnover, do ek saath requests |
| 6 | Check-in, check-out, charges, cleaning | `services/frontdesk.js` | 5 | Early check-out, extend, baaki balance |
| 7 | Payment entry, balance, simple receipt | `services/payments.js` | 5 | Partial, refund > paid reject |
| 8 | Dashboard, staff screen, audit view | `services/stats.js`, views | 2–7 | Numbers hand se gine hue data se milein; role tests |

Testing: Node ka built-in `node:test`, alag test database par. Zaroori cases: booking conflict, cancellation, payment failure (Phase 2), permissions, check-in/out, database consistency.

---

## 12. Missing business requirements

### Database aur rooms shuru karne se pehle chahiye

1. Total rooms, har room ka number, floor aur category.
2. Paanch categories sahi hain? Har ek ki capacity, price, amenities. Extra bed aur bachchon ka rule.
3. Kya hotel MakeMyTrip, Booking.com jaise OTA par bechta hai? (Haan ho to double booking ka asli risk yahin hai.)
4. Staff mein kaun-kaun system use karega, kis device par?
5. Database kahan host hai, aur website kahan deploy hogi?

### Payment aur online booking se pehle

6. Cancellation aur refund policy.
7. Advance kitna? Pay-at-hotel allowed?
8. GSTIN, tax rates, invoice format.
9. Payment gateway ka account kiske naam par?
10. Hotel ka email aur domain.

### Policies

11. Check-in ke liye kaunsa ID? Foreign guests aate hain? (Unki government reporting hoti hai.)
12. Early check-in / late check-out ka charge?
13. Address, phone, timings confirm karein: abhi public listings se liye gaye hain [C].

---

## Approval ke liye faisle

1. Admin usi Express + EJS app mein.
2. Pehle front desk (MVP), phir online booking.
3. Database ka upar wala design, khaaskar double booking rokne ka tareeka.
4. Pehla task: #1 aur #2 (database + login).

Approve karne par bhi ek baar mein sirf ek task banega.

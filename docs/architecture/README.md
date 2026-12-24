# Hotel A.K. International: backend aur database architecture

**Status: sirf design. Approval ka intezaar hai.** Is design ke liye koi app code nahi badla gaya, koi migration nahi chali, aur aapka `ak_international` database chhua nahi gaya.

## Kya padhna hai

| # | Document | Isme kya hai |
|---|---|---|
| 1 | [01-system-architecture.md](01-system-architecture.md) | Poori tasveer, technology choices, Prisma vs Drizzle |
| 2 | [02-database-schema.md](02-database-schema.md) | Har table, column, type, key, constraint, index |
| 3 | [03-er-diagram.md](03-er-diagram.md) | Mermaid ER diagrams ([diagrams.html](diagrams.html) Chrome mein kholiye) |
| 4 | [04-relationships.md](04-relationships.md) | Tables aapas mein kaise judte hain |
| 5, 6 | [05-backend-and-api.md](05-backend-and-api.md) | Folder structure aur saare API endpoints |
| 7 | [06-business-flows.md](06-business-flows.md) | Booking, payment, check-in, checkout, QR, food order, email |
| 8 | [07-security.md](07-security.md) | Security |
| 9, 10, 11 | [08-migrations-testing-deployment.md](08-migrations-testing-deployment.md) | Migrations, testing, deployment, build order |
| 12 | [09-beginner-guide.md](09-beginner-guide.md) | Database zero se |
| | [schema.sql](schema.sql) | Design ka tested SQL (aapko padhne ki zaroorat nahi) |
| | [schema.test.js](schema.test.js) | Design ke 18 tests (sirf khaali test database par chalte hain) |

**Shuru karne ke liye:** pehle 9, phir 1, phir 6. Baaki zaroorat par.

## Das line mein

1. Abhi wali website (Node.js, Express, EJS) wahi rahegi; uske andar modules judenge.
2. Saara data PostgreSQL mein; code use Drizzle ke through padhta-likhta hai.
3. 57 tables, 9 groups mein.
4. Guest room **type** book karta hai; asli room number check-in par milta hai.
5. Double booking **database khud** rokta hai, sirf code par bharosa nahi.
6. Payment sirf payment company ke verified message se "safal" hoti hai.
7. Har room ka QR sticker + har stay ka alag PIN; checkout hote hi access band.
8. Staff ke roles aur permissions database mein, code mein pakke nahi.
9. Emails ek queue se jaati hain, fail hone par dobara.
10. Ek-ek feature banega, har ek test ke saath aur aapki approval se.

## Confirmed, assumed aur future

### Aapki requirements (confirmed)

Public website (Home, About, Rooms, Gallery, restaurant menu display, Facilities, Contact, Booking, Blog, offers, popups); room management; online booking; online payments aur refunds; check-in/checkout; restaurant menu management; room QR se food order aur status; staff roles aur permissions; admin dashboard; content management; automatic emails.

### Meri assumptions (galat ho to batana)

1. Ek hi hotel; currency INR; time India ka.
2. "Room category" aur "room type" ek hi cheez.
3. Online guest room type leta hai; room number check-in par.
4. Guest ka account/password nahi; booking private link se dikhti hai.
5. Payment gateway chunne tak online booking ek **request** hai jo staff confirm karta hai.
6. Room service ka paisa room bill mein judta hai; food ka online payment baad mein.
7. Room par permanent QR sticker, aur har stay ka PIN.
8. Guest ID ka sirf type aur aakhri 4 akshar.
9. Price aur capacity bhare bina koi room type online book nahi hota.
10. Messages abhi sirf email se.
11. Contact form jaise abhi WhatsApp kholta hai, waisa hi, plus enquiry save hogi.
12. Refund ka percent diye hue paise par.
13. Menu ke price sirf Manager aur Super Admin badalte hain.

### Baad ke liye (future, abhi design mein jagah hai par banayenge nahi)

Ek se zyada hotel, OTA/channel manager, food ka online payment, SMS/WhatsApp, guest accounts, guest khud tareekh badle, loyalty, stock, housekeeping module, restaurant table billing, analytics, Hindi/multi-language.

## Hotel se yeh jaankari chahiye

Inme se kuch bhi maine banaya (invent) nahi hai. Feature banate waqt chahiye hogi:

- Kitne rooms, unke number, floor, kaunsa room kis type ka.
- Har type ka price, weekend/season rate, kitne log, bed.
- GST rate, invoice format (CA se).
- Cancellation niyam, ID niyam, payment ke tarike.
- Check-in/checkout time: website par 12:30 PM / 11:30 AM public listings se hain, confirm karne hain. Phone aur address bhi.
- Hotel ka email address (abhi khaali hai) aur email bhejne ki service.
- Restaurant menu aur prices.
- Payment gateway (business KYC lagta hai), domain, hosting.

## Aapko yeh tay karna hai

1. **Rooms page:** nayi requirement mein "Rooms" page hai, par [PRODUCT.md](../../PRODUCT.md) mein likha hai ki owner ne Rooms page nahi rakhne ka faisla kiya tha. Meri salah: owner se pooch lijiye. Booking page par room types waise bhi dikhenge, to database design dono soorat mein same hai.
2. **Design approval aur pehla feature.** Meri salah: Admin login aur roles, kyunki baaki har admin screen ko login chahiye.

## Design kaise jaancha gaya

- `schema.sql` ek alag temporary PostgreSQL 19 database mein load hua: 57 tables, 2 views, 40 triggers, 88 foreign keys, 3 overlap rules.
- 18 behaviour tests pass, jaise: ek room do baar nahi bikta; 3 room par 10 ek saath booking mein theek 3 safal; refund payment se zyada nahi; checkout par QR access band.
- Kuch niyam jaan-boojhkar band karke dekha ki tests sach mein fail hote hain.
- Dashboard ki queries chalayi; saare diagrams browser mein draw hote hain.

**Jo jaancha nahi gaya:** app aur API code abhi hai hi nahi, to login, payment, email aur QR ka code tested nahi hai. Bahut bade data par speed aur PostgreSQL ke purane versions par bhi test nahi hua.

## Purana plan

[hotel-management-blueprint.md](../hotel-management-blueprint.md) pehle ka mota plan hai aur waisa hi rakha gaya hai. Jahan dono mein farak ho, yeh folder sahi maana jaaye.

## Ab tak kya ban chuka (24 December 2026)

Build order ka step 1, staff login aur staff management, ban chuka hai: [../staff-management.md](../staff-management.md).
Asli tables `src/db/schema/` aur `db/migrations/` mein hain. Is design se farak:

- Naya table `departments`, aur `staff_users` mein `employee_code`, `job_title`, `department_id`, `joined_on`.
- Ek aur role: Housekeeping Staff.
- `staff_password_resets` abhi nahi bana; email wale password reset ke saath banega.

# Staff login aur Staff Management (bana hua)

Hotel ke staff ke liye alag admin panel. Public website waisi hi hai, is se uska koi page nahi badla.

## Pehli baar shuru karna

1. `npm run migrate` — database mein tables banata hai (ek hi baar).
2. `npm run create-admin` — aapka apna **Super Admin** login banata hai. Naam, email aur password wahin poochhta hai.
3. `npm start`, phir browser mein `http://localhost:1000/admin`.

Password bhool gaye ya account lock ho gaya aur koi doosra admin nahi hai, to `npm run create-admin` dobara chalaiye, wahi email dijiye aur `yes` likhiye.

## Panel mein kya hai

| Screen | Kya kar sakte hain | Kaun (permission) |
|---|---|---|
| Login, Log out | Apne email aur password se andar aana | Har staff |
| Change password | Apna password badalna (baaki devices se log out ho jaata hai) | Har staff |
| Home | Apni details, staff ki ginti, haal ki activity | Ginti `staff.view`, activity `audit.view` |
| Staff | List, search, filter; naya staff, edit, role dena | Dekhna `staff.view`, badalna `staff.manage` |
| Staff ki profile | Password reset, unlock, account band/chalu, us insaan ki activity | `staff.manage` |
| Departments | Jodna, naam badalna, band/chalu | `staff.manage` |
| Roles | Har role ko kya-kya karne ki ijazat hai | Badalna `roles.manage` |
| Activity | Kisne, kab, kya kiya (yeh diary mit nahi sakti) | `audit.view` |

Roles: Super Admin, Manager, Receptionist, Restaurant Staff, Content Manager, Housekeeping Staff. Shuru mein staff sirf Super Admin add kar sakta hai.

## Login andar se kaise chalta hai

1. Aap email aur password bhejte hain (browser → server).
2. Server database mein email dhoondhta hai aur password ko **hash** se milaata hai. **Hash** = password ki aisi chhaap jisse asli password wapas nahi nikal sakta. Database mein asli password kahin nahi hota.
3. Sahi ho to ek **session** banta hai: database mein ek parchi, aur browser mein sirf us parchi ka random number (cookie).
4. Har naye page par server parchi dekh kar pehchanta hai ki aap kaun hain, aur database se aapki permissions padhta hai. Isliye role badalte hi asar hota hai.
5. Permission na ho to server mana karta hai. Sirf button chhupana kaafi nahi hota.

## Database ki tables

Table = Excel ki ek sheet jaisi: har row ek cheez, har column uski ek jaankari.

| Table | Ismein kya hai |
|---|---|
| `staff_users` | Har staff ka account: naam, email, phone, employee code, job title, joining date, password hash, chalu/band, lock |
| `departments` | Front Office, Housekeeping waghera |
| `roles`, `permissions` | Kaunse role hain, aur kaun-kaun se kaam hote hain (32) |
| `role_permissions` | Kis role ko kaunsa kaam allowed hai |
| `staff_user_roles` | Kis staff ke paas kaunsa role hai |
| `web_sessions` | Abhi kaun logged in hai |
| `audit_logs` | Activity diary |
| `schema_migrations` | Database mein kaunse badlav lag chuke |

`staff_users.department_id` mein department ka sirf number hota hai, jo `departments` ki row ki taraf ishaara karta hai. Isko **foreign key** kehte hain: database khud rokta hai ki koi aisa number na likha jaaye jiska department hai hi nahi.

## Suraksha

- Password `argon2id` se hash; kam se kam 10 characters; naye staff ko temporary password sirf ek baar dikhta hai aur pehle login par badalna padta hai.
- 5 galat password par account 15 minute ke liye lock; ek computer se 15 minute mein 20 galat koshish se zyada nahi.
- Error message kabhi nahi batata ki email galat tha ya password.
- Login 8 ghante kuch na karne par, ya har haal mein 24 ghante baad khatam. Account band karte hi sab jagah se log out.
- Forms par CSRF token (doosri website aapke naam se form submit nahi kar sakti).
- Koi apne se zyada adhikar wale account ko chhed nahi sakta, apne roles nahi badal sakta, apna account band nahi kar sakta. Kam se kam ek admin hamesha rehta hai.

Ek kami jo jaan leni chahiye: jise kisi staff ka email pata ho, woh 5 galat password daal kar uska account 15 minute ke liye lock kar sakta hai. Admin profile se turant unlock ho jaata hai.

## API (aage app ya doosre frontend ke liye)

`/api/v1/auth/`: `csrf-token`, `login`, `logout`, `me`, `change-password`.
`/api/v1/admin/`: `staff` (list, ek, naya, badlna, `reset-password`, `unlock`), `roles` (list, `:id/permissions`), `departments`, `audit-logs`.

POST, PATCH aur PUT ke saath `csrf-token` wala token `X-CSRF-Token` header mein bhejna zaroori hai.

## Abhi nahi bana

- "Forgot password" email se: iske liye email service chahiye. Abhi Super Admin reset karta hai.
- Staff ki attendance, shift, salary, documents.
- Naye custom roles banana (maujooda 6 roles ki permissions badal sakte hain).
- Rooms, bookings, enquiries, restaurant ke admin screens.

## Code kahan hai

| Folder | Kaam |
|---|---|
| `src/admin.js` | `/admin` aur API ko jodta hai |
| `src/modules/` | Har hisse ke niyam (`service.js`) aur URL (`routes.js`) |
| `src/middleware/` | Login, permission, CSRF, rate limit, errors |
| `src/db/schema/` | Tables ka JavaScript roop |
| `db/migrations/` | Database ke badlav, SQL files |
| `views/admin/` | Screens |
| `test/` | Automatic tests (`npm test`) |

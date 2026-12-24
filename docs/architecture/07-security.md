# 7. Security architecture

**Security** ka matlab: sirf sahi insaan sahi kaam kar sake, aur data na chori ho na chhup kar badle.

## Is hotel ke bade khatre aur bachav

| Khatra | Bachav |
|---|---|
| Ek room do guests ko bik jaye | Database ke niyam aur lock (testing kiya hua) |
| Koi nakli "payment ho gaya" bole | Sirf signature wala webhook / server se poochha status |
| Koi doosre guest ki booking dekh le | Private link par secret signature, andaza nahi lag sakta |
| Purana guest naye guest ke room se order kare | Har stay ka naya PIN, checkout par sab band |
| Staff chupke se refund ya charge hataye | Alag permission (`payments.refund`), audit diary jo mit nahi sakti |
| Staff password chori | Hashing, galat koshish par lock, band karte hi login khatam |
| Bot hazaron nakli bookings bheje | Rate limit, hold ka time khatam hona |
| Database leak | Password/PIN sirf hash, ID ke sirf aakhri 4 akshar, card data hai hi nahi |

## Passwords aur staff login

- **Hashing:** password ko aise badalna ki wapas na nikle. Hum `argon2id` use karenge; asli password kahin save nahi hota.
- Kam se kam 10 characters. **Koi default password nahi.** Pehla Super Admin aap terminal ke ek script se khud banayenge; temporary password pehle login par badalna hoga.
- 5 galat koshish → 15 minute lock. Error message yeh nahi batata ki email galat tha ya password.
- **Session:** login yaad rakhne ki parchi. Browser mein sirf random id wali cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), baaki database mein. Login par nayi id, 8 ghante kuch na karne par khatam, account band karte hi sab sessions hat-te hain.
- Password reset link ek hi baar aur 30 minute ke liye; database mein sirf uska hash.

## Permissions (kaun kya kar sakta hai)

- **Authentication** = aap kaun ho. **Authorization** = aapko kya karne ki ijazat hai.
- Har admin endpoint par server `requirePermission('...')` check karta hai. Button chhupana kaafi nahi, server khud mana karta hai.
- Permissions har request par database se padhi jaati hain, to role badalte hi asar.

## Aane wala data

| Khatra | Matlab | Bachav |
|---|---|---|
| Galat data | Ulti dates, negative price | zod validation + database constraints |
| SQL injection | Form mein database ka command likh dena | Queries hamesha parameters ke saath (Drizzle/pg), kabhi string jod kar nahi |
| XSS | Page mein apna script ghusana | EJS ka `<%= %>` (escape karta hai); blog text `sanitize-html` se saaf; popup link sirf apne page ya `https` |
| CSRF | Doosri website aapke login se chupke se request bheje | Staff: CSRF token. Guest portal aur public API: sirf JSON + Origin check + `SameSite` cookie. Webhook: signature |

## Rate limiting (bahut zyada requests rokna)

Shuruaati numbers, baad mein badal sakte hain:

| Jagah | Limit |
|---|---|
| Staff login | 20 koshish / 15 min per IP, saath mein account lock |
| Password reset, "link dobara bhejo" | 3 / ghanta |
| Booking banana, contact form | 10 / ghanta per IP |
| Availability, quotes | 60 / minute per IP |
| Room PIN | 5 galat → 15 min; 20 / ghanta per IP |
| Food order | 10 / 10 min per stay |

Ek se zyada server chalaye to limit ko shared jagah rakhna hoga.

## Room QR

Poora flow [06-business-flows.md](06-business-flows.md#10-room-qr-access) mein. Khaas baatein: sticker mein koi personal data nahi; PIN ka sirf secret ke saath bana hash; session token ka sirf hash; sab checkout par database khud band karta hai.

Ek trade-off: jiske paas sticker ka code ho, woh 5 galat PIN daal kar 15 minute ke liye guest ka login rok sakta hai. IP limit isse mushkil banati hai aur staff turant naya PIN de sakta hai.

## Payments

- Webhook ka signature asli (raw) message par check; galat signature → reject.
- Amount aur currency apne record se milana.
- Ek event ek hi baar; payment, refund aur booking par `Idempotency-Key`.
- Card data humare server par nahi aata (gateway ka apna page/window).

## Photo upload

Sirf JPG, PNG, WebP, AVIF; 10 MB tak; file ko `sharp` se dobara bana kar (chhupi location info hat jaati hai); naam random; upload sirf `content.manage` / `menu.manage` wale.

## Secrets aur environment variables

**Environment variable** = program ko bahar se di jaane wali setting, jo code mein nahi likhi jaati. Secrets `.env` mein (git mein nahi jaati) ya hosting ke secret settings mein. Sirf **naam** yahan hain, koi value nahi:

`DATABASE_URL`, `PORT`, `NODE_ENV`, `APP_BASE_URL`, `TRUST_PROXY`, `SESSION_SECRET`, `PIN_SECRET`, `BOOKING_LINK_SECRET`, `STORAGE_PROVIDER`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `PAYMENT_PROVIDER`, `PAYMENT_KEY_ID`, `PAYMENT_KEY_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `RUN_JOBS`

Live mode mein zaroori secret gayab ho to app start hi nahi hogi.

**Dhyan:** yeh project OneDrive folder mein hai, isliye `.env` OneDrive par sync hoti hai. Live website ke secrets is folder mein kabhi mat rakhiye.

## Database security

- App `postgres` superuser se nahi, apne `ak_app` user se judti hai (pehle se aisa hai).
- **Live mein do users:** ek migrations ke liye (tables bana/badal sake), ek chalti app ke liye (sirf data padh/likh sake).
- Internet par connection SSL (encrypted) ke saath; database sirf server se khule.
- Audit diary aur history tables mein badlav database khud rokta hai.
- Backups encrypted ([08](08-migrations-testing-deployment.md)).

## Guest ka personal data

- Sirf zaroori data: naam, phone, email, pata, nationality; ID ka type aur aakhri 4 akshar.
- Staff mein bhi sirf `guests.view` wale dekh sakte hain.
- **Anonymise:** guest ke maangne par naam, phone, email, pata hata kar placeholder, enquiry aur email queue ke purane contact bhi. Booking aur paise ke records (aur invoice ki copy) kanoon ke mutabik rakhne padte hain.
- Audit diary mit nahi sakti, isliye usme guest ki personal **values** nahi likhi jaayengi, sirf record id aur kaunsa field badla.
- Payment company ke purane messages se personal details kuch time baad saaf karna.
- Logs mein password, cookie, token, PIN, ID number kabhi nahi.

## Browser security headers

`helmet` se. Abhi ki website do cheezein use karti hai jinhe niyam (CSP) mein ijazat deni hogi: Google Fonts, aur `header.ejs` ki chhoti inline script (`document.documentElement.classList.add("js")`). Iske liye script ka hash ya nonce denge, taaki design na toote.

Live website sirf **HTTPS** par (data raste mein encrypted).

## Kanooni baatein jo confirm karni hain

Humne kisi kanoon ke palan ka **daava nahi** kiya hai. Hotel ko CA/vakeel se confirm karna chahiye:

- India ka data protection kanoon (DPDP Act 2023): consent, data kitne din rakhna.
- Videshi guests ki report (FRRO "Form C") aur uske liye kaunsi details chahiye. Zaroorat hui to columns jodne honge.
- Guest ID record aur police register ke local niyam.
- GST rate, invoice ka format aur number series, cancellation fee par tax.

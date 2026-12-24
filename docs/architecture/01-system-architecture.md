# 1. System architecture

**Architecture** ka matlab: kaun se hisse honge, har hisse ka kaam kya hai, aur woh ek doosre se kaise baat karte hain.

## Poori tasveer

```mermaid
flowchart LR
    V["Website visitor"]
    G["Guest in the room<br/>(phone + room QR)"]
    S["Hotel staff<br/>(admin panel)"]
    subgraph App["One Node.js + Express program"]
        P["Pages (EJS)"]
        A["API /api/v1"]
        L["Business rules (services)"]
        J["Background jobs"]
    end
    DB[("PostgreSQL<br/>database")]
    F["Image storage"]
    M["Email service"]
    PG["Payment gateway<br/>(not chosen yet)"]
    V --> P
    V --> A
    G --> P
    G --> A
    S --> P
    S --> A
    P --> L
    A --> L
    L --> DB
    J --> DB
    J --> M
    L --> F
    L --> PG
    PG -->|webhook| A
```

| Hissa | Kya karta hai | Hotel wala example |
|---|---|---|
| Browser | Jo aapko dikhta hai | Visitor room dates chunta hai |
| Pages (EJS) | Server se bane HTML pages | Home, Rooms, Facilities, admin screens |
| API | Data maangne aur bhejne ke darwaze | "Kya 10 se 12 January tak Deluxe khaali hai?" |
| Services (business rules) | Hotel ke niyam | Price nikalna, booking cancel karna |
| PostgreSQL | Saara data pakka save karta hai | Bookings, guests, payments, orders |
| Background jobs | Kaam jo user ko wait karaye bina baad mein hote hain | Email bhejna, expired hold hatana |
| Image storage | Photo files | Room aur dish ki photos |
| Email service (SMTP) | Email pahunchata hai | Booking confirmation |
| Payment gateway | Online paisa leta hai | Razorpay, Cashfree ya PhonePe jaisa (abhi chuna nahi) |

**Important rule:** browser kabhi database se seedha baat nahi karta. Har cheez server se hokar jaati hai, kyunki browser par bharosa nahi kiya ja sakta (koi bhi use badal sakta hai).

## Ek request ka safar (booking ka example)

1. Visitor "Book" dabata hai.
2. Browser server ko dates, guests aur room type bhejta hai.
3. **Route** pehchanta hai ki yeh booking ki request hai.
4. **Validation** check karta hai: dates sahi hain? phone number number hi hai?
5. **Service** price nikalta hai (browser ka bheja price kabhi use nahi hota).
6. Database ek **transaction** mein guest, booking aur raat-wise price save karta hai, aur khud check karta hai ki room bacha hai ya nahi.
7. Usi transaction mein "email bhejna hai" wali line bhi likhi jaati hai.
8. Server booking number wapas bhejta hai (jaise `AK-7QK4M9`).
9. Background job email bhej deta hai. Email fail ho to booking par koi asar nahi, job dobara try karta hai.

## Technology choices

| Kaam | Choice | Kyun |
|---|---|---|
| Server | Node.js + Express 5 | Pehle se yahi hai, chal raha hai |
| Pages | EJS (server par bante hain) | Pehle se yahi hai. React/Next mein dobara likhne ki koi zaroorat nahi |
| Database | PostgreSQL | Aapke computer par installed hai. Rishton wale data (booking, payment, room) ke liye mazboot, aur "ek room do logon ko na bike" jaise niyam khud laga sakta hai |
| Database tool | **Drizzle** (ORM) | Neeche dekhiye |
| Images | Disk par (development), S3 jaisi storage (live) | Badi files database ko bhaari karti hain; database mein sirf unka pata rehta hai |
| Emails | SMTP (nodemailer) | Kisi ek company se bandhte nahi |
| Live order updates | Server-Sent Events | Server se browser ko ek-tarfa khabar, extra server nahi chahiye |

### Prisma ya Drizzle?

**ORM** ek translator hai: aap JavaScript mein likhte ho, woh database ki bhasha (SQL) bana deta hai.

**Faisla: Drizzle** (`drizzle-orm` 0.45 + `drizzle-kit` 0.31), design ke waqt (December 2026) check karke.

| Baat | Drizzle | Prisma |
|---|---|---|
| Migrations | Seedhi SQL files, jo aap padh bhi sakte ho | Prisma 8 (naya) SQL ki jagah JSON operations likhta hai |
| Humare zaroori database rules (overlap rokna, row lock) | Custom SQL aur row lock dono chala kar dekhe | Prisma 8 ke docs mein in cheezon ka zikr nahi mila |
| Project ke saath | Abhi ka CommonJS JavaScript chalta hai | Prisma 8 ko TypeScript 5.9+ chahiye |
| Kitna naya | Stable version purana aur jaana-pehchana | Prisma 8 design ke waqt kuch hi din purana tha; Prisma 7 sirf maintenance mein |

**Imaandari se kamiyan:** Drizzle 1.0 abhi release-candidate hai, isliye upgrade ke waqt migration folder ka chhota badlav karna padega. `drizzle-kit` (sirf development tool) par `npm audit` 4 "moderate" warnings dikhata hai, ek purani andar ki library (`esbuild`) ki wajah se.

### Libraries jo baad mein chahiye hongi

Abhi **koi install nahi hui**. Har library us feature ke saath, aapki approval ke baad aayegi.

| Library (version, Dec 2026) | Kaam |
|---|---|
| zod 4.6 | Aane wale data ki jaanch |
| argon2 0.45 | Password ko safe tarike se rakhna |
| express-session 1.19 + connect-pg-simple 10 | Staff login yaad rakhna |
| csrf-sync 4.2 | Nakli form submission rokna |
| helmet 9, express-rate-limit 8.7 | Security headers, bahut zyada requests rokna |
| pino 10 + pino-http 11 | Server ki diary (logs) |
| multer 2.5 + sharp 0.35 | Photo upload aur resize |
| nodemailer 11 | Email |
| qrcode 1.5 | Room ka QR banana |
| marked 18 + sanitize-html 2.19 | Blog ka text safe HTML banana |
| supertest 7.3 (sirf testing) | API test karna |

## Ek hi program kyun (microservices nahi)

Ek hotel ke liye ek program + ek database kaafi hai. Alag-alag chhote servers (microservices), Redis ya message queue se sirf kharcha aur galti ki jagah badhti hai. Andar ka code modules mein bata rahega (rooms, bookings, restaurant...), taaki zaroorat padne par koi hissa alag kiya ja sake.

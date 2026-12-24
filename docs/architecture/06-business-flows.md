# 6. Business flows: kaam kaise hoga

**Business logic** = hotel ke niyam, code ki shakal mein. Har flow mein server hi faisla karta hai, browser sirf maangta hai.

**Transaction** = kai database badlav jo ya to **sab** hote hain ya **koi nahi**. Neeche jahan "ek transaction" likha hai, wahan beech mein error aaye to aadha data kabhi save nahi hota.

## Booking ke status

```mermaid
stateDiagram-v2
    [*] --> requested: website request
    [*] --> pending_payment: website pay now
    [*] --> confirmed: walk-in or phone
    pending_payment --> confirmed: payment verified
    pending_payment --> expired: time over
    pending_payment --> cancelled: guest cancels
    requested --> confirmed: staff confirms
    requested --> rejected: staff rejects
    requested --> expired: time over
    requested --> cancelled: guest cancels
    confirmed --> checked_in: check-in
    confirmed --> cancelled: cancel
    confirmed --> no_show: did not arrive
    checked_in --> checked_out: checkout
    expired --> confirmed: late payment and room free
```

## 1. Availability (room khaali hai ya nahi)

Availability kahin **save nahi** hoti, har baar calculate hoti hai, isliye galat nahi ho sakti. Har raat ke liye:

```text
khaali = us type ke chalu rooms  −  booked (ya hold) rooms  −  repair ke liye band rooms
```

Example (banaye hue numbers): Deluxe ke 5 rooms, 10 January ko 3 booked aur 1 repair mein → 1 khaali.

- Raat `check_in` se `check_out` se ek din pehle tak gini jaati hai. 12 ko jaane wale ka room 12 ki raat naye guest ko mil sakta hai.
- Jin booking ka hold time khatam ho chuka, woh turant ginti se bahar.
- Upgrade mila guest us type mein gina jaata hai jiske room mein woh sach mein hai.
- Date ke baad bhi ruka hua guest aaj raat ke liye gina jaata hai. Aaj hi jaane wala nahi gina jaata; agar woh ruk raha hai to desk ko stay extend karni hai.

**Do log ek hi aakhri room ek saath book karein to?** Screen par dono ko "1 khaali" dikh sakta hai. Lekin save karte waqt database us room type par **lock** lagata hai: pehle wale ka kaam poora hota hai, doosra line mein rukta hai, phir use `NO_ROOM_LEFT` milta hai. Yeh 10 ek saath requests wale test se jaancha gaya hai (3 room, theek 3 safal).

## 2. Price kaise banta hai

Har raat ke liye alag:

1. Us date ka special price (`rate_rules`, sabse zyada priority wala), warna normal price.
2. Offer ya promo code ka discount (offer published ho, dates aur minimum nights poore hon).
3. Discount ke baad wali rakam par tax (`tax_rules`).
4. Sab paise mein, tax har raat ka paise tak round.

Example (banaye hue numbers, tax 10% sirf samjhane ke liye):

| Raat | Price | Discount 10% | Tax 10% | Total |
|---|---|---|---|---|
| Friday | ₹2000 | ₹200 | ₹180 | ₹1980 |
| Saturday (weekend rate) | ₹2400 | ₹240 | ₹216 | ₹2376 |

Yeh hisaab `booking_room_nights` mein pakka save hota hai. Asli GST rate CA se confirm karke admin daalega.

## 3. Online booking

**Abhi (payment gateway nahi chuna): "booking request"**

1. Visitor dates aur guests chunta hai → `GET /availability`.
2. Room type chunta hai → `POST /quotes` se poora price dikhta hai.
3. Naam, phone, email, koi khaas baat likhta hai.
4. Server jaanch karta hai, phir **ek transaction** mein: guest, booking (`requested`, hold 24 ghante), booked room, raat-wise price, history, aur email ki queue.
5. Commit par database capacity check karta hai.
6. Guest ko booking number (jaise `AK-7QK4M9`) aur private link milta hai.
7. Staff dashboard par dekhkar **Confirm** ya **Reject** karta hai. Hold khatam hone ke baad confirm karein to database dobara check karta hai ki room bacha hai.

**Jab gateway chunenge: "pay now"** wahi steps, bas status `pending_payment` aur hold 15 minute.

- Double click: `Idempotency-Key` se ek hi booking banti hai.
- Hold time settings mein badal sakte hain.
- Website booking par hamesha naya guest record banta hai, taaki public form se kisi purane guest ka data na badle. Desk par staff phone se purana guest dhundh kar chun sakta hai.
- **Private link** = booking number + ek secret signature. Guest ko account/password nahi chahiye. Link leak ho jaye to staff purana link band kar sakta hai.

## 4. Payment

```mermaid
sequenceDiagram
    participant G as Guest browser
    participant S as Our server
    participant P as Payment company
    participant D as Database
    G->>S: Start payment
    S->>D: New payment row (created)
    S->>P: Create order, amount taken from database
    P-->>S: Order id
    S->>D: Payment is pending
    S-->>G: Open payment window
    G->>P: Pays
    P->>S: Signed webhook says paid
    S->>S: Check signature, amount, currency
    S->>D: Store event once, mark payment succeeded
    S->>D: Confirm booking, queue email
    S-->>P: 200 OK
    G->>S: What is my status?
    S-->>G: Confirmed
```

- Browser ka "payment successful" kabhi nahi maana jaata. Sirf signature wala webhook ya payment company se seedha poochha hua status.
- Same webhook do baar aaye to dobara kuch nahi hota (database mein ek event ek hi baar).
- **Paisa pehle, booking baad mein:** pehle transaction mein payment `succeeded` save hoti hai, doosre mein booking confirm. Isse paise ka record kabhi nahi khota.
- **Late payment** (hold khatam hone ke baad paisa aaya): room bacha hai to confirm, warna **automatic refund** aur guest ko email.
- Booking pehle hi cancel ho chuki ho to staff ko dikhta hai aur refund hota hai.
- Payment fail: guest dobara try karta hai (nayi payment row, purani history mein rehti hai).
- Webhook na aaye: har 10 minute job payment company se status poochti hai.
- Card ka number humare paas **kabhi nahi** aata.
- **Desk payment** (cash, UPI, card machine): receptionist amount aur tarika likhta hai, turant `succeeded`.

## 5. Booking badalna

Guest phone/WhatsApp par bolta hai, staff badalta hai (guest khud badal sake, yeh baad ka feature hai). Ek transaction mein: tareekh/type badlo, nayi raaton ka price aaj ke hisaab se (purani raaton ka wahi), assign kiya room theek karo, history aur email. Jagah na ho to database mana karta hai.

## 6. Cancellation aur refund

1. Guest private link se "Cancel" dabata hai aur dekhta hai kitna wapas milega. Niyam wahi lagta hai jo **booking ke waqt** tha (uski copy booking mein save hai).
2. Koi paisa diya hi nahi → turant `cancelled`.
3. Paisa diya hai → cancellation request banti hai, staff approve karta hai.
4. Approve par: booking `cancelled` (rooms turant free, database khud assign kiya room chhod deta hai), jo paisa hotel rakhega woh "fee" charge banta hai, baaki ka refund `requested`.
5. Manager refund approve karta hai → gateway se ya desk se paisa wapas → email.

**Refund kitna:** check-in tak jitne ghante bache hain, unse match karne wala step. Example (banaya hua niyam): 48+ ghante = 100%, 24+ = 50%, warna 0%. 30 ghante pehle cancel → 50%. Humne maana hai percent **diye hue paise** par lagta hai; asli niyam aur fee par tax hotel/CA tay karenge.

- Refund kabhi payment se zyada nahi ho sakta; do refund ek saath aayein to bhi database rokta hai.
- Guest room mein hai to booking cancel nahi ho sakti, pehle checkout.

## 7. Na aaye guest aur khatam hold

- **Hold expiry:** job `requested`/`pending_payment` ko time khatam hone par `expired` karti hai. Availability job ka intezaar nahi karti.
- **No-show:** agle din dashboard "nahi aaye" dikhata hai; staff `no_show` mark karta hai (rooms free). Automatic karna ho to setting se, hotel ka niyam milne par.

## 8. Check-in

1. Desk arrivals list kholta hai ya number/naam/phone se dhundhta hai.
2. ID dekhta hai; system mein sirf ID ka type aur **aakhri 4 characters**.
3. Room chunta hai: sirf woh rooms dikhte hain jo un tareekhon par free hain; saaf rooms upar.
4. **Ek transaction:** room assign, stay shuru, guests jode, booking `checked_in`, history, 6-digit PIN bana.
5. PIN ek hi baar dikhta hai, staff guest ko deta hai.

Database rokta hai: ek room mein do current stays, ya ek room ek raat do logon ko. Early arrival (check-in date se pehle) par pehle tareekh badalni hogi. Baaki paisa screen par dikhta hai.

**Stay ke beech mein:**

- **Room badalna:** purana allocation aaj khatam, naya aaj se, stay naye room par. Guest ko naye room ka QR scan karna hoga.
- **Extend:** check-out date aage, nayi raaton ka price, allocation aur phone session aage. Room ya type bhara ho to database mana karta hai.

## 9. Checkout

1. Staff bill dekhta hai: raatein + food + extra charges − payments.
2. Khule food orders pehle deliver ya cancel karne honge.
3. Bacha paisa lena; baaki chhod kar checkout karna ho to reason likhna zaroori (audit mein jaata hai).
4. **Ek transaction:** stay `checked_out` → database khud **usi pal** guest ke phone ka login aur PIN band karta hai aur bachi raaton ke liye room free karta hai; room `dirty`; sab rooms nikal gaye to booking `checked_out`.
5. Invoice: bina gap ka number (jaise `AK/26-27/00001`), us waqt ki poori copy, baad mein kabhi badalti nahi. Galti ho to cancel karke nayi.

Jaldi jaane par bachi raaton ka paisa: default mein booking ki raatein bill mein rehti hain; hotel ka niyam alag ho to Manager adjustment jodta hai.

## 10. Room QR access

```mermaid
sequenceDiagram
    participant G as Guest phone
    participant S as Our server
    participant D as Database
    G->>S: Scan room QR, open /r/code
    S->>D: Which room has this code?
    S-->>G: Ask for the 6-digit PIN
    G->>S: PIN
    S->>D: Current stay of that room, compare PIN fingerprint
    S->>D: Create guest session that ends with the stay
    S-->>G: Cookie set, menu shown
    G->>S: Place order
    S->>D: Session valid and guest still in the hotel?
    S-->>G: Order number
```

- Room mein **ek pakka sticker**: URL mein bas random code, na room number na naam. Sticker akela kisi kaam ka nahi.
- Har stay ka **naya PIN**. 5 galat koshish → 15 minute band. Staff naya PIN de sakta hai.
- "Room khaali hai" aur "PIN galat hai" dono par ek jaisa message.
- Har request par jaanch: session zinda, guest abhi hotel mein, aur sticker usi room ka jisme stay hai.
- Checkout hote hi purana phone, purana link, sab bekaar. Agle guest ko pichhle ke orders nahi dikhte.
- Checkout bhool gaye to bhi session tay time par khud khatam.
- Portal par guest ki personal details nahi dikhti.

## 11. Food order

```mermaid
stateDiagram-v2
    [*] --> received
    received --> preparing
    preparing --> ready
    ready --> out_for_delivery
    out_for_delivery --> delivered
    received --> cancelled
    preparing --> cancelled
    ready --> cancelled
    out_for_delivery --> cancelled
```

1. Guest cart banata hai (browser mein).
2. "Order" par server: stay abhi chalu hai? Items available hain? **Price database se**, browser se nahi.
3. Ek transaction: order (room number stay se), items (naam aur price ki copy), history, order number (jaise `RS-261224-007`).
4. Kitchen screen par turant dikhta hai (live update; na chale to har kuch second refresh).
5. Staff status aage badhata hai. Do staff ek saath click karein to ek hi ka chalta hai. Ulta ya chhalaang wala status database rokta hai.
6. `delivered` par delivery time aur room bill mein charge, ek hi transaction mein. Ek order do baar bill nahi ho sakta.
7. Cancel: guest sirf `received` tak; staff delivery se pehle kabhi bhi, reason ke saath.

## 12. Emails

Event ke saath **usi transaction** mein ek line `notification_outbox` mein likhi jaati hai ("yeh email bhejni hai"). Phir job bhejti hai. Server beech mein band ho jaye to bhi email kho nahi sakti.

Kab: booking request mili, confirm, reject, badli, cancel; payment mili ya fail; refund shuru aur poora; invoice; arrival reminder; staff password reset; hotel ko nayi request.

- Fail ho to 1 min, 5 min, 15 min, 1 ghanta, 6 ghante... kul 8 koshish. Phir `failed`, admin mein dikhta hai aur dobara bhej sakte hain.
- Har event ki ek unique key, isliye ek hi event do baar queue nahi hota. Crash ke bahut rare case mein ek email do baar ja sakti hai; kho nahi sakti.

## 13. Dashboard

| Sawal | Kahan se |
|---|---|
| Rooms: khaali, bhare, band, saaf hone wale | `v_room_status` |
| Occupancy % | `v_room_status` |
| Aaj raat har type mein khaali | `room_type_availability()` |
| Is mahine ki bookings | `bookings` |
| Agle 7 din ke arrivals | `booking_rooms` |
| Abhi hotel mein kaun, aur kise jaana hai | `stays` |
| 30 din ka paisa (payments − refunds) | `payments`, `refunds` |
| Baaki paisa | `v_booking_summary` |
| Khule food orders | `food_orders` |
| Overbooked raatein (repair block ki wajah se) | `room_type_availability()` |

Neeche ki queries design database par chala kar dekhi gayi hain. **Aapko inhe samajhne ya likhne ki zaroorat nahi.**

<details>
<summary>Dashboard SQL (reference)</summary>

```sql
-- 1. Rooms by situation right now
SELECT status, count(*) AS rooms FROM v_room_status GROUP BY status ORDER BY status;

-- 2. Occupancy right now, in percent of rooms on sale
SELECT count(stay_id) AS occupied, count(*) AS rooms,
       round(100.0 * count(stay_id) / nullif(count(*), 0), 1) AS percent
FROM v_room_status WHERE status <> 'inactive';

-- 3. Rooms still free tonight, by type
SELECT t.name, a.free, a.total_rooms
FROM room_types t CROSS JOIN LATERAL room_type_availability(t.id, hotel_today(), hotel_today() + 1) a
WHERE t.is_active ORDER BY t.sort_order, t.name;

-- 4. Bookings made this month
SELECT count(*) AS bookings FROM bookings
WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
  AND status NOT IN ('expired', 'rejected');

-- 5. Arrivals in the next 7 days
SELECT b.reference, g.full_name, br.check_in, t.name AS room_type
FROM booking_rooms br
JOIN bookings b ON b.id = br.booking_id
JOIN guests g ON g.id = b.guest_id
JOIN room_types t ON t.id = br.room_type_id
WHERE br.cancelled_at IS NULL AND br.check_in BETWEEN hotel_today() AND hotel_today() + 7
  AND b.status IN ('confirmed', 'checked_in')
  AND NOT EXISTS (SELECT 1 FROM stays s WHERE s.booking_room_id = br.id)
ORDER BY br.check_in LIMIT 50;

-- 6. Guests in the hotel now, and 7. who is due to leave (or has overstayed)
SELECT r.room_number, g.full_name, br.check_out, br.check_out <= hotel_today() AS due_to_leave
FROM stays s
JOIN rooms r ON r.id = s.room_id
JOIN booking_rooms br ON br.id = s.booking_room_id
LEFT JOIN stay_guests sg ON sg.stay_id = s.id AND sg.is_primary
LEFT JOIN guests g ON g.id = sg.guest_id
WHERE s.status = 'in_house' ORDER BY br.check_out, r.room_number;

-- 8. Money received per day for the last 30 days
WITH money AS (
    SELECT (paid_at AT TIME ZONE 'Asia/Kolkata')::date AS day, amount_paise AS paise
    FROM payments WHERE status = 'succeeded' AND paid_at >= now() - interval '30 days'
    UNION ALL
    SELECT (processed_at AT TIME ZONE 'Asia/Kolkata')::date, -amount_paise
    FROM refunds WHERE status = 'succeeded' AND processed_at >= now() - interval '30 days'
)
SELECT day, sum(paise)::bigint AS net_paise FROM money GROUP BY day ORDER BY day;

-- 9. Bills with money still to be collected
SELECT reference, guest_name, check_in, balance_paise
FROM v_booking_summary
WHERE status IN ('confirmed', 'checked_in', 'checked_out') AND balance_paise > 0
ORDER BY check_in LIMIT 50;

-- 10. Food orders still open
SELECT o.order_number, r.room_number, o.status, o.created_at
FROM food_orders o JOIN rooms r ON r.id = o.room_id
WHERE o.status NOT IN ('delivered', 'cancelled') ORDER BY o.created_at;

-- 11. Overbooked nights in the next 60 days (caused by repair blocks or removed rooms)
SELECT t.name, a.night, a.free
FROM room_types t CROSS JOIN LATERAL room_type_availability(t.id, hotel_today(), hotel_today() + 60) a
WHERE a.free < 0 ORDER BY a.night, t.name;
```

</details>

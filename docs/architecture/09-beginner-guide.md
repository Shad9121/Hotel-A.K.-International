# 9. Beginner guide: database zero se

Isme aapko SQL likhna nahi hai. Bas samajhna hai ki system kaise chalta hai.

> Neeche ke naam, numbers aur prices **sirf samjhane ke liye banaye gaye** hain.

## Database kya hai?

Socho reception ka **register**, lekin computer mein, jo:

- lakhon lines mein se turant dhundh leta hai,
- do log ek saath likhein to gadbad nahi hone deta,
- galat entry (jaise ulti tareekh) lene se mana karta hai,
- bijli chali jaaye to bhi save hui entry nahi khota.

Excel se farak: Excel mein do log ek hi room likh sakte hain aur Excel chup rahega. Database mana kar dega.

## PostgreSQL kya hai?

Database chalane wala ek program. Free hai aur bade business use karte hain. Aapke computer par install hai. Humare project ka database `ak_international` hai aur app usse `ak_app` naam ke user se judti hai.

## Table, row, column

**Table** = register ka ek alag section. **Row** = ek line (ek record). **Column** = ek khaana (ek jaankari).

`rooms` table:

| id | room_number | floor | room_type_id |
|---|---|---|---|
| 1 | 101 | 1 | 1 |
| 2 | 102 | 1 | 1 |
| 3 | 201 | 2 | 2 |

`room_types` table:

| id | name | base_rate_paise |
|---|---|---|
| 1 | Deluxe | 200000 |
| 2 | Suite | 350000 |

(`200000` paise = ₹2000. Paise isliye taaki hisaab mein kabhi point ki gadbad na ho.)

## Primary key

Har row ki **pakki pehchaan**, jo kabhi do rows mein same nahi hoti. Yahan `id`. Room number badal bhi jaye to `id` wahi rehta hai, aur purani bookings sahi room se judi rehti hain.

## Foreign key

Ek column jo **doosri table** ki row ki taraf ishara karta hai. `rooms.room_type_id = 1` ka matlab "yeh room Deluxe type ka hai". Fayda:

- "Deluxe" ka naam ek hi jagah likha hai. Badlo to har jagah badla.
- Database `room_type_id = 99` lene se mana karega, kyunki aisa type hai hi nahi.
- Jis type ke rooms hain, use mitane nahi dega.

## Relationships

- **Ek se bahut:** ek type ke kai rooms.
- **Bahut se bahut:** ek room type mein kai facilities, aur ek facility kai types mein. Iske liye beech ki table `room_type_amenities`.
- **Ek se ek:** ek booked room ka zyada se zyada ek stay.

Poori tasveer: [04-relationships.md](04-relationships.md) aur [03-er-diagram.md](03-er-diagram.md).

**ER diagram** = tables ke dibbe aur unko jodne wali lines. Line ke ek sire par "ek", doosre par "bahut".

## Constraint: database ke apne niyam

| Niyam | Matlab |
|---|---|
| `NOT NULL` | Khaali nahi chhod sakte |
| `UNIQUE` | Do rows mein same nahi (room number) |
| `CHECK` | Shart (check-out, check-in ke baad ho) |
| Foreign key | Ishara sahi row par ho |
| Exclusion | Do rows ki tareekhein takraayein nahi (ek room, ek raat, ek guest) |

Code mein galti ho sakti hai. Database ke niyam aakhri suraksha hain.

## Index

Kitaab ke peeche wali index jaisa: poori kitaab palte bina seedha sahi page. Jaise booking number ya phone number se turant dhundhna. Har jagah nahi lagate, kyunki har nayi entry par index bhi update karni padti hai.

## Transaction

"Sab ya kuch nahi". Booking banate waqt guest + booking + raat ke prices + email ki line, chaaron saath save hote hain. Beech mein bijli jaaye to aadhi booking nahi bachti.

**Lock:** aakhri room do log ek saath maangein to database ek ko line mein rokta hai, jab tak pehle ka kaam poora na ho.

## API aur data ka safar

```mermaid
flowchart LR
    A["Frontend<br/>(browser mein jo dikhta hai)"] -->|request| B["Backend<br/>(Express server)"]
    B -->|sawal| C[("Database")]
    C -->|jawab| B
    B -->|page ya data| A
```

- **Frontend:** screen aur buttons.
- **Backend:** dimaag. Niyam, jaanch, hisaab.
- **Database:** yaad-daasht.
- **API:** frontend aur backend ke beech ke darwaze. Restaurant ka waiter socho: aap (frontend) order dete ho, waiter (API) kitchen (backend) tak le jaata hai, aur kitchen store-room (database) se saaman leti hai. Aap seedhe store-room mein nahi jaate.

### Humare system mein: "room khaali hai?"

1. Aap website par 10 se 12 January chunte ho.
2. Browser poochhta hai: `GET /api/v1/availability?checkIn=2027-01-10&checkOut=2027-01-12&adults=2`
3. Server tareekh jaanchta hai.
4. Database har raat ke liye ginta hai: total rooms − booked − repair wale.
5. Server jawab bhejta hai: "Deluxe: 2 khaali, ₹4000 (2 raat)".
6. Browser dikha deta hai.

## ORM aur migration

- **ORM (Drizzle):** translator. Hum JavaScript mein likhte hain, woh database ki bhasha (SQL) banata hai.
- **Migration:** database ke structure mein badlav ki numbered parchi, taaki aapke laptop aur live server par database ek jaisa bane.

## Backup

Database ki copy, kisi doosri jagah. Copy tabhi bharose ki hai jab use wapas la kar (restore) dekha ho.

## Khud sochiye (chaaho to)

1. Menu mein dish ka price badla. Pichhle mahine ke order ka bill badlega?
2. Guest checkout kar gaya. Uske phone par QR wala page ab kya dikhayega?
3. `rooms` mein `room_type_name` likh dete, `room_type_id` ki jagah, to kya dikkat hoti?

<details>
<summary>Jawab</summary>

1. Nahi. Order mein us waqt ka price copy hota hai.
2. Kuch nahi, login khatam. Database checkout ke saath hi use band kar deta hai.
3. Naam badalne par har room mein badalna padta, aur spelling ki ek galti se ek "naya type" ban jaata.

</details>

## Agla seekhne ka kadam

Har feature banate waqt us feature ki 2-3 tables asli data ke saath dikhaunga. Pehli baar Admin login wale feature mein `staff_users` aur `roles` se.

# Restaurant Menu aur Room Food Ordering

Website par `/restaurant` page: sab log menu dekh sakte hain, aur sirf hotel mein ruka hua guest apne room se order kar sakta hai.

## 1. Rozana kaise use karein

**Menu banana** (Admin > Restaurant)

1. **Add a dish**: photo, naam, price (poore rupaye), Veg ya Non-veg, description aur categories bharein, phir **Save dish**.
2. **Available**: aaj bana sakte hain ya nahi. Band karne par dish menu mein dikhti hai lekin order nahi hoti.
3. **Shown**: website par dikhani hai ya nahi.
4. **Delete**: purane orders waise hi rehte hain.
5. **Categories**: jodein ya naam badlein. Jis category mein dish ho, wo delete nahi hoti.

**Guest ko PIN dena**

1. Bookings mein **Check in** dabate hi 6 digit ka **Food PIN** banta hai.
2. Guest ko batayein ya **Send on WhatsApp** dabayein.
3. PIN booking ki line mein dikhta rehta hai. Jo guest pehle se checked in hai, uske liye **Make food PIN** dabayein.
4. Check out karte hi PIN band ho jaata hai.

**Order sambhalna** (Admin > Food Orders)

Naya order aane par page khud bataata hai (har 10 second). Order ko aage badhayein:

`Pending → Accepted → Preparing → Ready → Out for Delivery → Delivered`

Pending order **Reject** ho sakta hai. Delivered se pehle kabhi bhi **Cancel** ho sakta hai. Status peechhe nahi jaata.

**Bill:** Bookings mein Amount ke neeche Food ka total aata hai (rejected aur cancelled order chhodkar). Check out par ye paisa lena hai.

## 2. Guest ko kaisa dikhega

Menu kholta hai, **Add to cart**, **Order to my room**, PIN likhta hai. Room number apne aap aata hai. **Place order** ke baad status wahin dikhta hai.

## 3. Database samjhiye

**Table** ek register ka panna hai. **Row** uski ek line. Do tables ko jodne wala number **foreign key** kehlata hai (jaise order par likha booking number).

| Table | Kya rakhti hai |
|---|---|
| `restaurant_categories` | Breakfast, Lunch, Dinner, Snacks, Beverages, Desserts |
| `restaurant_dishes` | Har dish: naam, price, veg, available, shown |
| `restaurant_dish_categories` | Kaun si dish kis category mein hai |
| `restaurant_dish_images` | Dish ki photo (alag, taaki menu jaldi khule) |
| `guest_pins` | Kis booking ka PIN (padhne layak number nahi, locked) |
| `guest_sessions` | PIN sahi dalne par phone ko mila pass |
| `food_orders` | Order: booking, guest, room, total, status |
| `food_order_items` | Order ki har dish: naam, us waqt ka price, kitni |
| `food_order_history` | Status kab-kab badla |

```
bookings ──< guest_pins ──< guest_sessions
bookings ──< food_orders ──< food_order_items >── restaurant_dishes >──< restaurant_categories
                        └──< food_order_history
```

`──<` matlab "ek ke kai": ek booking ke kai orders. Dish aur category "kai ke kai" hain, isliye beech mein `restaurant_dish_categories` table hai.

Order mein dish ka naam aur price **copy** karke likha jaata hai. Isliye aaj price badalne se purane bill nahi badalte.

Purani kisi table mein koi badlaav nahi hua aur koi data hataya nahi gaya (file: `db/migrations/008_restaurant.sql`).

## 4. Suraksha

- Phone sirf batata hai kaun si dish aur kitni. Price, total aur room server khud nikalta hai.
- PIN galat 5 baar (ek jagah se) ya 100 baar (sab milakar) hone par 15 minute rok.
- Order sirf tab, jab booking **checked in** ho aur check-out ki tareekh nikli na ho. Guest aage rukta hai to booking **Edit** karke tareekh badhayein.
- Button do baar dabne se do order nahi bante.
- Ek booking ke ek saath 5 se zyada Pending order nahi. Ek dish ek order mein 20 tak.

## 5. Migration

```
npm run migrate
```

Jawab `Applied: ...` ya `Database is already up to date.` hona chahiye. Aapke computer par ye chal chuki hai.

## 6. PIN_SECRET (naya environment variable)

Ek lambi random chaabi, jisse server PIN ko lock karta hai. `.env` file mein rehti hai, GitHub par kabhi nahi jaati. Aapke computer ke `.env` mein ye jud chuki hai.

Naye server ke liye nayi banayein:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

- Ye na ho (ya 32 akshar se chhoti ho) to website chalti hai, sirf food ordering band rehti hai.
- Ise badalne par purane PIN kaam nahi karte: har checked-in guest ke liye **Make food PIN** dobara dabayein.

## 7. Live karna

`admin-panel` par push karne se live website **nahi** badalti. Live karne ke steps [maintenance.md](maintenance.md) ke section 7 mein hain. Restaurant ke liye usme ye baatein jodein:

1. Pehle Neon par `npm run migrate` (step B), uske baad hi merge.
2. Hostinger ke Environment variables mein `DATABASE_URL`, `NODE_ENV=production` aur `TRUST_PROXY=1` ke saath `PIN_SECRET` bhi daalein. `TRUST_PROXY` ke bina sab guest ek hi jagah se aaye lagenge aur PIN ki rok sab par lag jaayegi.
3. Live hone ke baad Admin > Restaurant mein dishes daalein (live menu shuru mein khaali hota hai), phir ek test order karke Delivered tak le jaayein.

## 8. Testing (25-12-2026)

| Kya check hua | Nateeja |
|---|---|
| Restaurant ke 24 automatic tests | PASS |
| Poora test suite, purane features samet (116 tests) | PASS |
| Asli browser (Chrome) mein dish + photo, check-in PIN, cart, PIN, order, admin alert, accept, price change, phone size | PASS |
| Asli phone par | NOT TESTED |
| WhatsApp message bhejna | NOT TESTED |
| Live Hostinger aur Neon | NOT TESTED (abhi deploy nahi hua) |

## 9. Jo abhi nahi hai

- Online payment (paisa check-out par).
- GST ka hisaab. Price par "+ taxes" likha aata hai, jaise room price par.
- Guest khud order cancel nahi kar sakta; reception karta hai.
- Kitchen ya staff ke alag login.
- Bookings ke Excel download mein food ka total.
- Bina ruke hue (bahar ke) logon ke orders.

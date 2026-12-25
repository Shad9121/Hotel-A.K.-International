# Maintenance Management

Admin panel ke **Maintenance** section mein hotel ki kharabi likhi jaati hai, kisi ko kaam diya jaata hai, aur poora record hamesha rehta hai. Sirf owner (admin login) ise khol sakta hai. Staff aur outside technician ka koi login nahi hai.

## 1. Rozana kaise use karein

1. **+ New query**: title, description, category, location, room (agar ho), priority, date. Chaahein to photo/PDF, andaazan kharcha, notes aur apne fields.
2. **Assign to**: Hotel staff (Attendance ke Staff page wale log) ya Outside technician (naam aur phone zaroori).
3. Record kholkar right side mein **Status** badlein: Pending, In Progress, Completed.
4. Completed chunne par remarks aur asli kharcha likhein. Date aur time apne aap save hote hain.
5. **All records** mein search aur filter, **Reports** mein mahine ka hisaab, Excel download aur Print.

Baatein jo dhyaan rakhni hain:

- **Close this room** tick karne par room tab tak **Closed** rehta hai jab tak uska har aisa kaam Completed na ho. Iske baad woh **Cleaning** ho jaata hai. Pehle se hui bookings cancel nahi hotin; unhe Bookings page par **Edit** se doosre room mein shift karein.
- Monthly cost mein sirf woh **asli kharcha** ginta hai jo Completed karte waqt likha gaya, usi mahine mein jismein kaam poora hua.
- Har record par 5 tak files. Photo apne aap chhoti ho jaati hai; PDF 3 MB tak. Remove ki hui file wapas nahi aati (history mein uska naam rehta hai).
- Record delete karne ka button jaan-boojhkar nahi hai, taaki history bani rahe.
- Email, reminder ya overdue alert abhi nahi hain.

## 2. Database samjhiye

Database ko ek register ki almari samjhiye. **Table** ek register hai, **row** uski ek line. Har row ka ek **id** number hota hai, aur doosre register mein wahi number likhkar dono ko joda jaata hai (ise **foreign key** kehte hain).

| Table | Ismein kya rehta hai |
|---|---|
| `maintenance` | Har kharabi ki ek line: title, room, priority, status, dates, kharcha, remarks |
| `maintenance_categories` | Electrical, Plumbing waghera. 12 pehle se bhare hue; aap aur jod sakte hain |
| `maintenance_technicians` | Bahar ke technicians: naam, phone, company |
| `maintenance_assignments` | Kaun sa kaam kisko diya, kab diya, kab hataya |
| `maintenance_files` | Photos aur PDF |
| `maintenance_history` | Har badlaav, date aur time ke saath |

Jod aise hain:

```
maintenance_categories ──< maintenance >── rooms
                              │
                              ├──< maintenance_assignments >── staff  ya  maintenance_technicians
                              ├──< maintenance_files
                              └──< maintenance_history
```

(`──<` matlab "ek ke kai": ek category ke kai queries.)

Database khud bhi galat data rokta hai:

- Status sirf teen mein se ek, priority sirf chaar mein se ek.
- Completed record par completion time hona hi chahiye, baaki par nahi.
- Ek record par ek waqt mein ek hi assignment chalu.
- Jis room, category, staff ya technician ka record hai, woh delete nahi ho sakta.

**Index** (kitaab ke peeche wali soochi jaisa) status, category, date aur room par hai, taaki search tez rahe.

Purani kisi table mein koi badlaav nahi hua aur koi data hataya nahi gaya. Sirf nayi tables bani hain (file: `db/migrations/008_maintenance.sql`).

## 3. Migration (database mein tables banana)

**Migration** matlab ek file jismein database ke badlaav likhe hain. Har file ek hi baar chalti hai.

```
npm run migrate
```

Jawab `Applied: ...` ya `Database is already up to date.` hona chahiye. Aapke computer ke database par ye chal chuki hai.

## 4. Apne computer par test karna

1. `npm run dev`, phir http://localhost:1000/admin kholein aur login karein.
2. Maintenance > + New query. Koi room chunkar "Close this room" tick karein.
3. Rooms page par dekhein ki room **Closed** hai.
4. Record ko In Progress, phir Completed karein. Room **Cleaning** ho jaana chahiye.
5. All records mein `MNT-0001` search karein. Reports mein is mahine ka kharcha dekhein.

Automatic tests: `npm test`. Ye sirf `_test` wale database ko khaali karta hai, aapke asli data ko nahi.

## 5. Testing report (25-12-2026)

| Kya check hua | Nateeja |
|---|---|
| Maintenance ke 16 automatic tests: login ke bina band, galat input, assign, status, room close, files, search, reports, Excel, typed script ka text hi rehna | PASS |
| Poora `npm test`, purane features samet | PASS |
| Asli browser (Chrome) mein 36 checks: form, photo chhoti hona, status, reassign, file remove, search, reports, category, phone size (390px), console errors | PASS |
| Asli phone par | NOT TESTED |
| Print ka kaagaz | NOT TESTED |
| Live Hostinger aur Neon | NOT TESTED (abhi deploy nahi hua) |
| Database band hone par (error page) | NOT TESTED |

## 6. Git commands

Kaam `admin-panel` branch par hai. Aage ke badlaav ke liye:

```
git checkout admin-panel
git status
git add <file ka naam>
git commit -m "Kya badla"
git push origin admin-panel
```

`.env` file kabhi add na karein. `admin-panel` par push karne se live website nahi badalti.

## 7. Hostinger par live karna (bilkul shuru se)

**Dhyaan:** Hostinger `main` branch se live hota hai. `main` mein abhi admin panel hai hi nahi, isliye pehli baar merge karne par sirf Maintenance nahi, **poora admin panel aur online booking** live ho jaayega. Ye tabhi karein jab aap iske liye tayyar hon.

**Environment variable** ek setting hai jo code se bahar, server par likhi jaati hai, taaki password GitHub par na jaaye.

### A. Online database (Neon)

1. neon.tech par login karein aur hotel wala project kholein.
2. **Connect** dabayein, **Connection pooling band** karke "direct" link copy karein. Is link mein password hota hai: ise chat, email ya screenshot mein kabhi na daalein. Agar pehle kabhi share hua ho to Neon mein password reset karein.

### B. Online database mein tables banana (apne computer se)

Project folder mein PowerShell kholkar:

```
$env:DATABASE_URL = Read-Host "Neon link paste karein"
npm run migrate
npm run admin-password
Remove-Item Env:DATABASE_URL
```

`Read-Host` se link command history mein save nahi hota. `npm run admin-password` live admin ka username aur password banata hai (kam se kam 10 characters, local wale se alag rakhein).

Agar `ENOTFOUND` ya `EREFUSED` aaye, to aapka network Neon ka naam nahi pehchaan raha: Windows Settings > Network & internet > apna Wi-Fi ya Ethernet > DNS server assignment > Edit > Manual > IPv4 on > Preferred `8.8.8.8`, Alternate `1.1.1.1`. Phir dobara chalayein.

### C. Hostinger mein settings

hPanel > apni website > Node.js app ke **Environment variables** (menu ke naam thode alag ho sakte hain):

| Naam | Value |
|---|---|
| `DATABASE_URL` | Neon wala link |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` |

Start command `npm start` rehta hai. Restaurant wala kaam alag chal raha hai; use merge karte waqt uski apni settings bhi lag sakti hain.

### D. Live karna

GitHub website par: **Pull requests > New pull request**, base `main`, compare `admin-panel` > **Create pull request** > **Merge**. Hostinger apne aap deploy shuru karega. Deployment log mein `database connected` dikhna chahiye.

Kuch bigde to GitHub par us merged pull request mein **Revert** dabakar use merge karein; purani website wapas aa jaayegi. Nayi tables database mein padi rehti hain, unse koi nuksaan nahi.

## 8. Live hone ke baad check list

- [ ] `https://aapka-domain/health` par `{"status":"ok"}`
- [ ] Home page, Gallery aur Contact pehle jaise chal rahe hain
- [ ] `/admin` par login hota hai; logout ke baad `/admin/maintenance` login page par bhejta hai
- [ ] Rooms aur Staff jode (live database shuru mein khaali hota hai)
- [ ] Ek asli maintenance query banayi, photo lagayi, Completed ki
- [ ] Phone se Maintenance page khola
- [ ] Reports ka Excel download khula
- [ ] Neon console mein storage usage dekha (photos database mein rehti hain, free plan ki limit hoti hai)

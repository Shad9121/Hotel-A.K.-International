# Hotel-A.K.-International
A complete full stack web app for Hotel AK international with admin panel , dashboard &amp; payment integration

## Admin panel (rooms and bookings)

Needs PostgreSQL on your computer.

1. `npm install`
2. `npm run setup` (asks for the PostgreSQL password, then for your new admin login)
3. `npm run dev` (restarts by itself when the code changes) and open http://localhost:1000/admin

Other commands: `npm run admin-password` (new password), `npm run migrate` (apply new database changes), `npm test`.

## Changing a booking

**Edit** next to a booking changes its dates, room and guest details, for bookings that are booked or checked in. The same room type keeps the agreed rate; another type takes that room's usual price, for all nights of the stay. A checked-in guest's arrival day is fixed, and a room they leave is marked Cleaning.

## Maintenance

Under **Maintenance** in the admin panel: record what is broken, assign it to a staff member or an outside technician, move it through Pending, In Progress and Completed, and see monthly reports and cost. A room can be closed until its work is done. Setup, database tables and going live are explained in [docs/maintenance.md](docs/maintenance.md).

## Restaurant and food ordering

`/restaurant` shows the menu from the database. A checked-in guest orders to the room with the PIN made at check-in; the order appears under **Food Orders** and the menu is kept under **Restaurant** in the admin panel. Ordering needs `PIN_SECRET` in `.env`. Use, database tables and going live are explained in [docs/restaurant.md](docs/restaurant.md).

## Dashboard graphs

The admin Dashboard shows rooms booked, booking amount and staff present for 7 days, 30 days or 12 months.

## Room prices

Set one price per night for each room type at the top of the admin **Rooms** page. The home page and booking pages show it as "+ taxes"; an empty price shows "To be confirmed". Each booking keeps the price it was made with.

## Staff attendance

Under **Attendance** in the admin panel: add staff, mark each day as Present, Half day, Leave or Absent, and see a monthly report that downloads for Excel. A person who leaves is marked as left, not deleted, so old records stay.

## Online booking

Guests book at `/book` (the home page booking bar leads there). A booking is confirmed at once and appears in the admin panel.
Add the hotel's rooms in the admin panel first: only those can be booked. Without a database, `/book` sends visitors to the contact form.

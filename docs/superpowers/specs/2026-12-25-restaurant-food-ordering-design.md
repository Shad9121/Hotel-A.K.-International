# Restaurant menu and room food ordering – design

## Intent
Guests who have checked in order food to their room from the website. The owner manages dishes and orders in the admin panel, with no code changes.

## Decided by the owner
- Food is added to the room bill and paid at check-out.
- A room gets one PIN when the guest is checked in. Reception can see it again during the stay.
- A dish can be in several categories.
- Screens: `design-previews/restaurant-menu.html` and `restaurant-admin.html`.

## Not in scope
Online payment, GST calculation (the admin's price is what is charged), ordering by visitors who are not staying, guest-side cancellation, kitchen or staff logins.

## Built on what exists
Express, EJS, `pg`, the owner login and same-origin check, `db/migrate.js`, photos stored in the database (as Gallery does), the 10 second check in `public/js/admin.js`. No new packages.

## Pages
- `/restaurant`: menu from the database, category filters, veg filter, cart kept in the browser, PIN step, review, confirm, order status.
- `/admin/restaurant`: dishes and categories.
- `/admin/food-orders`: new, in progress, and all orders with filters.
- Bookings list: PIN, "Send on WhatsApp" and food total for checked-in guests.

## Database (migration `008_restaurant.sql`, adds only)
| Table | Holds |
|---|---|
| `restaurant_categories` | name, order. Starts with the six categories the owner named |
| `restaurant_dishes` | name, description, price in whole rupees, veg, available, shown, removed date |
| `restaurant_dish_categories` | which dish is in which category |
| `restaurant_dish_images` | the photo, one per dish |
| `guest_pins` | one per booking: PIN fingerprint, locked copy of the PIN, revoked date |
| `guest_sessions` | the pass given to a browser after a correct PIN |
| `food_orders` | booking, guest name, room number, total, status, duplicate-send key |
| `food_order_items` | dish name, unit price and quantity as they were when ordered |
| `food_order_history` | every status change with its time |

A dish that was ordered is never erased: deleting it only hides it. Orders cannot be deleted through the app.

## Rules
- The browser sends only dish ids, quantities and a duplicate-send key. Room, booking, names and prices come from the database.
- If a price changed after the guest saw it, the guest is asked to confirm again.
- Ordering needs: booking `checked_in`, today not after its check-out date, PIN not revoked. Checked on every request.
- PIN: 6 random digits, unique among active ones. Looked up by HMAC and stored encrypted (AES-256-GCM) with a new secret, `PIN_SECRET`. Check-out revokes it and its sessions.
- Guessing limits: 5 wrong PINs per address per 15 minutes, and 100 wrong in total per 15 minutes.
- Status moves only forward: Pending → Accepted → Preparing → Ready → Out for Delivery → Delivered. Pending can be Rejected. Any unfinished order can be Cancelled. Rejected and Cancelled are not billed.
- Photos: resized in the browser, JPEG only, at most 1 MB, checked on the server.

## Approaches considered
- Updates: polling every 10 seconds (chosen, matches the panel) or a live connection (more moving parts on Hostinger).
- PIN storage: plain text (simplest, readable in a leak), hash only (cannot be shown again), encrypted plus fingerprint (chosen).
- Menu page: rendered by the server with a small script for the cart (chosen) or a separate front-end framework (new packages).

## Testing
Automated tests on the local `_test` database for the owner's 17 workflow steps plus bad input, guessing limits, double submit and another room's orders; then the pages in a real browser on desktop and mobile.

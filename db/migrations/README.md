# Database changes

Each change is one SQL file in this folder. `npm run migrate` applies the new ones in name order.

- The files are written by Drizzle from `src/db/schema`, and numbered `0000_name.sql`, `0001_name.sql`, ...
  - Table change: edit the schema, then `npm run db:generate -- --name what_changed`
  - Triggers or data: `npm run db:generate -- --custom --name what_changed`, then write the SQL in the new file
- Read the new file before running it. `meta/` is Drizzle's own notebook: keep it, do not edit it.
- Never edit or rename a file that has already run. Add a new file instead.
- Do not write `BEGIN` or `COMMIT` inside a file: each file already runs in its own transaction.
- Do not use `drizzle-kit push` or `drizzle-kit migrate`: only `npm run migrate` changes the database.

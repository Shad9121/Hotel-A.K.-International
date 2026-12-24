# Hotel-A.K.-International
A complete full stack web app for Hotel AK international with admin panel , dashboard &amp; payment integration

## Database setup (once)

1. Install PostgreSQL, then open its console (change `19` to your version):

   ```powershell
   & "C:\Program Files\PostgreSQL\19\bin\psql.exe" -U postgres -h localhost
   ```

2. Create the app's user and database, one line at a time:

   ```
   CREATE ROLE ak_app LOGIN;
   \password ak_app
   CREATE DATABASE ak_international OWNER ak_app;
   \q
   ```

3. Copy `.env.example` to `.env` and put your password in `DATABASE_URL`.

## Run

```
npm install
npm run migrate
npm run create-admin
npm start
```

`create-admin` is needed once: it makes your Super Admin login. The staff panel is at `/admin`
(see [docs/staff-management.md](docs/staff-management.md)).

`npm test` needs the database too. It works in a temporary schema and removes it afterwards.

// drizzle-kit only writes SQL files from the schema. `npm run migrate` is what applies them.
const { defineConfig } = require("drizzle-kit");

module.exports = defineConfig({
    dialect: "postgresql",
    schema: "./src/db/schema/*.js",
    out: "./db/migrations",
});

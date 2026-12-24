const { drizzle } = require("drizzle-orm/node-postgres");
const { pool } = require("../../db/pool");

// Drizzle queries run on the one shared connection pool. null when there is no database
module.exports = pool ? drizzle(pool) : null;

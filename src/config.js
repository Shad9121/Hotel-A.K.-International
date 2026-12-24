// Settings read from the environment (.env). Load dotenv before requiring this file
const isProduction = process.env.NODE_ENV === "production";

module.exports = {
    isProduction,
    // Signs the login cookie. `npm run create-admin` writes one into .env if it is missing
    sessionSecret: process.env.SESSION_SECRET || "",
    // Behind a hosting company's proxy set TRUST_PROXY=1, so the visitor's real address and HTTPS are seen
    trustProxy: Number(process.env.TRUST_PROXY) || 0,
    // Wrong login attempts allowed from one address in 15 minutes
    loginLimit: Number(process.env.LOGIN_RATE_LIMIT) || 20,
};

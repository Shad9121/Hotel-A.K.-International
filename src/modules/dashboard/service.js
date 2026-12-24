const { sql } = require("drizzle-orm");

// Real counts from the database. Room and booking figures will join these when those modules exist
async function staffSummary(db) {
    const { rows: [summary] } = await db.execute(sql`
        select
            count(*)::int as total,
            count(*) filter (where is_active)::int as active,
            count(*) filter (where is_active and locked_until > now())::int as locked,
            count(*) filter (where is_active and must_change_password)::int as "firstLoginPending",
            (select count(*)::int from departments where is_active) as departments
        from staff_users`);
    return summary;
}

module.exports = { staffSummary };

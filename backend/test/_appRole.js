// test/_appRole.js — make sure the non-superuser role the app connects as in
// database tests exists and can use every table.
//
// node --test runs test files in parallel, and several of them prepare this
// same role. Concurrent GRANTs on the same objects make Postgres fail with
// "tuple concurrently updated", so this helper does nothing when the role is
// already fully set up, and retries when it loses a race.
'use strict';

const APP_ROLE_PASSWORD = 'asos_app_test_pw';

const isReady = async (fixtures) => {
  const rows = await fixtures.$queryRawUnsafe(`
    SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'asos_app') AS "exists",
           (SELECT count(*)::int FROM pg_tables t
             WHERE t.schemaname = 'public'
               AND NOT (
                 SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'asos_app')
                    AND has_table_privilege('asos_app', format('%I.%I', t.schemaname, t.tablename), 'SELECT, INSERT, UPDATE, DELETE')
               )) AS "missing"
  `);
  return rows[0].exists && rows[0].missing === 0;
};

const setUp = async (fixtures) => {
  await fixtures.$executeRawUnsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'asos_app') THEN
        CREATE ROLE asos_app LOGIN PASSWORD '${APP_ROLE_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
      END IF;
    END $$;
  `);
  await fixtures.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO asos_app');
  await fixtures.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO asos_app');
  await fixtures.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO asos_app');
};

const ensureAppRole = async (fixtures) => {
  let lastError;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      if (await isReady(fixtures)) return;
      await setUp(fixtures);
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 100 + Math.floor(Math.random() * 300)));
    }
  }
  throw lastError;
};

module.exports = { ensureAppRole, APP_ROLE_PASSWORD };

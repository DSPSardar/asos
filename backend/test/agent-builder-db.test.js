// test/agent-builder-db.test.js
//
// The Agent Builder foundation against a real Postgres: the five tables from
// the *_agent_builder migration, their row-level security, the immutability
// of agent_versions, the seeded templates, and the HTTP surface that guards
// tenant.settings.agentBuilderEnabled.
//
// Same harness rules as rls-isolation.test.js: fixtures use the owner
// connection under the system scope; the application client connects as the
// non-superuser asos_app role, because a superuser bypasses RLS and would
// make every isolation assertion pass vacuously.
//
// Requires a disposable Postgres with migrations applied.
// Run: DATABASE_URL=postgresql://... node --test test/agent-builder-db.test.js
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required — point it at a disposable test Postgres.');
  process.exit(1);
}
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-chars-long';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-at-least-32-chars';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'z'.repeat(64);
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'sk-test';
process.env.PORT = '0';

const ADMIN_URL = process.env.DATABASE_URL;
const appUrl = new URL(ADMIN_URL);
appUrl.username = 'asos_app';
appUrl.password = 'asos_app_test_pw';
process.env.DATABASE_URL = appUrl.toString();

const { PrismaClient } = require('@prisma/client');
const fixtures = new PrismaClient({
  datasources: { db: { url: ADMIN_URL + (ADMIN_URL.includes('?') ? '&' : '?') + 'connection_limit=1' } },
});

const prisma = require('../src/config/database');
const { requestContext } = require('../src/middleware/requestContext.middleware');
const { TEMPLATES, JOB_DESCRIPTION_PARTS } = require('../src/modules/agent-builder/agentTemplates.data');

const DSP = '87bfa1b0-1774-4278-b630-d30836cf4183';

// `async () => fn()` is load-bearing — see rls-isolation.test.js.
const asTenant = (tenantId, fn) => requestContext.run({ requestId: 'ab-test', tenantId }, async () => fn());
const asSystem = (fn) => requestContext.run({ requestId: 'ab-test', rlsScope: 'system' }, async () => fn());
const asNobody = (fn) => fn();

const JD = { role: 'r', goal: 'g', audience: 'a', tone: 't', steps: ['s'], rules: ['r'], examples: [] };

let server, port;
let tenantA, tenantB, adminA, agentUserA, superadmin;
let agentA, agentB, versionA, versionB;

const bearer = (user) => 'Bearer ' + jwt.sign(
  { userId: user.id, sub: user.id, tenantId: user.tenantId, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: '1h' }
);

const request = (method, path, token, body) => new Promise((resolve) => {
  const payload = body ? JSON.stringify(body) : null;
  const req = http.request({
    host: '127.0.0.1', port, method, path: '/api/v1' + path,
    headers: {
      ...(token ? { Authorization: token } : {}),
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
    },
  }, (res) => {
    let raw = '';
    res.on('data', (c) => { raw += c; });
    res.on('end', () => {
      let json = null;
      try { json = JSON.parse(raw); } catch { /* non-JSON response */ }
      resolve({ status: res.statusCode, body: json, raw });
    });
  });
  req.on('error', (e) => resolve({ status: 0, body: null, raw: e.message }));
  if (payload) req.write(payload);
  req.end();
});

const storedSettings = async (tenantId) =>
  (await fixtures.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } })).settings;

before(async () => {
  await fixtures.$executeRawUnsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'asos_app') THEN
        CREATE ROLE asos_app LOGIN PASSWORD 'asos_app_test_pw' NOSUPERUSER NOBYPASSRLS;
      END IF;
    END $$;
  `);
  await fixtures.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO asos_app`);
  await fixtures.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO asos_app`);
  await fixtures.$executeRawUnsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO asos_app`);
  await fixtures.$executeRaw`SELECT set_config('app.rls_scope', 'system', FALSE)`;

  const app = require('../src/app');
  const instance = typeof app === 'function' ? app() : app;
  server = instance.listen(0);
  await new Promise((r) => server.once('listening', r));
  port = server.address().port;

  const stamp = Date.now();
  tenantA = await fixtures.tenant.create({ data: { slug: `ab-a-${stamp}`, name: 'AB A', status: 'ACTIVE', settings: { adminPhone: 'kept' } } });
  tenantB = await fixtures.tenant.create({ data: { slug: `ab-b-${stamp}`, name: 'AB B', status: 'ACTIVE' } });

  adminA = await fixtures.user.create({ data: { tenantId: tenantA.id, email: `ab-admin-${stamp}@test.local`, passwordHash: 'x', fullName: 'A Admin', role: 'TENANT_ADMIN' } });
  agentUserA = await fixtures.user.create({ data: { tenantId: tenantA.id, email: `ab-agent-${stamp}@test.local`, passwordHash: 'x', fullName: 'A Agent', role: 'AGENT' } });
  superadmin = await fixtures.user.create({ data: { email: `ab-super-${stamp}@test.local`, passwordHash: 'x', fullName: 'Operator', role: 'SUPERADMIN' } });

  agentA = await fixtures.agent.create({ data: { tenantId: tenantA.id, name: 'A agent', templateKey: 'sales' } });
  agentB = await fixtures.agent.create({ data: { tenantId: tenantB.id, name: 'B SECRET agent', templateKey: 'support' } });
  versionA = await fixtures.agentVersion.create({ data: { tenantId: tenantA.id, agentId: agentA.id, number: 1, jobDescription: JD, compiledPrompt: 'A PROMPT' } });
  versionB = await fixtures.agentVersion.create({ data: { tenantId: tenantB.id, agentId: agentB.id, number: 1, jobDescription: JD, compiledPrompt: 'B SECRET PROMPT' } });
  await fixtures.agentTestCase.create({ data: { tenantId: tenantB.id, agentId: agentB.id, question: 'B SECRET question' } });
  await fixtures.agentTestRun.create({ data: { tenantId: tenantB.id, versionId: versionB.id, passed: 1, failed: 0 } });
});

after(async () => {
  server?.close();
  await fixtures.$disconnect();
  await prisma.$disconnect();
  // The app keeps Redis handles open — see tenant-isolation.test.js.
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

// ── Schema defaults ──────────────────────────────────────────────────

test('a new agent starts as DRAFT with no live version', () => {
  assert.equal(agentA.status, 'DRAFT');
  assert.equal(agentA.liveVersionId, null);
});

test('the migration is additive and enables the flag for nobody', () => {
  // Checked on the SQL itself: the test database is reused across runs, so
  // row counts cannot show what the migration did.
  const sql = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261128000000_agent_builder/migration.sql'), 'utf8')
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(sql, /agentBuilderEnabled/);
  assert.doesNotMatch(sql, new RegExp(DSP, 'i'));
  assert.doesNotMatch(sql, /\bUPDATE\s+"/i, 'no existing rows are updated');
  assert.doesNotMatch(sql, /\bDROP\b/i, 'nothing is dropped');
  for (const stmt of sql.match(/\b(ALTER|CREATE) TABLE "[a-z_]+"/g)) {
    assert.match(stmt, /"agent(s|_[a-z_]+)"$/, `only builder tables are created or altered: ${stmt}`);
  }
});

// ── Seeded templates ─────────────────────────────────────────────────

test('the four templates are seeded and match agentTemplates.data.js exactly', async () => {
  const rows = await asTenant(tenantA.id, () => prisma.agentTemplate.findMany({ orderBy: { key: 'asc' } }));
  assert.deepEqual(rows.map((r) => r.key), ['booking', 'order-taking', 'sales', 'support']);
  for (const row of rows) {
    const source = TEMPLATES.find((t) => t.key === row.key);
    assert.equal(row.name, source.name);
    assert.equal(row.category, source.category);
    assert.deepEqual(row.jobDescription, source.jobDescription);
    assert.deepEqual(row.sampleTests, source.sampleTests);
  }
});

test('every template has the seven job-description parts and ten starter tests', () => {
  assert.deepEqual(TEMPLATES.map((t) => t.name), ['Sales', 'Support', 'Booking', 'Order-Taking']);
  for (const tpl of TEMPLATES) {
    assert.deepEqual(Object.keys(tpl.jobDescription), JOB_DESCRIPTION_PARTS, tpl.key);
    for (const part of ['role', 'goal', 'audience', 'tone']) assert.ok(tpl.jobDescription[part].trim(), `${tpl.key}.${part}`);
    for (const part of ['steps', 'rules', 'examples']) assert.ok(tpl.jobDescription[part].length > 0, `${tpl.key}.${part}`);
    assert.equal(tpl.sampleTests.length, 10, tpl.key);
    for (const tc of tpl.sampleTests) {
      assert.ok(tc.question.trim());
      assert.ok(Array.isArray(tc.mustInclude) && Array.isArray(tc.mustNotInclude));
      assert.equal(typeof tc.expectHandoff, 'boolean');
    }
    assert.ok(tpl.sampleTests.some((tc) => tc.expectHandoff), `${tpl.key} has a handoff case`);
  }
});

test('templates are generic: no DSP wording, no payment details', () => {
  const text = JSON.stringify(TEMPLATES);
  for (const banned of [/zara/i, /\bDSP\b/, /sardar/i, /mastery/i, /digital services program/i, /\bPKR\b/, /\bIBAN\s*[:#]?\s*[A-Z]{2}\d/, /\d{9,}/]) {
    assert.doesNotMatch(text, banned);
  }
});

test('templates are readable by any tenant but writable by none', async () => {
  assert.equal(await asTenant(tenantB.id, () => prisma.agentTemplate.count()), 4);
  assert.equal(await asNobody(() => prisma.agentTemplate.count()), 4);

  await assert.rejects(asTenant(tenantA.id, () => prisma.agentTemplate.create({
    data: { key: 'rogue', name: 'Rogue', category: 'x', jobDescription: JD },
  })), /row-level security/);
  const upd = await asTenant(tenantA.id, () => prisma.agentTemplate.updateMany({ data: { name: 'HACKED' } }));
  assert.equal(upd.count, 0);
  const del = await asTenant(tenantA.id, () => prisma.agentTemplate.deleteMany({}));
  assert.equal(del.count, 0);
  assert.equal(await fixtures.agentTemplate.count({ where: { name: 'HACKED' } }), 0);
  assert.equal(await fixtures.agentTemplate.count(), 4);
});

// ── Tenant isolation on the four tenant-owned tables ─────────────────

test('a tenant only sees its own agents, versions, test cases and test runs', async () => {
  const seen = await asTenant(tenantA.id, async () => ({
    agents: await prisma.agent.findMany(),
    versions: await prisma.agentVersion.findMany(),
    cases: await prisma.agentTestCase.count(),
    runs: await prisma.agentTestRun.count(),
    bAgent: await prisma.agent.findUnique({ where: { id: agentB.id } }),
    bVersion: await prisma.agentVersion.findUnique({ where: { id: versionB.id } }),
  }));
  assert.deepEqual(seen.agents.map((a) => a.id), [agentA.id]);
  assert.deepEqual(seen.versions.map((v) => v.id), [versionA.id]);
  assert.equal(seen.cases, 0);
  assert.equal(seen.runs, 0);
  assert.equal(seen.bAgent, null);
  assert.equal(seen.bVersion, null);
});

test('no tenant context sees nothing; system scope sees both tenants', async () => {
  assert.equal(await asNobody(() => prisma.agent.count()), 0);
  assert.equal(await asNobody(() => prisma.agentVersion.count()), 0);
  const ids = (await asSystem(() => prisma.agent.findMany({ where: { id: { in: [agentA.id, agentB.id] } } }))).map((a) => a.id);
  assert.deepEqual(ids.sort(), [agentA.id, agentB.id].sort());
});

test('a tenant cannot write rows for another tenant, or change another tenant\'s agent', async () => {
  await assert.rejects(asTenant(tenantA.id, () => prisma.agent.create({
    data: { tenantId: tenantB.id, name: 'planted' },
  })), /row-level security/);

  const upd = await asTenant(tenantA.id, () => prisma.agent.updateMany({ where: { id: agentB.id }, data: { name: 'HACKED', status: 'LIVE' } }));
  assert.equal(upd.count, 0);
  const del = await asTenant(tenantA.id, () => prisma.agent.deleteMany({ where: { id: agentB.id } }));
  assert.equal(del.count, 0);
  const still = await fixtures.agent.findUnique({ where: { id: agentB.id } });
  assert.equal(still.name, 'B SECRET agent');
  assert.equal(still.status, 'DRAFT');
});

test('child rows cannot be attached to another tenant\'s agent or version', async () => {
  // Row claims tenant A (passes RLS) but points at tenant B's parent: the
  // (id, tenant_id) foreign key refuses it.
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentVersion.create({
    data: { tenantId: tenantA.id, agentId: agentB.id, number: 99, jobDescription: JD, compiledPrompt: 'x' },
  })), /Foreign key constraint/i);
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentTestCase.create({
    data: { tenantId: tenantA.id, agentId: agentB.id, question: 'x' },
  })), /Foreign key constraint/i);
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentTestRun.create({
    data: { tenantId: tenantA.id, versionId: versionB.id },
  })), /Foreign key constraint/i);
});

// ── agent_versions immutability ──────────────────────────────────────

test('a version cannot be updated or deleted, by its tenant or by the system scope', async () => {
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentVersion.update({
    where: { id: versionA.id }, data: { compiledPrompt: 'CHANGED' },
  })), /immutable/);
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentVersion.delete({ where: { id: versionA.id } })), /immutable/);
  await assert.rejects(asSystem(() => prisma.agentVersion.updateMany({
    where: { id: versionA.id }, data: { note: 'CHANGED' },
  })), /immutable/);
  await assert.rejects(fixtures.agentVersion.delete({ where: { id: versionA.id } }), /immutable/);

  const still = await fixtures.agentVersion.findUnique({ where: { id: versionA.id } });
  assert.equal(still.compiledPrompt, 'A PROMPT');
  assert.equal(still.note, null);
});

test('version numbers are unique per agent', async () => {
  await assert.rejects(asTenant(tenantA.id, () => prisma.agentVersion.create({
    data: { tenantId: tenantA.id, agentId: agentA.id, number: 1, jobDescription: JD, compiledPrompt: 'dup' },
  })), /Unique constraint/i);
});

test('an agent can point at its live version, and deleting the agent removes its versions', async () => {
  const stamp = Date.now();
  const t = await fixtures.tenant.create({ data: { slug: `ab-del-${stamp}`, name: 'AB Del', status: 'ACTIVE' } });
  const agent = await fixtures.agent.create({ data: { tenantId: t.id, name: 'temp' } });
  const v1 = await fixtures.agentVersion.create({ data: { tenantId: t.id, agentId: agent.id, number: 1, jobDescription: JD, compiledPrompt: 'v1' } });
  await fixtures.agentTestRun.create({ data: { tenantId: t.id, versionId: v1.id } });
  await fixtures.agentTestCase.create({ data: { tenantId: t.id, agentId: agent.id, question: 'q' } });

  const live = await asTenant(t.id, () => prisma.agent.update({ where: { id: agent.id }, data: { liveVersionId: v1.id, status: 'LIVE' } }));
  assert.equal(live.liveVersionId, v1.id);

  // Deleting the tenant cascades through every builder table (versions go
  // via the foreign-key cascade, the one path the trigger allows).
  await fixtures.tenant.delete({ where: { id: t.id } });
  assert.equal(await fixtures.agent.count({ where: { tenantId: t.id } }), 0);
  assert.equal(await fixtures.agentVersion.count({ where: { tenantId: t.id } }), 0);
  assert.equal(await fixtures.agentTestCase.count({ where: { tenantId: t.id } }), 0);
  assert.equal(await fixtures.agentTestRun.count({ where: { tenantId: t.id } }), 0);
});

// ── The flag over HTTP ───────────────────────────────────────────────

test('a tenant admin cannot enable the flag through PUT /settings', async () => {
  const res = await request('PUT', '/settings', bearer(adminA), { settings: { agentBuilderEnabled: true, alertEmail: 'ops@test.local' } });
  assert.equal(res.status, 200, res.raw);
  assert.equal('agentBuilderEnabled' in (res.body?.data?.settings || {}), false);
  assert.deepEqual(await storedSettings(tenantA.id), { adminPhone: 'kept', alertEmail: 'ops@test.local' });
});

test('only SUPERADMIN can reach the flag route', async () => {
  for (const user of [adminA, agentUserA]) {
    const res = await request('PUT', `/admin/tenants/${tenantA.id}/agent-builder`, bearer(user), { enabled: true });
    assert.equal(res.status, 403, res.raw);
  }
  const anon = await request('PUT', `/admin/tenants/${tenantA.id}/agent-builder`, null, { enabled: true });
  assert.equal(anon.status, 401);
  assert.equal('agentBuilderEnabled' in (await storedSettings(tenantA.id)), false);
});

test('SUPERADMIN can enable and disable the flag for an ordinary tenant', async () => {
  const on = await request('PUT', `/admin/tenants/${tenantA.id}/agent-builder`, bearer(superadmin), { enabled: true });
  assert.equal(on.status, 200, on.raw);
  assert.deepEqual(on.body.data, { id: tenantA.id, agentBuilderEnabled: true });
  assert.equal((await storedSettings(tenantA.id)).agentBuilderEnabled, true);
  assert.equal((await storedSettings(tenantA.id)).adminPhone, 'kept');
  assert.equal('agentBuilderEnabled' in (await storedSettings(tenantB.id)), false, 'other tenants untouched');

  const bad = await request('PUT', `/admin/tenants/${tenantA.id}/agent-builder`, bearer(superadmin), { enabled: 'yes' });
  assert.equal(bad.status, 422, bad.raw);

  const off = await request('PUT', `/admin/tenants/${tenantA.id}/agent-builder`, bearer(superadmin), { enabled: false });
  assert.equal(off.status, 200, off.raw);
  assert.equal((await storedSettings(tenantA.id)).agentBuilderEnabled, false);
});

test('even SUPERADMIN cannot set the flag for the DSP tenant', async () => {
  for (const enabled of [true, false]) {
    const res = await request('PUT', `/admin/tenants/${DSP}/agent-builder`, bearer(superadmin), { enabled });
    assert.equal(res.status, 403, res.raw);
  }
  const upper = await request('PUT', `/admin/tenants/${DSP.toUpperCase()}/agent-builder`, bearer(superadmin), { enabled: true });
  assert.equal(upper.status, 403, upper.raw);
});

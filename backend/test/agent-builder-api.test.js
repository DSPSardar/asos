// test/agent-builder-api.test.js
//
// The Agent Builder HTTP surface against a real Postgres (app connecting as
// the non-superuser asos_app role, so RLS is live):
//   - every route answers 404 while the tenant's flag is off,
//   - TENANT_ADMIN can do everything, AGENT can only read,
//   - one tenant can never reach another tenant's agents.
//
// The model client is stubbed; nothing here calls a real model or WhatsApp.
//
// Requires a disposable Postgres with migrations applied, and Redis.
// Run: DATABASE_URL=postgresql://... node --test test/agent-builder-api.test.js
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('module');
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

// ── Stubbed model client (installed before the app loads) ────────────
const model = { calls: [], closer: null, qualifier: null };
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'openai') {
    return class FakeOpenAI {
      chat = { completions: { create: async (args) => {
        model.calls.push(args);
        const isQualifier = /QUALIFIER AGENT/.test(args.messages[0].content);
        const content = isQualifier
          ? (model.qualifier || { lead_status: 'WARM', score: 6, intent: 'medium', problem_summary: 'p', next_action: 'continue_qualifying', is_enrollment_confirmed: false, sentiment: 'NEUTRAL', signal_type: 'PRICING' })
          : (model.closer || { reply_message: 'Happy to help with that.', closing_type: 'soft', urgency_trigger: '', knowledge_gap: '', send_payment_details: false });
        return { choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 } };
      } } };
    };
  }
  return originalLoad.apply(this, arguments);
};

const { PrismaClient } = require('@prisma/client');
const { ensureAppRole } = require('./_appRole');
const fixtures = new PrismaClient({
  datasources: { db: { url: ADMIN_URL + (ADMIN_URL.includes('?') ? '&' : '?') + 'connection_limit=1' } },
});
const { TEMPLATES } = require('../src/modules/agent-builder/agentTemplates.data');
const SALES = TEMPLATES.find((t) => t.key === 'sales').jobDescription;

let server, port;
let tenantOn, tenantOff, tenantOther;
let admin, agentUser, offAdmin, otherAdmin, superadmin;
const state = {};

const bearer = (user) => 'Bearer ' + jwt.sign(
  { userId: user.id, sub: user.id, tenantId: user.tenantId, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: '1h' }
);

const request = (method, path, user, body) => new Promise((resolve) => {
  const payload = body ? JSON.stringify(body) : null;
  const req = http.request({
    host: '127.0.0.1', port, method, path: '/api/v1' + path,
    headers: {
      ...(user ? { Authorization: bearer(user) } : {}),
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
    },
  }, (res) => {
    let raw = '';
    res.on('data', (c) => { raw += c; });
    res.on('end', () => {
      let json = null;
      try { json = JSON.parse(raw); } catch { /* non-JSON response */ }
      resolve({ status: res.statusCode, body: json, data: json?.data, raw });
    });
  });
  req.on('error', (e) => resolve({ status: 0, body: null, raw: e.message }));
  if (payload) req.write(payload);
  req.end();
});

const rowCounts = async (tenantId) => ({
  contacts: await fixtures.contact.count({ where: { tenantId } }),
  leads: await fixtures.lead.count({ where: { tenantId } }),
  conversations: await fixtures.conversation.count({ where: { tenantId } }),
  messages: await fixtures.message.count({ where: { tenantId } }),
  activities: await fixtures.activity.count({ where: { tenantId } }),
  aiAgentLogs: await fixtures.aiAgentLog.count({ where: { tenantId } }),
});

before(async () => {
  await ensureAppRole(fixtures);
  await fixtures.$executeRaw`SELECT set_config('app.rls_scope', 'system', FALSE)`;

  const app = require('../src/app');
  Module._load = originalLoad;
  const instance = typeof app === 'function' ? app() : app;
  server = instance.listen(0);
  await new Promise((r) => server.once('listening', r));
  port = server.address().port;

  const stamp = Date.now();
  const mk = (slug, settings) => fixtures.tenant.create({ data: { slug: `${slug}-${stamp}`, name: slug, status: 'ACTIVE', plan: 'FREE', settings } });
  tenantOn = await mk('ab-api-on', { agentBuilderEnabled: true });
  tenantOff = await mk('ab-api-off', {});
  tenantOther = await mk('ab-api-other', { agentBuilderEnabled: true });
  for (const t of [tenantOn, tenantOff, tenantOther]) {
    await fixtures.subscription.create({ data: { tenantId: t.id, plan: 'FREE', aiTokensLimit: 100000n } });
    await fixtures.aiConfig.create({ data: { tenantId: t.id, systemPrompt: 'LEGACY PROMPT' } });
  }

  const mkUser = (tenantId, role, tag) => fixtures.user.create({
    data: { tenantId, email: `ab-api-${tag}-${stamp}@test.local`, passwordHash: 'x', fullName: tag, role },
  });
  admin = await mkUser(tenantOn.id, 'TENANT_ADMIN', 'admin');
  agentUser = await mkUser(tenantOn.id, 'AGENT', 'agent');
  offAdmin = await mkUser(tenantOff.id, 'TENANT_ADMIN', 'off');
  otherAdmin = await mkUser(tenantOther.id, 'TENANT_ADMIN', 'other');
  superadmin = await mkUser(null, 'SUPERADMIN', 'super');
});

after(async () => {
  server?.close();
  await require('../src/workers/agentTest.worker').stop().catch(() => {});
  await fixtures.$disconnect();
  // The app keeps Redis handles open — see tenant-isolation.test.js.
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

// ── Step 2: agents and versions ──────────────────────────────────────

test('flag off → every agent route is 404, for the tenant admin and for SUPERADMIN', async () => {
  const id = '00000000-0000-0000-0000-000000000000';
  const routes = [
    ['GET', '/agents/access'], ['GET', '/agents/templates'], ['GET', '/agents'],
    ['POST', '/agents', { name: 'x', templateKey: 'sales' }],
    ['GET', `/agents/${id}`], ['PATCH', `/agents/${id}`, { name: 'x' }], ['DELETE', `/agents/${id}`],
    ['GET', `/agents/${id}/versions`], ['POST', `/agents/${id}/versions`, { jobDescription: SALES }],
    ['GET', `/agents/${id}/versions/latest`],
  ];
  for (const user of [offAdmin, superadmin]) {
    for (const [method, path, body] of routes) {
      const res = await request(method, path, user, body);
      assert.equal(res.status, 404, `${user.role} ${method} ${path} → ${res.status}`);
    }
  }
  assert.equal(await fixtures.agent.count({ where: { tenantId: tenantOff.id } }), 0);
  assert.equal((await request('GET', '/agents', null)).status, 401);
});

test('flag on → access reports the role, and the four templates are listed', async () => {
  const a = await request('GET', '/agents/access', admin);
  assert.deepEqual(a.data, { enabled: true, canEdit: true, canPublish: true });
  const b = await request('GET', '/agents/access', agentUser);
  assert.deepEqual(b.data, { enabled: true, canEdit: false, canPublish: false });

  const t = await request('GET', '/agents/templates', agentUser);
  assert.equal(t.status, 200);
  assert.deepEqual(t.data.map((x) => x.name).sort(), ['Booking', 'Order-Taking', 'Sales', 'Support']);
});

test('admin builds a Sales agent from the template and saves a new version', async () => {
  const created = await request('POST', '/agents', admin, { name: 'Shop assistant', templateKey: 'sales' });
  assert.equal(created.status, 201, created.raw);
  assert.equal(created.data.status, 'DRAFT');
  assert.equal(created.data.latestVersion.number, 1);
  state.agentId = created.data.id;

  const v1 = await request('GET', `/agents/${state.agentId}/versions/latest`, admin);
  assert.equal(v1.status, 200);
  assert.ok(v1.data.compiledPrompt.includes('YOUR ROLE'));
  state.v1 = v1.data.id;

  const saved = await request('POST', `/agents/${state.agentId}/versions`, admin, {
    jobDescription: { ...SALES, tone: 'Short and cheerful.' },
    productContext: 'We sell handmade candles. Small 500, large 900.',
    note: 'Added prices',
  });
  assert.equal(saved.status, 201, saved.raw);
  assert.equal(saved.data.number, 2);
  assert.ok(saved.data.compiledPrompt.includes('Short and cheerful.'));
  state.v2 = saved.data.id;

  const versions = await request('GET', `/agents/${state.agentId}/versions`, agentUser);
  assert.deepEqual(versions.data.map((v) => v.number), [2, 1]);
  assert.equal(await fixtures.agentTestCase.count({ where: { agentId: state.agentId } }), 10);
});

test('bank details in a save are refused with 422 and nothing is stored', async () => {
  const res = await request('POST', `/agents/${state.agentId}/versions`, admin, {
    jobDescription: SALES, productContext: 'Pay to IBAN PK36SCBL0000001123456702',
  });
  assert.equal(res.status, 422, res.raw);
  assert.equal(await fixtures.agentVersion.count({ where: { agentId: state.agentId } }), 2);
});

test('AGENT can read but cannot create, save, rename or delete', async () => {
  assert.equal((await request('GET', '/agents', agentUser)).status, 200);
  assert.equal((await request('GET', `/agents/${state.agentId}`, agentUser)).status, 200);
  assert.equal((await request('GET', `/agents/${state.agentId}/versions/${state.v1}`, agentUser)).status, 200);

  assert.equal((await request('POST', '/agents', agentUser, { name: 'x', templateKey: 'sales' })).status, 403);
  assert.equal((await request('POST', `/agents/${state.agentId}/versions`, agentUser, { jobDescription: SALES })).status, 403);
  assert.equal((await request('PATCH', `/agents/${state.agentId}`, agentUser, { name: 'x' })).status, 403);
  assert.equal((await request('DELETE', `/agents/${state.agentId}`, agentUser)).status, 403);
  assert.equal((await fixtures.agent.findUnique({ where: { id: state.agentId } })).name, 'Shop assistant');
});

test('another tenant with the flag on cannot see or change this agent', async () => {
  assert.deepEqual((await request('GET', '/agents', otherAdmin)).data, []);
  assert.equal((await request('GET', `/agents/${state.agentId}`, otherAdmin)).status, 404);
  assert.equal((await request('GET', `/agents/${state.agentId}/versions`, otherAdmin)).status, 404);
  assert.equal((await request('POST', `/agents/${state.agentId}/versions`, otherAdmin, { jobDescription: SALES })).status, 404);
  assert.equal((await request('PATCH', `/agents/${state.agentId}`, otherAdmin, { name: 'Stolen' })).status, 404);
  assert.equal((await request('DELETE', `/agents/${state.agentId}`, otherAdmin)).status, 404);
  assert.equal(await fixtures.agentVersion.count({ where: { agentId: state.agentId } }), 2);
});

test('turning the flag off hides existing agents again', async () => {
  const off = await request('PUT', `/admin/tenants/${tenantOther.id}/agent-builder`, superadmin, { enabled: false });
  assert.equal(off.status, 200, off.raw);
  assert.equal((await request('GET', '/agents', otherAdmin)).status, 404);
  assert.equal((await request('GET', '/agents/access', otherAdmin)).status, 404);
  const on = await request('PUT', `/admin/tenants/${tenantOther.id}/agent-builder`, superadmin, { enabled: true });
  assert.equal(on.status, 200);
  assert.equal((await request('GET', '/agents', otherAdmin)).status, 200);
});

// ── Step 3: sandbox ──────────────────────────────────────────────────

test('sandbox: flag off → 404', async () => {
  const id = '00000000-0000-0000-0000-000000000000';
  for (const user of [offAdmin, superadmin]) {
    assert.equal((await request('POST', `/agents/${id}/sandbox`, user, { message: 'Hi' })).status, 404);
    assert.equal((await request('GET', '/agents/sandbox/usage', user)).status, 404);
  }
});

test('sandbox: admin and AGENT both get a reply with score, signal type and handoff flag', async () => {
  for (const user of [admin, agentUser]) {
    const res = await request('POST', `/agents/${state.agentId}/sandbox`, user, { message: 'Hi, what do you sell?' });
    assert.equal(res.status, 200, res.raw);
    assert.equal(res.data.reply, 'Happy to help with that.');
    assert.equal(res.data.score, 6);
    assert.equal(res.data.signalType, 'PRICING');
    assert.equal(res.data.handoff, false);
    assert.equal(res.data.version.number, 2);
  }
  const closerPrompt = model.calls.at(-1).messages[0].content;
  assert.ok(closerPrompt.includes('We sell handmade candles. Small 500, large 900.'));
  assert.ok(!closerPrompt.includes('LEGACY PROMPT'));
});

test('sandbox: creates no lead, contact, conversation or message rows; tokens are charged', async () => {
  const before = await rowCounts(tenantOn.id);
  const sub = await fixtures.subscription.findUnique({ where: { tenantId: tenantOn.id } });

  const res = await request('POST', `/agents/${state.agentId}/sandbox`, admin, {
    message: 'And delivery?', versionId: state.v1,
    thread: [{ sender: 'CONTACT', content: 'Hi' }, { sender: 'AI', content: 'Hello!' }],
  });
  assert.equal(res.status, 200, res.raw);
  assert.equal(res.data.version.number, 1);

  assert.deepEqual(await rowCounts(tenantOn.id), before);
  assert.deepEqual(before, { contacts: 0, leads: 0, conversations: 0, messages: 0, activities: 0, aiAgentLogs: 0 });
  const after = await fixtures.subscription.findUnique({ where: { tenantId: tenantOn.id } });
  assert.equal(after.aiTokensUsed - sub.aiTokensUsed, 2000n);

  const usage = await request('GET', '/agents/sandbox/usage', agentUser);
  assert.equal(usage.status, 200);
  assert.equal(usage.data.dailyCap, 10000);
  assert.equal(usage.data.usedToday, 6000);
});

test('sandbox: the daily cap returns 429; another tenant cannot use this agent', async () => {
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await request('POST', `/agents/${state.agentId}/sandbox`, admin, { message: `More ${i}` })).status, 200);
  }
  const capped = await request('POST', `/agents/${state.agentId}/sandbox`, admin, { message: 'Over the cap' });
  assert.equal(capped.status, 429, capped.raw);

  assert.equal((await request('POST', `/agents/${state.agentId}/sandbox`, otherAdmin, { message: 'Hi' })).status, 404);
  assert.equal((await request('POST', `/agents/${state.agentId}/sandbox`, admin, { message: '' })).status, 429, 'cap is checked first');
});

// ── Step 4: test sheet, queued on BullMQ ─────────────────────────────

const waitForRun = async (user, agentId, runId) => {
  for (let i = 0; i < 100; i += 1) {
    const res = await request('GET', `/agents/${agentId}/tests/runs/${runId}`, user);
    if (res.status === 200 && ['COMPLETED', 'FAILED'].includes(res.data.status)) return res.data;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('test run did not finish');
};

test('tests: flag off → 404 on every test-sheet route', async () => {
  const id = '00000000-0000-0000-0000-000000000000';
  for (const user of [offAdmin, superadmin]) {
    for (const [method, path, body] of [
      ['GET', `/agents/${id}/tests`], ['PUT', `/agents/${id}/tests`, { cases: [] }],
      ['POST', `/agents/${id}/tests/run`, {}], ['GET', `/agents/${id}/tests/runs`], ['GET', `/agents/${id}/tests/runs/${id}`],
    ]) {
      assert.equal((await request(method, path, user, body)).status, 404, `${user.role} ${method} ${path}`);
    }
  }
});

test('tests: AGENT can read the sheet but cannot edit or run it', async () => {
  const sheet = await request('GET', `/agents/${state.agentId}/tests`, agentUser);
  assert.equal(sheet.status, 200);
  assert.equal(sheet.data.length, 10);
  assert.equal(sheet.data[0].question, TEMPLATES.find((t) => t.key === 'sales').sampleTests[0].question);

  assert.equal((await request('PUT', `/agents/${state.agentId}/tests`, agentUser, { cases: [] })).status, 403);
  assert.equal((await request('POST', `/agents/${state.agentId}/tests/run`, agentUser, {})).status, 403);
  assert.equal((await request('GET', `/agents/${state.agentId}/tests`, otherAdmin)).status, 404);
});

test('tests: admin saves a sheet, queues a run on BullMQ, and the worker completes it under RLS', async () => {
  require('../src/workers/agentTest.worker').start();

  const saved = await request('PUT', `/agents/${state.agentId}/tests`, admin, { cases: [
    { question: 'What do you sell?', mustInclude: ['happy to help'], mustNotInclude: ['guarantee'] },
    { question: 'Is it in stock?', mustInclude: ['in stock today'] },
    { question: 'I want a refund, this is unacceptable', expectHandoff: true },
  ] });
  assert.equal(saved.status, 200, saved.raw);
  assert.equal(saved.data.length, 3);

  const before = await rowCounts(tenantOn.id);
  const queued = await request('POST', `/agents/${state.agentId}/tests/run`, admin, { versionId: state.v2 });
  assert.equal(queued.status, 202, queued.raw);
  assert.equal(queued.data.status, 'QUEUED');
  assert.equal(queued.data.total, 3);
  state.failingRunId = queued.data.id;

  const done = await waitForRun(agentUser, state.agentId, queued.data.id);
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual([done.passed, done.failed, done.versionNumber], [2, 1, 2]);
  assert.deepEqual(done.results.map((r) => r.passed), [true, false, true]);
  assert.deepEqual(done.results[1].missing, ['in stock today']);
  assert.equal(done.results[2].handoff, true);
  assert.deepEqual(await rowCounts(tenantOn.id), before, 'no lead/contact/message rows');

  const runs = await request('GET', `/agents/${state.agentId}/tests/runs`, admin);
  assert.equal(runs.data[0].id, queued.data.id);
  assert.equal((await request('GET', `/agents/${state.agentId}/tests/runs/${queued.data.id}`, otherAdmin)).status, 404);
});

// ── Step 5: publish and rollback ─────────────────────────────────────

test('publish: flag off → 404; AGENT → 403 on publish, rollback, pause and resume', async () => {
  const id = '00000000-0000-0000-0000-000000000000';
  for (const action of ['publish', 'rollback', 'pause', 'resume']) {
    assert.equal((await request('POST', `/agents/${id}/${action}`, offAdmin, { versionId: id })).status, 404, action);
    assert.equal((await request('POST', `/agents/${id}/${action}`, superadmin, { versionId: id })).status, 404, action);
    assert.equal((await request('POST', `/agents/${state.agentId}/${action}`, agentUser, { versionId: state.v2, override: true })).status, 403, action);
    assert.equal((await request('POST', `/agents/${state.agentId}/${action}`, otherAdmin, { versionId: state.v2, override: true })).status, 404, action);
  }
  assert.equal((await fixtures.agent.findUnique({ where: { id: state.agentId } })).status, 'DRAFT');
});

test('publish: blocked on the failing run, allowed with override, then rolled back to version 1', async () => {
  const blocked = await request('POST', `/agents/${state.agentId}/publish`, admin, { versionId: state.v2 });
  assert.equal(blocked.status, 409, blocked.raw);
  assert.match(blocked.body.message, /1 failing case/);
  assert.equal((await fixtures.agent.findUnique({ where: { id: state.agentId } })).liveVersionId, null);

  const forced = await request('POST', `/agents/${state.agentId}/publish`, admin, { versionId: state.v2, override: true });
  assert.equal(forced.status, 200, forced.raw);
  assert.deepEqual([forced.data.status, forced.data.liveVersion.number, forced.data.overridden], ['LIVE', 2, true]);

  assert.equal((await request('DELETE', `/agents/${state.agentId}`, admin)).status, 409, 'a live agent cannot be deleted');

  const back = await request('POST', `/agents/${state.agentId}/rollback`, admin, { versionId: state.v1 });
  assert.equal(back.status, 200, back.raw);
  assert.equal(back.data.liveVersion.number, 1);
  const row = await fixtures.agent.findUnique({ where: { id: state.agentId } });
  assert.deepEqual([row.status, row.liveVersionId], ['LIVE', state.v1]);

  assert.equal((await request('POST', `/agents/${state.agentId}/pause`, admin)).data.status, 'PAUSED');
  assert.equal((await request('POST', `/agents/${state.agentId}/resume`, admin)).data.status, 'LIVE');
});

test('publish: allowed without override once the latest run on that version passes', async () => {
  const saved = await request('PUT', `/agents/${state.agentId}/tests`, admin, { cases: [
    { question: 'What do you sell?', mustInclude: ['happy to help'] },
    { question: 'I want a refund, this is unacceptable', expectHandoff: true },
  ] });
  assert.equal(saved.status, 200);
  const queued = await request('POST', `/agents/${state.agentId}/tests/run`, admin, { versionId: state.v2 });
  assert.equal(queued.status, 202, queued.raw);
  const done = await waitForRun(admin, state.agentId, queued.data.id);
  assert.deepEqual([done.status, done.failed], ['COMPLETED', 0]);

  const ok = await request('POST', `/agents/${state.agentId}/publish`, admin, { versionId: state.v2 });
  assert.equal(ok.status, 200, ok.raw);
  assert.deepEqual([ok.data.liveVersion.number, ok.data.overridden], [2, false]);
});

// ── New sign-ups get the Agent Builder ───────────────────────────────

test('a newly registered account starts with the Agent Builder on; older accounts are unchanged', async () => {
  const stamp = Date.now();
  const email = `ab-signup-${stamp}@test.local`;
  const reg = await request('POST', '/auth/register', null, {
    tenantName: 'Signup Bakery', tenantSlug: `ab-signup-${stamp}`, email, password: 'a-long-test-password', fullName: 'New Owner',
  });
  assert.equal(reg.status, 201, reg.raw);

  const tenant = await fixtures.tenant.findUnique({ where: { slug: `ab-signup-${stamp}` } });
  assert.equal(tenant.settings.agentBuilderEnabled, true);
  assert.equal(tenant.status, 'PENDING_APPROVAL', 'approval is still required before sign-in');

  // Once approved, the builder is there without any operator switch.
  await fixtures.tenant.update({ where: { id: tenant.id }, data: { status: 'TRIAL' } });
  const owner = await fixtures.user.findUnique({ where: { email } });
  const access = await request('GET', '/agents/access', owner);
  assert.deepEqual(access.data, { enabled: true, canEdit: true, canPublish: true });
  const created = await request('POST', '/agents', owner, { name: 'Order-taking agent', templateKey: 'order-taking' });
  assert.equal(created.status, 201, created.raw);

  // An account that existed before keeps whatever it had.
  assert.equal((await request('GET', '/agents/access', offAdmin)).status, 404);
});

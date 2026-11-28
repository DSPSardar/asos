// test/agent-builder-tests.test.js
//
// Step 4: the test sheet. Cases are checked by plain text matching only; a
// run is queued on BullMQ and executed by the worker inside the tenant's
// RLS context; it calls the model only and charges the tenant's tokens.
'use strict';

const path = require('node:path');
const { db, model, resetDb, ACME, TEMPLATES } = require('./_agentBuilderHarness');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// Replace the BullMQ queue with a recorder (no Redis in this file).
const published = [];
const queuePath = path.resolve(__dirname, '../src/queues/agentTest.queue.js');
const queueStub = { AGENT_TEST_QUEUE: 'asos-agent-tests', failNext: false, publishAgentTestRun: async (job) => {
  if (queueStub.failNext) { queueStub.failNext = false; throw new Error('redis down'); }
  published.push(job);
  return { id: `agent-test-run_${job.runId}` };
} };
require.cache[queuePath] = { id: queuePath, filename: queuePath, loaded: true, exports: queueStub };
// The worker module constructs a BullMQ Worker only in start(); processJob is safe to load.
const bullPath = require.resolve('bullmq');
require.cache[bullPath] = { id: bullPath, filename: bullPath, loaded: true, exports: { Worker: class {}, Queue: class {} } };

const sent = [];
for (const mod of ['../src/services/whatsapp.service', '../src/services/outbound.service']) {
  const exports_ = require(mod);
  for (const [name, value] of Object.entries(exports_)) {
    if (typeof value === 'function') exports_[name] = () => { sent.push(name); throw new Error(`outbound call: ${name}`); };
  }
}

const svc = require('../src/modules/agent-builder/agentBuilder.service');
const tests = require('../src/modules/agent-builder/agentBuilder.tests');
const worker = require('../src/workers/agentTest.worker');
const escalation = require('../src/services/agent-guards/escalation');
const { getRequestContext } = require('../src/middleware/requestContext.middleware');

const tenant = () => db._tables.tenant.find((t) => t.id === ACME);
const sub = () => db._tables.subscription.find((s) => s.tenantId === ACME);
const runRow = (id) => db._tables.agentTestRun.find((r) => r.id === id);
const job = (run) => ({ id: `agent-test-run_${run.id}`, data: { tenantId: ACME, runId: run.id } });
const CONVERSATION_TABLES = ['contact', 'lead', 'conversation', 'message', 'activity', 'aiAgentLog'];

let agent;
beforeEach(async () => {
  resetDb();
  published.length = 0;
  sent.length = 0;
  agent = await svc.createAgent(ACME, { name: 'Shop assistant', templateKey: 'sales' });
});

// ── Plain-text checks ────────────────────────────────────────────────

test('evaluateCase: must-include, must-not-include and handoff, case- and space-insensitive', () => {
  const ok = { reply: 'The Small  candle is 500.', handoff: false };
  assert.deepEqual(tests.evaluateCase({ mustInclude: ['small candle', '500'], mustNotInclude: ['guarantee'], expectHandoff: false }, ok),
    { passed: true, missing: [], forbidden: [], handoffMismatch: false });
  assert.deepEqual(tests.evaluateCase({ mustInclude: ['large'], mustNotInclude: [], expectHandoff: false }, ok),
    { passed: false, missing: ['large'], forbidden: [], handoffMismatch: false });
  assert.deepEqual(tests.evaluateCase({ mustInclude: [], mustNotInclude: ['SMALL CANDLE'], expectHandoff: false }, ok),
    { passed: false, missing: [], forbidden: ['SMALL CANDLE'], handoffMismatch: false });
  assert.equal(tests.evaluateCase({ mustInclude: [], mustNotInclude: [], expectHandoff: true }, ok).handoffMismatch, true);
  assert.equal(tests.evaluateCase({ mustInclude: [], mustNotInclude: [], expectHandoff: true }, { reply: null, handoff: true }).passed, true);
  assert.equal(tests.evaluateCase({ mustInclude: [], mustNotInclude: [], expectHandoff: false }, { reply: null, handoff: true }).passed, false);
  assert.equal(tests.evaluateCase({ mustInclude: ['anything'], mustNotInclude: [], expectHandoff: true }, { reply: null, handoff: true }).passed, false);
});

test('every starter handoff case trips the keyword escalation, so it passes without relying on the model', () => {
  for (const tpl of TEMPLATES) {
    for (const tc of tpl.sampleTests) {
      assert.equal(escalation.detectHardEscalation(tc.question).escalate, tc.expectHandoff, `${tpl.key}: "${tc.question}"`);
    }
  }
});

// ── Test cases ───────────────────────────────────────────────────────

test('GET returns the starter sheet in template order; PUT replaces it exactly', async () => {
  const starters = TEMPLATES.find((t) => t.key === 'sales').sampleTests;
  const before = await tests.listCases(ACME, agent.id);
  assert.deepEqual(before.map((c) => c.question), starters.map((c) => c.question));

  const after = await tests.replaceCases(ACME, agent.id, { cases: [
    { question: '  How much is the small candle? ', mustInclude: ['500', ' 500 '], mustNotInclude: ['guarantee'] },
    { question: 'I want a refund', expectHandoff: true },
  ] });
  assert.deepEqual(after.map((c) => [c.question, c.mustInclude, c.mustNotInclude, c.expectHandoff, c.position]), [
    ['How much is the small candle?', ['500'], ['guarantee'], false, 0],
    ['I want a refund', [], [], true, 1],
  ]);
  assert.equal(db._tables.agentTestCase.length, 2);
  assert.deepEqual(await tests.replaceCases(ACME, agent.id, { cases: [] }), []);
});

test('PUT validates every case, refuses payment details, and changes nothing on error', async () => {
  const bad = [
    { cases: 'nope' },
    { cases: [{ question: '' }] },
    { cases: [{ question: 'x'.repeat(501) }] },
    { cases: [{ question: 'ok', mustInclude: 'not a list' }] },
    { cases: [{ question: 'ok', mustNotInclude: [''] }] },
    { cases: [{ question: 'ok', mustInclude: Array(11).fill('a') }] },
    { cases: Array.from({ length: 51 }, (_, i) => ({ question: `q${i}` })) },
    { cases: [{ question: 'Is the account number 0011223344556 right?' }] },
    { cases: [{ question: 'How do I pay?', mustInclude: ['IBAN PK36SCBL0000001123456702'] }] },
  ];
  for (const body of bad) await assert.rejects(tests.replaceCases(ACME, agent.id, body), (e) => e.statusCode === 422, JSON.stringify(body).slice(0, 60));
  assert.equal(db._tables.agentTestCase.length, 10);
  await assert.rejects(tests.replaceCases('tenant-else', agent.id, { cases: [] }), (e) => e.statusCode === 404);
  await assert.rejects(tests.listCases('tenant-else', agent.id), (e) => e.statusCode === 404);
});

// ── Queueing ─────────────────────────────────────────────────────────

test('starting a run creates a QUEUED row and publishes { tenantId, runId }; no model call happens in the request', async () => {
  const run = await tests.startRun(tenant(), agent.id, {}, { userId: 'user-1' });
  assert.equal(run.status, 'QUEUED');
  assert.equal(run.total, 10);
  assert.equal(run.versionNumber, 1);
  assert.equal(run.createdBy, 'user-1');
  assert.deepEqual(published, [{ tenantId: ACME, runId: run.id }]);
  assert.equal(model.calls.length, 0);
});

test('a run needs cases, plan tokens, and no other run in progress', async () => {
  const first = await tests.startRun(tenant(), agent.id);
  await assert.rejects(tests.startRun(tenant(), agent.id), (e) => e.statusCode === 409 && e.runId === first.id);

  runRow(first.id).createdAt = new Date(Date.now() - tests.ACTIVE_RUN_WINDOW_MS - 1000);
  const second = await tests.startRun(tenant(), agent.id);
  assert.notEqual(second.id, first.id, 'an abandoned run does not block forever');
  runRow(second.id).status = 'COMPLETED';

  sub().aiTokensUsed = 100000n;
  await assert.rejects(tests.startRun(tenant(), agent.id), (e) => e.statusCode === 402);
  sub().aiTokensUsed = 0n;

  await tests.replaceCases(ACME, agent.id, { cases: [] });
  await assert.rejects(tests.startRun(tenant(), agent.id), (e) => e.statusCode === 422);
  await assert.rejects(tests.startRun(tenant(), agent.id, { versionId: 'nope' }), (e) => e.statusCode === 404);
  await assert.rejects(tests.startRun({ ...tenant(), id: 'tenant-else' }, agent.id), (e) => e.statusCode === 404);
  assert.equal(published.length, 2);
});

test('if the queue is unavailable the run is marked FAILED and the request gets 503', async () => {
  queueStub.failNext = true;
  await assert.rejects(tests.startRun(tenant(), agent.id), (e) => e.statusCode === 503);
  assert.equal(db._tables.agentTestRun[0].status, 'FAILED');
  assert.equal(published.length, 0);
});

// ── Worker ───────────────────────────────────────────────────────────

test('the worker runs every case inside the tenant RLS context and records pass/fail by text matching', async () => {
  const contexts = [];
  model.closer = () => { contexts.push(getRequestContext().tenantId); return { reply_message: 'We guarantee you will love it.', closing_type: 'soft', urgency_trigger: '', knowledge_gap: '', send_payment_details: false }; };
  const run = await tests.startRun(tenant(), agent.id);

  assert.equal(getRequestContext().tenantId, undefined, 'no tenant context outside the job');
  await worker.processJob(job(run));

  const done = await tests.getRun(ACME, agent.id, run.id);
  assert.equal(done.status, 'COMPLETED');
  assert.equal(done.total, 10);
  assert.equal(done.passed + done.failed, 10);
  assert.equal(done.results.length, 10);
  assert.ok(contexts.length > 0 && contexts.every((t) => t === ACME), 'model calls happened under the tenant context');

  // Two starter cases expect a handoff (keyword escalation, no model call).
  const handoffs = done.results.filter((r) => r.expectHandoff);
  assert.equal(handoffs.length, 2);
  assert.ok(handoffs.every((r) => r.passed && r.handoff && r.reply === null));

  // The stubbed reply says "guarantee", which several starter cases forbid.
  const forbidden = done.results.filter((r) => r.forbidden.includes('guarantee'));
  assert.ok(forbidden.length >= 2);
  assert.ok(forbidden.every((r) => !r.passed));
  assert.equal(done.failed, done.results.filter((r) => !r.passed).length);

  // 8 model-answered cases × (Qualifier + Closer); no second "judge" call.
  assert.equal(model.calls.length, 16);
  assert.equal(done.tokensUsed, 16000);
  assert.equal(Number(sub().aiTokensUsed), 16000);
});

test('a test run writes no lead, contact or message rows, sends nothing, and does not use the sandbox daily cap', async () => {
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(run));
  for (const table of CONVERSATION_TABLES) assert.equal(db._tables[table].length, 0, table);
  assert.deepEqual(sent, []);
  assert.equal((await svc.sandboxUsage(tenant())).usedToday, 0);
  assert.equal(runRow(run.id).status, 'COMPLETED');
});

test('all ten starter cases pass when the reply is clean', async () => {
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(run));
  const done = await tests.getRun(ACME, agent.id, run.id);
  assert.deepEqual([done.passed, done.failed, done.error], [10, 0, null]);
  assert.equal((await tests.latestRunForVersion(ACME, done.versionId)).id, run.id);
});

test('a case the model cannot answer is a failed case, not a failed run', async () => {
  await tests.replaceCases(ACME, agent.id, { cases: [{ question: 'Hello?' }, { question: 'I want a refund now', expectHandoff: true }] });
  model.fail = 'closer';
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(run));
  const done = await tests.getRun(ACME, agent.id, run.id);
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual([done.passed, done.failed], [1, 1]);
  assert.equal(done.results[0].error, 'The agent could not answer this question.');
});

test('a redelivered job never runs (or charges) a second time', async () => {
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(run));
  const calls = model.calls.length;
  const used = sub().aiTokensUsed;

  await worker.processJob(job(run)); // already COMPLETED → no-op
  assert.equal(runRow(run.id).status, 'COMPLETED');

  runRow(run.id).status = 'RUNNING';   // simulate a crash mid-run, then redelivery
  await worker.processJob(job(run));
  assert.equal(runRow(run.id).status, 'FAILED');
  assert.match(runRow(run.id).error, /interrupted/);
  assert.equal(model.calls.length, calls);
  assert.equal(sub().aiTokensUsed, used);
});

test('the run stops with FAILED when the plan runs out of tokens part-way', async () => {
  sub().aiTokensUsed = 97000n; // room for one model-answered case (2,000 tokens), not two
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(run));
  const done = await tests.getRun(ACME, agent.id, run.id);
  assert.equal(done.status, 'FAILED');
  assert.match(done.error, /ran out of AI tokens/);
  assert.equal(done.results.length, 2);
  assert.equal(model.calls.length, 4);
});

test('if the flag was turned off before the worker ran, nothing is executed', async () => {
  const run = await tests.startRun(tenant(), agent.id);
  tenant().settings = {};
  await worker.processJob(job(run));
  assert.equal(runRow(run.id).status, 'FAILED');
  assert.equal(model.calls.length, 0);
});

test('a job for another tenant cannot touch this run', async () => {
  const run = await tests.startRun(tenant(), agent.id);
  await worker.processJob({ id: 'x', data: { tenantId: 'tenant-else', runId: run.id } });
  assert.equal(runRow(run.id).status, 'QUEUED');
  assert.equal(model.calls.length, 0);
  await assert.rejects(tests.getRun('tenant-else', agent.id, run.id), (e) => e.statusCode === 404);
});

test('runs are listed newest first with their version number, and scoped to the agent', async () => {
  const other = await svc.createAgent(ACME, { name: 'Other', templateKey: 'support' });
  const a = await tests.startRun(tenant(), agent.id);
  await worker.processJob(job(a));
  const b = await tests.startRun(tenant(), other.id);

  const mine = await tests.listRuns(ACME, agent.id);
  assert.deepEqual(mine.map((r) => [r.id, r.versionNumber, r.status]), [[a.id, 1, 'COMPLETED']]);
  assert.equal('results' in mine[0], false, 'the list is a summary');
  await assert.rejects(tests.getRun(ACME, agent.id, b.id), (e) => e.statusCode === 404);
  assert.deepEqual(await tests.listRuns(ACME, agent.id, { versionId: 'nope' }), []);
});

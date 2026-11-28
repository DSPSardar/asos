// test/agent-builder-publish.test.js
//
// Step 5: publish is gated on the test sheet (or an explicit override),
// rollback points the agent at an earlier version, and resolveAgentPrompt is
// the single switch on the live path:
//   flag off            → the AiConfig prompt, byte-identical to before
//   flag on + published → the live version's compiled prompt + product context
'use strict';

const path = require('node:path');
const { db, model, resetDb, ACME, DSP, BUILDER_MODELS } = require('./_agentBuilderHarness');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const published = [];
const queuePath = path.resolve(__dirname, '../src/queues/agentTest.queue.js');
require.cache[queuePath] = { id: queuePath, filename: queuePath, loaded: true, exports: {
  AGENT_TEST_QUEUE: 'asos-agent-tests', publishAgentTestRun: async (job) => { published.push(job); },
} };

const claude = require('../src/services/claude.service');
const svc = require('../src/modules/agent-builder/agentBuilder.service');
const tests = require('../src/modules/agent-builder/agentBuilder.tests');
const pub = require('../src/modules/agent-builder/agentBuilder.publish');
const compile = require('../src/modules/agent-builder/agentBuilder.compile');
const { resolveAgentPrompt } = require('../src/modules/agent-builder/agentBuilder.resolve');
const { requestContext } = require('../src/middleware/requestContext.middleware');

const LEGACY = 'ACME LEGACY AICONFIG PROMPT';
const tenant = () => db._tables.tenant.find((t) => t.id === ACME);
const agentRow = (id) => db._tables.agent.find((a) => a.id === id);

// Count every query against the builder tables.
let builderQueries = [];
for (const name of BUILDER_MODELS) {
  const delegate = db[name];
  db[name] = new Proxy(delegate, { get(target, prop) {
    const value = target[prop];
    if (typeof value !== 'function') return value;
    return (...args) => { builderQueries.push(`${name}.${String(prop)}`); return value.apply(target, args); };
  } });
}

const runTests = async (agentId, versionId) => {
  const run = await tests.startRun(tenant(), agentId, { versionId });
  await requestContext.run({ requestId: 't', tenantId: ACME }, async () => tests.executeRun({ tenantId: ACME, runId: run.id }));
  return tests.getRun(ACME, agentId, run.id);
};

const inbound = (tenantId = ACME) => {
  model.calls.length = 0;
  return claude.processMessage({
    tenantId,
    lead: { id: `lead-${tenantId}`, tenantId, stage: 'QUALIFYING', aiScore: 50, scoreLabel: 'WARM', qualificationData: {} },
    contact: { id: `contact-${tenantId}`, name: 'Real Customer' },
    conversation: { id: `conv-${tenantId}` },
    newMessage: 'Hello, what do you offer?',
    messageHistory: [],
  });
};
const livePrompts = () => model.calls.map((c) => c.messages[0].content);

let agent, v1, v2;
beforeEach(async () => {
  resetDb();
  published.length = 0;
  agent = await svc.createAgent(ACME, { name: 'Shop assistant', templateKey: 'sales' });
  v1 = await svc.getVersion(ACME, agent.id, 'latest');
  v2 = await svc.createVersion(ACME, agent.id, {
    jobDescription: { ...v1.jobDescription, tone: 'VERSION-TWO-TONE.' }, productContext: 'Candles: small 500, large 900.',
  });
  builderQueries = [];
});

// ── Publish gate ─────────────────────────────────────────────────────

test('publish is blocked until the version has a passing test run', async () => {
  await assert.rejects(pub.publish(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 409 && e.code === 'TESTS_NOT_PASSING' && /not been tested/.test(e.message));
  assert.equal(agentRow(agent.id).status, 'DRAFT');
  assert.equal(agentRow(agent.id).liveVersionId, null);

  const run = await runTests(agent.id, v2.id);
  assert.deepEqual([run.status, run.failed], ['COMPLETED', 0]);

  const out = await pub.publish(ACME, agent.id, { versionId: v2.id }, { userId: 'admin-1' });
  assert.deepEqual([out.status, out.liveVersion.number, out.overridden], ['LIVE', 2, false]);
  assert.equal(agentRow(agent.id).liveVersionId, v2.id);
});

test('publish is blocked on a failing test, and allowed with override', async () => {
  model.closer = { ...model.closer, reply_message: 'We guarantee results!' }; // trips "must not include: guarantee"
  const run = await runTests(agent.id, v2.id);
  assert.ok(run.failed > 0);

  await assert.rejects(pub.publish(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 409 && /failing case/.test(e.message));
  for (const notTrue of [false, 'true', 1, null]) {
    await assert.rejects(pub.publish(ACME, agent.id, { versionId: v2.id, override: notTrue }), (e) => e.statusCode === 409);
  }
  assert.equal(agentRow(agent.id).status, 'DRAFT');

  const out = await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  assert.deepEqual([out.status, out.liveVersion.number, out.overridden], ['LIVE', 2, true]);
});

test('the gate looks at the latest run on that exact version', async () => {
  await runTests(agent.id, v1.id); // v1 passes — says nothing about v2
  await assert.rejects(pub.publish(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 409);

  await runTests(agent.id, v2.id); // v2 passes…
  model.closer = { ...model.closer, reply_message: 'We guarantee results!' };
  const failing = await runTests(agent.id, v2.id); // …then fails on a later run
  db._tables.agentTestRun.find((r) => r.id === failing.id).createdAt = new Date(Date.now() + 1000);
  await assert.rejects(pub.publish(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 409);

  model.closer = { ...model.closer, reply_message: 'Happy to help with that.' };
  const passing = await runTests(agent.id, v2.id);
  db._tables.agentTestRun.find((r) => r.id === passing.id).createdAt = new Date(Date.now() + 2000);
  assert.equal((await pub.publish(ACME, agent.id, { versionId: v2.id })).status, 'LIVE');
});

test('an unfinished, queued or empty run does not open the gate', () => {
  assert.match(pub.testGateReason(null), /not been tested/);
  assert.match(pub.testGateReason({ status: 'QUEUED', failed: 0, total: 3 }), /in progress/);
  assert.match(pub.testGateReason({ status: 'RUNNING', failed: 0, total: 3 }), /in progress/);
  assert.match(pub.testGateReason({ status: 'FAILED', failed: 0, total: 3 }), /did not finish/);
  assert.match(pub.testGateReason({ status: 'COMPLETED', failed: 0, total: 0 }), /no test cases/);
  assert.match(pub.testGateReason({ status: 'COMPLETED', failed: 1, total: 3 }), /1 failing case\./);
  assert.equal(pub.testGateReason({ status: 'COMPLETED', failed: 0, total: 3 }), null);
});

test('only one agent per tenant is live: publishing another pauses the first', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  const second = await svc.createAgent(ACME, { name: 'Second', templateKey: 'support' });
  await pub.publish(ACME, second.id, { versionId: 'latest', override: true });
  assert.equal(agentRow(agent.id).status, 'PAUSED');
  assert.equal(agentRow(second.id).status, 'LIVE');
});

test('publish, rollback, pause and resume are scoped to the tenant and the agent', async () => {
  const other = await svc.createAgent(ACME, { name: 'Other', templateKey: 'support' });
  const otherV1 = await svc.getVersion(ACME, other.id, 'latest');
  await assert.rejects(pub.publish(ACME, agent.id, { versionId: otherV1.id, override: true }), (e) => e.statusCode === 404);
  for (const call of [
    () => pub.publish('tenant-else', agent.id, { versionId: v2.id, override: true }),
    () => pub.rollback('tenant-else', agent.id, { versionId: v1.id }),
    () => pub.pause('tenant-else', agent.id),
    () => pub.resume('tenant-else', agent.id),
  ]) await assert.rejects(call(), (e) => e.statusCode === 404);
  assert.equal(agentRow(agent.id).status, 'DRAFT');
});

// ── Rollback, pause, resume ──────────────────────────────────────────

test('rollback points the agent at an earlier version only', async () => {
  await assert.rejects(pub.rollback(ACME, agent.id, { versionId: v1.id }), (e) => e.statusCode === 409, 'never published');
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });

  await assert.rejects(pub.rollback(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 422, 'same version');
  await assert.rejects(pub.rollback(ACME, agent.id, {}), (e) => e.statusCode === 422);
  await assert.rejects(pub.rollback(ACME, agent.id, { versionId: 'nope' }), (e) => e.statusCode === 404);

  const out = await pub.rollback(ACME, agent.id, { versionId: v1.id });
  assert.deepEqual([out.status, out.liveVersion.number], ['LIVE', 1]);
  await assert.rejects(pub.rollback(ACME, agent.id, { versionId: v2.id }), (e) => e.statusCode === 422, 'forward is a publish, not a rollback');
  assert.equal(db._tables.agentVersion.length, 2, 'rollback creates and changes no version');
});

test('pause and resume', async () => {
  await assert.rejects(pub.pause(ACME, agent.id), (e) => e.statusCode === 409);
  await assert.rejects(pub.resume(ACME, agent.id), (e) => e.statusCode === 409);
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  assert.equal((await pub.pause(ACME, agent.id)).status, 'PAUSED');
  assert.equal(agentRow(agent.id).liveVersionId, v2.id, 'the live version is remembered');
  assert.equal((await pub.resume(ACME, agent.id)).status, 'LIVE');
});

// ── resolveAgentPrompt ───────────────────────────────────────────────

test('resolveAgentPrompt: flag off, or nothing published → the AiConfig prompt', async () => {
  assert.deepEqual(await resolveAgentPrompt(ACME), { source: 'aiConfig', systemPrompt: LEGACY }, 'flag on, draft only');

  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  tenant().settings = {};
  builderQueries = [];
  assert.deepEqual(await resolveAgentPrompt(ACME), { source: 'aiConfig', systemPrompt: LEGACY }, 'flag off, even with a LIVE agent row');
  assert.deepEqual(builderQueries, [], 'flag off → no builder table is read');
});

test('resolveAgentPrompt: flag on + published → the live version\'s compiled prompt and product context', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  const r = await resolveAgentPrompt(ACME);
  assert.equal(r.source, 'agentBuilder');
  assert.equal(r.compiledPrompt, v2.compiledPrompt);
  assert.equal(r.productContext, 'Candles: small 500, large 900.');
  assert.equal(r.systemPrompt, compile.buildSystemPrompt(v2));
  assert.deepEqual([r.agentId, r.versionId, r.versionNumber], [agent.id, v2.id, 2]);
  assert.ok(!r.systemPrompt.includes(LEGACY));
});

test('resolveAgentPrompt: the DSP tenant is answered from its id alone — no tenant or builder query', async () => {
  db._tables.tenant.find((t) => t.id === DSP).settings = { agentBuilderEnabled: true }; // hand-edited
  db._tables.aiConfig.push({ tenantId: DSP, systemPrompt: 'DSP AICONFIG MARKER', handoffRules: {} });
  db._tables.agent.push({ id: 'rogue', tenantId: DSP, name: 'rogue', status: 'LIVE', liveVersionId: 'rogue-v' });
  db._tables.agentVersion.push({ id: 'rogue-v', tenantId: DSP, agentId: 'rogue', number: 1, compiledPrompt: 'ROGUE', productContext: '' });

  let tenantReads = 0;
  const original = db.tenant.findUnique;
  db.tenant.findUnique = (...a) => { tenantReads += 1; return original(...a); };
  builderQueries = [];
  try {
    assert.deepEqual(await resolveAgentPrompt(DSP), { source: 'aiConfig', systemPrompt: 'DSP AICONFIG MARKER' });
    assert.deepEqual(await resolveAgentPrompt(DSP, { aiConfig: { systemPrompt: 'passed in' } }), { source: 'aiConfig', systemPrompt: 'passed in' });
  } finally { db.tenant.findUnique = original; }
  assert.equal(tenantReads, 0);
  assert.deepEqual(builderQueries, []);
});

// ── The live path (claudeService.processMessage) ─────────────────────

test('flag off: replies are built from exactly the same prompts before and after builder data exists', async () => {
  tenant().settings = {};
  db._tables.agent.length = 0; db._tables.agentVersion.length = 0; db._tables.agentTestCase.length = 0;
  const before = await inbound();
  const promptsBefore = livePrompts();
  const inputsBefore = JSON.stringify(model.calls);

  // Same tenant, flag still off, but now with a published agent in the tables.
  tenant().settings = { agentBuilderEnabled: true };
  const a = await svc.createAgent(ACME, { name: 'A', templateKey: 'sales' });
  await pub.publish(ACME, a.id, { versionId: 'latest', override: true });
  tenant().settings = {};
  builderQueries = [];

  const after = await inbound();
  assert.deepEqual(livePrompts(), promptsBefore);
  assert.equal(JSON.stringify(model.calls), inputsBefore, 'every model request is byte-identical');
  assert.equal(after.reply, before.reply);
  assert.ok(promptsBefore.every((p) => p.includes(LEGACY)));
  assert.deepEqual(builderQueries, [], 'no builder table is read on the live path');
});

test('flag on but not published, or paused: the live path still uses AiConfig', async () => {
  await inbound();
  assert.ok(livePrompts().every((p) => p.includes(LEGACY)));

  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  await pub.pause(ACME, agent.id);
  await inbound();
  assert.ok(livePrompts().every((p) => p.includes(LEGACY) && !p.includes('VERSION-TWO-TONE.')));
});

test('after publish the next inbound message uses that version; after rollback, the earlier one', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  const first = await inbound();
  assert.equal(first.reply, 'Happy to help with that.');
  assert.equal(livePrompts().length, 2);
  for (const p of livePrompts()) {
    assert.ok(p.includes(compile.buildSystemPrompt(v2)), 'v2 prompt + product context');
    assert.ok(!p.includes(LEGACY), 'the legacy prompt is gone');
  }

  await pub.rollback(ACME, agent.id, { versionId: v1.id });
  await inbound();
  for (const p of livePrompts()) {
    assert.ok(p.includes(compile.buildSystemPrompt(v1)), 'v1 prompt');
    assert.ok(!p.includes('VERSION-TWO-TONE.') && !p.includes('Candles: small 500'), 'nothing of v2 remains');
    assert.ok(!p.includes(LEGACY));
  }
});

test('the live prompt is the same text the sandbox tested', async () => {
  await svc.sandboxTurn(tenant(), agent.id, { versionId: v2.id, message: 'Hi' });
  const sandboxBlock = compile.buildSystemPrompt(v2);
  assert.ok(model.calls.every((c) => c.messages[0].content.includes(sandboxBlock)));

  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  await inbound();
  assert.ok(livePrompts().every((p) => p.includes(sandboxBlock)));
});

test('payment details never ride along to the model on the builder path', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  await inbound();
  assert.doesNotMatch(JSON.stringify(model.calls), /0011223344556/);
});

test('flag on and the live version cannot be read: the turn fails (worker hands off) rather than answer from the old prompt', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  const original = db.agent.findFirst;
  db.agent.findFirst = async () => { throw new Error('db down'); };
  try {
    await assert.rejects(inbound(), /db down/);
    assert.equal(model.calls.length, 0);
  } finally { db.agent.findFirst = original; }
});

test('if the flag itself cannot be read, the live path behaves as before the builder existed', async () => {
  await pub.publish(ACME, agent.id, { versionId: v2.id, override: true });
  const original = db.tenant.findUnique;
  db.tenant.findUnique = async () => { throw new Error('db down'); };
  try {
    await inbound();
    assert.ok(livePrompts().every((p) => p.includes(LEGACY)));
  } finally { db.tenant.findUnique = original; }
});

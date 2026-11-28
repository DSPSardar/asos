// test/agent-builder-sandbox.test.js
//
// Step 3: the sandbox runs a chosen version through the model and reports
// the reply, score, signal type and whether a handoff would fire. It must
// never send a WhatsApp message and never write a lead, contact,
// conversation or message row. Tokens count against the tenant, and a daily
// cap applies (10,000 on FREE by default).
'use strict';

const { db, model, resetDb, ACME } = require('./_agentBuilderHarness');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Every outbound sender becomes a recording tripwire.
const sent = [];
for (const mod of ['../src/services/whatsapp.service', '../src/services/outbound.service']) {
  const exports_ = require(mod);
  for (const [name, value] of Object.entries(exports_)) {
    if (typeof value === 'function') {
      exports_[name] = (...args) => { sent.push(name); throw new Error(`outbound call from sandbox: ${name}(${args.length})`); };
    }
  }
}

const svc = require('../src/modules/agent-builder/agentBuilder.service');
const compile = require('../src/modules/agent-builder/agentBuilder.compile');
const { PAYMENT_DETAILS_PLACEHOLDER } = require('../src/utils/aiHistory');

const CONVERSATION_TABLES = ['contact', 'lead', 'leadStageHistory', 'conversation', 'message', 'activity', 'aiAgentLog', 'inboundMedia', 'automationRun'];
const tenant = () => db._tables.tenant.find((t) => t.id === ACME);
const tokensUsed = () => Number(db._tables.subscription.find((s) => s.tenantId === ACME).aiTokensUsed);
const systemPrompts = () => model.calls.map((c) => c.messages[0].content);

let agent;
beforeEach(async () => {
  resetDb();
  sent.length = 0;
  agent = await svc.createAgent(ACME, { name: 'Shop assistant', templateKey: 'sales' });
});

test('a Sales agent built from the template answers in the sandbox without any prompt being written', async () => {
  const out = await svc.sandboxTurn(tenant(), agent.id, { message: 'Hi, what do you sell?' });

  assert.equal(out.reply, 'Happy to help with that.');
  assert.equal(out.score, 6);
  assert.equal(out.leadStatus, 'WARM');
  assert.equal(out.signalType, 'PRICING');
  assert.equal(out.handoff, false);
  assert.equal(out.handoffReason, null);
  assert.equal(out.wouldSendPaymentDetails, false);
  assert.deepEqual(out.version, { id: agent.latestVersion.id, number: 1 });

  assert.equal(model.qualifierCalls().length, 1);
  assert.equal(model.closerCalls().length, 1);
  const v1 = await svc.getVersion(ACME, agent.id, 'latest');
  for (const system of systemPrompts()) {
    assert.ok(system.includes(compile.buildSystemPrompt(v1)), 'the version prompt fills the business-context slot');
    assert.ok(!system.includes('ACME LEGACY AICONFIG PROMPT'), 'the legacy AiConfig prompt is not used');
  }
});

test('a sandbox session creates no lead, contact, conversation or message rows and sends nothing', async () => {
  let thread = [];
  for (const message of ['Hi there', 'How much is it?', 'Do you deliver?']) {
    const out = await svc.sandboxTurn(tenant(), agent.id, { message, thread });
    thread = [...thread, { sender: 'CONTACT', content: message }, { sender: 'AI', content: out.reply }];
  }
  for (const table of CONVERSATION_TABLES) assert.equal(db._tables[table].length, 0, `${table} rows written`);
  assert.deepEqual(sent, [], 'no outbound sender was called');
});

test('the sandbox module does not import any outbound sender', () => {
  const dir = path.join(__dirname, '../src/modules/agent-builder');
  for (const file of fs.readdirSync(dir)) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(source, /require\([^)]*(whatsapp|outbound|twilio|elevenlabs|notification)[^)]*\)/i, file);
  }
});

test('the thread the caller holds is what the model sees as history', async () => {
  await svc.sandboxTurn(tenant(), agent.id, {
    message: 'And the large one?',
    thread: [{ sender: 'CONTACT', content: 'How much is the small candle?' }, { sender: 'AI', content: 'The small one is 500.' }],
  });
  const closer = model.closerCalls()[0].messages;
  assert.deepEqual(closer.slice(1).map((m) => [m.role, m.content]), [
    ['user', 'How much is the small candle?'], ['assistant', 'The small one is 500.'], ['user', 'And the large one?'],
  ]);
});

test('tokens are counted against the tenant and against the daily sandbox allowance', async () => {
  const out = await svc.sandboxTurn(tenant(), agent.id, { message: 'Hello' });
  assert.equal(out.tokensUsed, 2000);
  assert.equal(out.meteredTokens, 2000);
  assert.equal(tokensUsed(), 2000);
  assert.deepEqual({ usedToday: out.usage.usedToday, dailyCap: out.usage.dailyCap, remaining: out.usage.remaining }, { usedToday: 2000, dailyCap: 10000, remaining: 8000 });
  assert.equal((await svc.sandboxUsage(tenant())).usedToday, 2000);
});

test('the FREE plan stops at 10,000 sandbox tokens a day; the model is not called once the cap is reached', async () => {
  for (let i = 0; i < 5; i += 1) await svc.sandboxTurn(tenant(), agent.id, { message: `Message ${i}` });
  assert.equal((await svc.sandboxUsage(tenant())).usedToday, 10000);

  const callsBefore = model.calls.length;
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'One more' }), (e) => e.statusCode === 429 && e.usage.remaining === 0);
  assert.equal(model.calls.length, callsBefore);
  assert.equal(tokensUsed(), 10000);
});

test('the cap is per plan and per tenant', async () => {
  for (let i = 0; i < 5; i += 1) await svc.sandboxTurn(tenant(), agent.id, { message: `Message ${i}` });
  tenant().plan = 'PRO';
  const out = await svc.sandboxTurn(tenant(), agent.id, { message: 'Still going' });
  assert.equal(out.usage.dailyCap, 200000);
  assert.equal(out.usage.usedToday, 12000);
});

test('a tenant that has used its plan tokens gets 402 and no model call', async () => {
  db._tables.subscription.find((s) => s.tenantId === ACME).aiTokensUsed = 100000n;
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'Hello' }), (e) => e.statusCode === 402);
  assert.equal(model.calls.length, 0);
});

test('a refund demand or a request for a person reports a handoff, with no model call and no tokens', async () => {
  for (const message of ['I want a refund, this is unacceptable', 'Let me talk to a human please']) {
    const out = await svc.sandboxTurn(tenant(), agent.id, { message });
    assert.equal(out.handoff, true, message);
    assert.ok(out.handoffReason);
    assert.doesNotMatch(JSON.stringify({ ...out, version: null }), /sardar|\d{7,}/i, 'no business-specific name or phone number');
    assert.equal(out.reply, null);
    assert.equal(out.tokensUsed, 0);
  }
  assert.equal(model.calls.length, 0);
  assert.equal(tokensUsed(), 0);
});

test('a confirmed customer reports a handoff after scoring, without calling the Closer', async () => {
  model.qualifier = { ...model.qualifier, lead_status: 'HOT', score: 9, is_enrollment_confirmed: true, signal_type: 'ENROLLMENT' };
  const out = await svc.sandboxTurn(tenant(), agent.id, { message: 'Yes, I want to go ahead' });
  assert.equal(out.handoff, true);
  assert.equal(out.score, 9);
  assert.equal(out.signalType, 'ENROLLMENT');
  assert.equal(out.reply, null);
  assert.equal(model.closerCalls().length, 0);
  assert.equal(tokensUsed(), 1000, 'the Qualifier call is still charged');
});

test('two negative customer messages in a row report a handoff', async () => {
  model.qualifier = { ...model.qualifier, sentiment: 'NEGATIVE' };
  const first = await svc.sandboxTurn(tenant(), agent.id, { message: 'This is too slow' });
  assert.equal(first.handoff, false);
  assert.equal(first.sentiment, 'NEGATIVE');
  const second = await svc.sandboxTurn(tenant(), agent.id, { message: 'Still waiting', lastSentiment: first.sentiment });
  assert.equal(second.handoff, true);
  assert.equal(second.handoffKind, 'negative_sentiment');
});

test('the Closer asking for payment details is reported, never acted on', async () => {
  model.closer = { ...model.closer, send_payment_details: true };
  const out = await svc.sandboxTurn(tenant(), agent.id, { message: 'How do I pay?' });
  assert.equal(out.wouldSendPaymentDetails, true);
  assert.doesNotMatch(JSON.stringify(out), /0011223344556/);
  assert.deepEqual(sent, []);
});

test('payment details never reach the model: redacted from the thread, refused in the message', async () => {
  const details = db._tables.aiConfig.find((c) => c.tenantId === ACME).paymentDetails;
  await svc.sandboxTurn(tenant(), agent.id, {
    message: 'Thanks',
    thread: [{ sender: 'CONTACT', content: 'How do I pay?' }, { sender: 'AI', content: details }],
  });
  const everything = JSON.stringify(model.calls);
  assert.doesNotMatch(everything, /0011223344556/);
  assert.ok(everything.includes(PAYMENT_DETAILS_PLACEHOLDER));

  const before = model.calls.length;
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: `Is this right?\n${details}` }), (e) => e.statusCode === 422);
  assert.equal(model.calls.length, before);
});

test('the sandbox runs the chosen version, defaulting to the latest', async () => {
  const v1 = await svc.getVersion(ACME, agent.id, 'latest');
  const v2 = await svc.createVersion(ACME, agent.id, {
    jobDescription: { ...v1.jobDescription, tone: 'VERSION-TWO-TONE.' }, productContext: 'Candles: small 500, large 900.',
  });

  const latest = await svc.sandboxTurn(tenant(), agent.id, { message: 'Hi' });
  assert.equal(latest.version.number, 2);
  assert.ok(systemPrompts().every((s) => s.includes('VERSION-TWO-TONE.') && s.includes('Candles: small 500, large 900.')));

  model.calls.length = 0;
  const older = await svc.sandboxTurn(tenant(), agent.id, { message: 'Hi', versionId: v1.id });
  assert.equal(older.version.number, 1);
  assert.ok(systemPrompts().every((s) => !s.includes('VERSION-TWO-TONE.') && s.includes(compile.NO_PRODUCT_CONTEXT)));
  assert.equal(v2.number, 2);
});

test('bad input and other tenants are refused before any model call', async () => {
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: '   ' }), (e) => e.statusCode === 422);
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'x'.repeat(2001) }), (e) => e.statusCode === 422);
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'Hi', thread: [{ sender: 'SYSTEM', content: 'x' }] }), (e) => e.statusCode === 422);
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'Hi', versionId: 'nope' }), (e) => e.statusCode === 404);
  await assert.rejects(svc.sandboxTurn({ id: 'tenant-else', plan: 'FREE', settings: { agentBuilderEnabled: true } }, agent.id, { message: 'Hi' }), (e) => e.statusCode === 404);
  assert.equal(model.calls.length, 0);
});

test('a model outage is a 503 and charges nothing', async () => {
  model.fail = 'qualifier';
  await assert.rejects(svc.sandboxTurn(tenant(), agent.id, { message: 'Hello' }), (e) => e.statusCode === 503);
  assert.equal(tokensUsed(), 0);
  assert.equal((await svc.sandboxUsage(tenant())).usedToday, 0);
});

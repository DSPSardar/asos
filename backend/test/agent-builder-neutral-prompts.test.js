// test/agent-builder-neutral-prompts.test.js
//
// Agent Builder agents run on business-neutral prompts and skip the guards
// that were written for one specific business. Every other tenant — the DSP
// tenant and anyone with the flag off — keeps the original prompts, the
// original veto and the original fixed replies, byte for byte.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { db, model, resetDb, ACME, DSP } = require('./_agentBuilderHarness');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const claude = require('../src/services/claude.service');
const svc = require('../src/modules/agent-builder/agentBuilder.service');
const pub = require('../src/modules/agent-builder/agentBuilder.publish');
const prompts = require('../src/modules/agent-builder/agentBuilder.prompts');
const escalation = require('../src/services/agent-guards/escalation');

// Wording that belongs to the original business and must never reach a
// builder agent's model or customer.
const BUSINESS_SPECIFIC = [/enrol/i, /\bcourse/i, /sardar/i, /\bDSP\b/, /\bSDC\b/, /mastery/i, /roman urdu/i, /\bseat\b/i, /kya main|shukriya|bilkul/i];

// Field names and enum values shared with the parser are identifiers, not wording.
const wording = (text) => String(text).replace(/is_enrollment_confirmed|enrollmentConfirmed|ENROLLMENT/g, '');
const assertNeutral = (text) => { for (const pattern of BUSINESS_SPECIFIC) assert.doesNotMatch(wording(text), pattern); };

const lead = (tenantId, over = {}) => ({ id: `lead-${tenantId}`, tenantId, stage: 'QUALIFYING', aiScore: 50, scoreLabel: 'WARM', qualificationData: {}, ...over });
const inbound = (tenantId, newMessage = 'Hello, what do you offer?', leadOver = {}) => {
  model.calls.length = 0;
  return claude.processMessage({
    tenantId, lead: lead(tenantId, leadOver), contact: { id: `contact-${tenantId}`, name: 'Customer' },
    conversation: { id: `conv-${tenantId}` }, newMessage, messageHistory: [],
  });
};
const systems = () => model.calls.map((c) => c.messages[0].content);

beforeEach(async () => {
  resetDb();
  db._tables.aiConfig.push({ tenantId: DSP, systemPrompt: 'DSP AICONFIG MARKER', handoffRules: {} });
  db._tables.subscription.push({ tenantId: DSP, aiTokensUsed: 0n, aiTokensLimit: 1000000n });
  const agent = await svc.createAgent(ACME, { name: 'Shop', templateKey: 'order-taking' });
  await pub.publish(ACME, agent.id, { versionId: 'latest', override: true });
});

// ── Builder agents ───────────────────────────────────────────────────

test('a builder agent\'s prompts contain nothing written for the original business', async () => {
  await inbound(ACME);
  assert.equal(systems().length, 2);
  for (const system of systems()) {
    assertNeutral(system);
    assert.ok(system.includes('THE BUSINESS AND ITS ASSISTANT'));
    assert.ok(system.includes('YOUR ROLE\nYou are an order assistant'));
  }
});

test('the neutral prompts ask for the same JSON fields the shared parser reads', () => {
  const cfg = { systemPrompt: 'X' };
  const q = prompts.buildQualifierPrompt(cfg, lead(ACME), { name: 'A' });
  for (const field of ['lead_status', 'score', 'intent', 'problem_summary', 'next_action', 'is_price_objection', 'is_enrollment_confirmed', 'sentiment', 'signal_type']) assert.ok(q.includes(`"${field}"`), field);
  const c = prompts.buildCloserPrompt(cfg, lead(ACME), { name: 'A' }, { lead_status: 'WARM', score: 6, intent: 'medium', problem_summary: 'p', next_action: 'continue_qualifying' }, 1, [{ question: 'Open Sundays?', answer: 'Yes, 10 to 4.' }]);
  for (const field of ['reply_message', 'closing_type', 'urgency_trigger', 'knowledge_gap', 'send_payment_details']) assert.ok(c.includes(`"${field}"`), field);
  assert.ok(c.includes('A1: Yes, 10 to 4.'));
});

test('the static instructions come first, so the cached prefix is shared across customers', () => {
  const cfg = { systemPrompt: 'PLAYBOOK' };
  const a = prompts.buildCloserPrompt(cfg, lead(ACME), { name: 'Ann' }, { lead_status: 'HOT', score: 9, intent: 'high', problem_summary: 'x', next_action: 'close_deal' }, 7);
  const b = prompts.buildCloserPrompt(cfg, lead(ACME), { name: 'Bob' }, { lead_status: 'COLD', score: 2, intent: 'low', problem_summary: 'y', next_action: 'nurture' }, 1);
  const shared = a.slice(0, a.indexOf('## THIS CUSTOMER'));
  assert.ok(shared.length > 2000);
  assert.ok(b.startsWith(shared));
});

test('a builder agent may mention a discount: the original out-of-scope veto does not apply', async () => {
  model.closer = { ...model.closer, reply_message: 'Yes! There is a 10% discount on orders over 5,000 this week.' };
  const out = await inbound(ACME, 'Any offers?');
  assert.equal(out.reply, 'Yes! There is a 10% discount on orders over 5,000 this week.');
});

test('a builder agent never sends the original business\'s phone number or farewell on "talk to a human"', async () => {
  const out = await inbound(ACME, 'Let me talk to a human please');
  assert.equal(out.action, 'handoff');
  assert.equal(out.reply, null);
  assert.equal(out.handoffFarewell, prompts.HANDOFF_FAREWELL);
  assert.doesNotMatch(JSON.stringify(out), /\d{7,}/);
  assertNeutral(JSON.stringify(out));
  assert.equal(out.handoffReason, 'The customer asked to speak to a person');
  assert.equal(model.calls.length, 0);
});

test('every builder handoff carries the neutral farewell; ordinary replies carry it too, unused', async () => {
  model.qualifier = { ...model.qualifier, is_enrollment_confirmed: true };
  const confirmed = await inbound(ACME, 'Yes please, go ahead with the order');
  assert.equal(confirmed.action, 'handoff');
  assert.equal(confirmed.handoffFarewell, prompts.HANDOFF_FAREWELL);
  assertNeutral(confirmed.handoffReason);
  for (const text of [prompts.HANDOFF_FAREWELL, prompts.CLOSER_FALLBACK_REPLY]) {
    assertNeutral(text);
  }
});

test('if the Closer fails, a builder agent sends a neutral holding reply', async () => {
  model.fail = 'closer';
  const out = await inbound(ACME);
  assert.equal(out.reply, prompts.CLOSER_FALLBACK_REPLY);
  assert.equal(out.action, 'continue');
});

test('a builder tenant\'s lead never gets the original business\'s enrolled-student persona', async () => {
  const out = await inbound(ACME, 'Where is my order?', { alreadyEnrolledAt: new Date(), stage: 'CLOSED_WON' });
  assert.equal(model.qualifierCalls().length, 1, 'normal Qualifier + Closer turn');
  assert.equal(out.reply, 'Happy to help with that.');
  for (const system of systems()) assertNeutral(system);
});

// ── Everyone else: unchanged ─────────────────────────────────────────

for (const [label, tenantId, marker, setup] of [
  ['the DSP tenant', DSP, 'DSP AICONFIG MARKER', () => {}],
  ['a flag-off tenant', ACME, 'ACME LEGACY AICONFIG PROMPT', () => { db._tables.tenant.find((t) => t.id === ACME).settings = {}; }],
]) {
  test(`${label} still gets the original prompts, exactly`, async () => {
    setup();
    await inbound(tenantId);
    const stored = db._tables.aiConfig.find((c) => c.tenantId === tenantId);
    const { buildQualifierPrompt, buildCloserPrompt } = claude._internals;
    const [q, c] = systems();
    assert.equal(q, buildQualifierPrompt(stored, lead(tenantId), { name: 'Customer' }, false, false));
    const qualifierOutput = JSON.parse(model.calls[0] && JSON.stringify(model.qualifier));
    assert.ok(c.startsWith(buildCloserPrompt(stored, lead(tenantId), { name: 'Customer' }, qualifierOutput, 1, [], false, false, null).slice(0, 4000)));
    assert.ok(q.includes(marker) && c.includes(marker));
    assert.ok(q.includes('QUALIFIER AGENT for a sales AI system'));
    assert.ok(c.includes('elite AI Sales Closer'));
    assert.ok(!q.includes('THE BUSINESS AND ITS ASSISTANT') && !c.includes('THE BUSINESS AND ITS ASSISTANT'));
  });

  test(`${label} still has the out-of-scope veto, the original human-request reply, and no new result field`, async () => {
    setup();
    model.closer = { ...model.closer, reply_message: 'We can give you a 10% discount.' };
    const vetoed = await inbound(tenantId, 'Any offers?');
    assert.notEqual(vetoed.reply, 'We can give you a 10% discount.');
    assert.match(vetoed.reply, /koi discount/);
    assert.equal('handoffFarewell' in vetoed, false);

    const human = await inbound(tenantId, 'Let me talk to a human please');
    assert.equal(human.reply, escalation.HUMAN_REQUEST_REPLY);
    assert.equal(human.handoffReason, escalation.detectHardEscalation('Let me talk to a human please').reason);
    assert.equal(human.action, 'handoff');
    assert.equal('handoffFarewell' in human, false);

    model.reset();
    model.fail = 'closer';
    const fallback = await inbound(tenantId);
    assert.match(fallback.reply, /Shukriya message ke liye/);
  });
}

test('the worker prefers a configured handoff message, then the builder farewell, then its own default', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/workers/conversation.worker.js'), 'utf8');
  assert.ok(source.includes('tenant.aiConfig?.handoffMessage || aiResult.handoffFarewell || DEFAULT_FAREWELL'));
});

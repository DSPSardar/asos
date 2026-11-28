// test/zara-path-unchanged.test.js
//
// Guard for the live DSP agent ("Zara"). The Agent Builder adds five tables
// and, in a later step, one prompt-resolution function on the inbound path.
// Whatever that work does for other tenants, an inbound message for the DSP
// tenant must keep resolving its prompt from AiConfig and must never touch
// the builder tables.
//
// How it proves that: every builder model on the Prisma client is replaced
// with a tripwire that records and throws on ANY access, then a DSP inbound
// turn runs through the real claudeService.processMessage with a stubbed
// model client. The prompt the model receives must carry the AiConfig text
// byte-for-byte, and the tripwire must stay silent — including when the
// stored flag has been forced on by hand, the one state the dashboard and
// API cannot produce.
//
// The AiConfig text below is a synthetic marker, not the real prompt: this
// test never reads production configuration.
'use strict';

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-only-value-not-a-real-secret-0000';
process.env.JWT_REFRESH_SECRET ||= 'test-only-value-not-a-real-secret-1111';
process.env.OPENAI_API_KEY ||= 'sk-test-placeholder-not-a-real-key';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const { installFakePrisma } = require('./_fakePrisma');
const db = installFakePrisma();

const DSP = '87bfa1b0-1774-4278-b630-d30836cf4183';
const OTHER = 'tenant-other';
const BUILDER_MODELS = ['agentTemplate', 'agent', 'agentVersion', 'agentTestCase', 'agentTestRun'];

// ── Tripwire: any property read on a builder model is a failure ──────
const builderAccess = [];
for (const model of BUILDER_MODELS) {
  assert.ok(db[model], `fake Prisma should know the ${model} model`);
  db[model] = new Proxy({}, {
    get(_target, prop) {
      builderAccess.push(`${model}.${String(prop)}`);
      throw new Error(`Agent Builder table touched on the live path: ${model}.${String(prop)}`);
    },
  });
}

// ── Stub model client (same seam as prompt-caching.test.js) ──────────
const calls = [];
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'openai') {
    return class FakeOpenAI {
      chat = { completions: { create: async (args) => {
        calls.push(args);
        const sys = args.messages[0].content;
        const content = /QUALIFIER AGENT/.test(sys)
          ? JSON.stringify({ lead_status: 'WARM', score: 6, intent: 'medium', problem_summary: 'p', next_action: 'continue_qualifying', is_enrollment_confirmed: false, sentiment: 'NEUTRAL', signal_type: 'NONE' })
          : JSON.stringify({ reply_message: 'Sure, happy to help.', closing_type: 'soft', urgency_trigger: '', knowledge_gap: '', send_payment_details: false });
        return { choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } };
      } } };
    };
  }
  return originalLoad.apply(this, arguments);
};
const claude = require('../src/services/claude.service');
Module._load = originalLoad;

const { isAgentBuilderEnabled } = require('../src/modules/agent-builder/agentBuilder.flag');

const DSP_MARKER = 'AICONFIG-MARKER-DSP-7f3a :: synthetic business context for the DSP tenant.';
const OTHER_MARKER = 'AICONFIG-MARKER-OTHER-91bc :: synthetic business context for another tenant.';

const qualifierCall = () => calls.find((c) => /QUALIFIER AGENT/.test(c.messages[0].content));
const closerCall = () => calls.find((c) => !/QUALIFIER AGENT/.test(c.messages[0].content));

const inbound = (tenantId) => claude.processMessage({
  tenantId,
  lead: { id: `lead-${tenantId}`, tenantId, stage: 'QUALIFYING', aiScore: 50, scoreLabel: 'WARM', qualificationData: {} },
  contact: { id: `contact-${tenantId}`, name: 'Test Lead' },
  conversation: { id: `conv-${tenantId}` },
  newMessage: 'Hello, can you tell me more about what you offer?',
  messageHistory: [],
});

const seed = ({ dspSettings = {} } = {}) => {
  db._tables.tenant.push({ id: DSP, slug: 'dsp', name: 'DSP', status: 'ACTIVE', settings: dspSettings });
  db._tables.tenant.push({ id: OTHER, slug: 'other', name: 'Other', status: 'ACTIVE', settings: {} });
  db._tables.aiConfig.push({ tenantId: DSP, systemPrompt: DSP_MARKER, handoffRules: {} });
  db._tables.aiConfig.push({ tenantId: OTHER, systemPrompt: OTHER_MARKER, handoffRules: {} });
  db._tables.subscription.push({ tenantId: DSP, aiTokensUsed: 0n, aiTokensLimit: 1000000n });
  db._tables.subscription.push({ tenantId: OTHER, aiTokensUsed: 0n, aiTokensLimit: 1000000n });
};

beforeEach(() => {
  for (const [name, rows] of Object.entries(db._tables)) {
    if (!BUILDER_MODELS.includes(name)) rows.length = 0;
  }
  calls.length = 0;
  builderAccess.length = 0;
});

const assertDspPromptFromAiConfig = (result) => {
  assert.ok(qualifierCall(), 'the Qualifier was called');
  assert.ok(closerCall(), 'the Closer was called');
  for (const call of [qualifierCall(), closerCall()]) {
    const system = call.messages[0].content;
    assert.ok(system.includes(DSP_MARKER), 'system prompt carries the AiConfig text verbatim');
    assert.ok(!system.includes(OTHER_MARKER), 'no other tenant\'s prompt leaks in');
  }
  assert.equal(result.reply, 'Sure, happy to help.');
  assert.deepEqual(builderAccess, [], 'no Agent Builder table was queried');
};

test('a DSP inbound message takes its prompt from AiConfig and never queries the builder tables', async () => {
  seed();
  assertDspPromptFromAiConfig(await inbound(DSP));
});

test('still true if the stored flag is forced on for DSP by hand', async () => {
  seed({ dspSettings: { agentBuilderEnabled: true } });
  const dsp = db._tables.tenant.find((t) => t.id === DSP);
  assert.equal(isAgentBuilderEnabled(dsp), false, 'the flag reads as off for DSP whatever is stored');
  assertDspPromptFromAiConfig(await inbound(DSP));
});

test('the DSP prompt is byte-identical with and without builder data for other tenants', async () => {
  seed();
  await inbound(DSP);
  const before = [qualifierCall().messages[0].content, closerCall().messages[0].content];

  calls.length = 0;
  db._tables.tenant.find((t) => t.id === OTHER).settings = { agentBuilderEnabled: true };
  await inbound(DSP);
  const after = [qualifierCall().messages[0].content, closerCall().messages[0].content];

  assert.deepEqual(after, before);
  assert.deepEqual(builderAccess, []);
});

test('the tripwire itself works (a builder query would be caught)', () => {
  assert.throws(() => db.agentVersion.findFirst({ where: { tenantId: DSP } }), /Agent Builder table touched/);
  assert.deepEqual(builderAccess, ['agentVersion.findFirst']);
});

// test/_agentBuilderHarness.js — shared fixtures for the Agent Builder unit
// tests (fake Prisma + a stubbed model client). Require this BEFORE anything
// under src/.
'use strict';

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-only-value-not-a-real-secret-0000';
process.env.JWT_REFRESH_SECRET ||= 'test-only-value-not-a-real-secret-1111';
process.env.OPENAI_API_KEY ||= 'sk-test-placeholder-not-a-real-key';

const Module = require('module');
const { installFakePrisma } = require('./_fakePrisma');

const DSP = '87bfa1b0-1774-4278-b630-d30836cf4183';
const ACME = 'tenant-acme';
const BUILDER_MODELS = ['agentTemplate', 'agent', 'agentVersion', 'agentTestCase', 'agentTestRun'];

const db = installFakePrisma();

// ── Stubbed model client ─────────────────────────────────────────────
// Records every request. `model.qualifier` / `model.closer` are the JSON the
// two agents answer with; tests overwrite them (or set `model.fail`).
const DEFAULT_QUALIFIER = { lead_status: 'WARM', score: 6, intent: 'medium', problem_summary: 'p', next_action: 'continue_qualifying', is_enrollment_confirmed: false, sentiment: 'NEUTRAL', signal_type: 'PRICING' };
const DEFAULT_CLOSER = { reply_message: 'Happy to help with that.', closing_type: 'soft', urgency_trigger: '', knowledge_gap: '', send_payment_details: false };
const model = {
  calls: [],
  qualifier: { ...DEFAULT_QUALIFIER },
  closer: { ...DEFAULT_CLOSER },
  usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 },
  fail: null, // 'qualifier' | 'closer' | null
  reset() {
    this.calls.length = 0;
    this.qualifier = { ...DEFAULT_QUALIFIER };
    this.closer = { ...DEFAULT_CLOSER };
    this.usage = { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 };
    this.fail = null;
  },
  qualifierCalls() { return this.calls.filter((c) => /QUALIFIER AGENT/.test(c.messages[0].content)); },
  closerCalls() { return this.calls.filter((c) => !/QUALIFIER AGENT/.test(c.messages[0].content)); },
};

const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'openai') {
    return class FakeOpenAI {
      chat = { completions: { create: async (args) => {
        model.calls.push(args);
        const isQualifier = /QUALIFIER AGENT/.test(args.messages[0].content);
        if (model.fail === (isQualifier ? 'qualifier' : 'closer')) throw new Error('model down');
        const answer = isQualifier ? model.qualifier : model.closer;
        const content = typeof answer === 'function' ? answer(args) : answer;
        return { choices: [{ message: { content: JSON.stringify(content) } }], usage: model.usage };
      } } };
    };
  }
  return originalLoad.apply(this, arguments);
};
// Load the AI service now, while the stub is in place.
require('../src/services/claude.service');
Module._load = originalLoad;

const { TEMPLATES } = require('../src/modules/agent-builder/agentTemplates.data');

const resetDb = () => {
  for (const rows of Object.values(db._tables)) rows.length = 0;
  db._redis?._store?.clear?.();
  model.reset();
  for (const t of TEMPLATES) db._tables.agentTemplate.push({ id: `tpl-${t.key}`, ...t });
  db._tables.tenant.push({ id: ACME, slug: 'acme', name: 'Acme', plan: 'FREE', status: 'ACTIVE', settings: { agentBuilderEnabled: true } });
  db._tables.tenant.push({ id: DSP, slug: 'dsp', name: 'DSP', plan: 'PRO', status: 'ACTIVE', settings: {} });
  db._tables.aiConfig.push({ tenantId: ACME, systemPrompt: 'ACME LEGACY AICONFIG PROMPT', handoffRules: {}, paymentDetails: 'Bank: Test Bank\nAccount title: Acme\nAccount number: 0011223344556' });
  db._tables.subscription.push({ tenantId: ACME, plan: 'FREE', aiTokensUsed: 0n, aiTokensLimit: 100000n });
};

module.exports = { db, model, resetDb, DSP, ACME, BUILDER_MODELS, TEMPLATES };

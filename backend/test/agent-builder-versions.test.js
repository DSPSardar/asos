// test/agent-builder-versions.test.js
//
// Step 2: compiling the seven-part job description into one prompt, and the
// agents/versions service — a new agent from a template is usable without
// writing any prompt text, saving always creates a new numbered version, and
// bank / payment details are refused.
'use strict';

const { db, resetDb, ACME, TEMPLATES } = require('./_agentBuilderHarness');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const compile = require('../src/modules/agent-builder/agentBuilder.compile');
const svc = require('../src/modules/agent-builder/agentBuilder.service');

const SALES = TEMPLATES.find((t) => t.key === 'sales').jobDescription;
const OTHER = 'tenant-other';

beforeEach(() => {
  resetDb();
  db._tables.tenant.push({ id: OTHER, slug: 'other', name: 'Other', plan: 'FREE', status: 'ACTIVE', settings: { agentBuilderEnabled: true } });
});

// ── Compiler ─────────────────────────────────────────────────────────

test('compilePrompt puts the seven parts in order under fixed headings', () => {
  const prompt = compile.compilePrompt(SALES);
  const headings = ['YOUR ROLE', 'YOUR GOAL', 'WHO YOU ARE TALKING TO', 'TONE', 'HOW TO HANDLE A CONVERSATION', 'RULES YOU MUST FOLLOW', 'EXAMPLE EXCHANGES'];
  const positions = headings.map((h) => prompt.indexOf(h));
  assert.ok(positions.every((p) => p >= 0), 'every heading present');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'in order');
  assert.ok(prompt.includes(`1. ${SALES.steps[0]}`));
  assert.ok(prompt.includes(`- ${SALES.rules[0]}`));
  assert.ok(prompt.includes(`Customer: ${SALES.examples[0].customer}\nYou: ${SALES.examples[0].agent}`));
});

test('compiling is deterministic and ignores key order and stray whitespace', () => {
  const shuffled = { examples: SALES.examples, rules: SALES.rules, steps: SALES.steps, tone: `  ${SALES.tone}  `, audience: SALES.audience, goal: SALES.goal, role: SALES.role };
  assert.equal(compile.compilePrompt(shuffled), compile.compilePrompt(SALES));
  assert.deepEqual(Object.keys(compile.normalizeJobDescription(shuffled)), ['role', 'goal', 'audience', 'tone', 'steps', 'rules', 'examples']);
});

test('a job description missing a part, or with an unknown part, is rejected', () => {
  for (const part of ['role', 'goal', 'audience', 'tone', 'steps', 'rules']) {
    const { [part]: _dropped, ...rest } = SALES;
    assert.throws(() => compile.normalizeJobDescription(rest), undefined, part);
  }
  assert.throws(() => compile.normalizeJobDescription({ ...SALES, steps: [] }));
  assert.throws(() => compile.normalizeJobDescription({ ...SALES, role: '   ' }));
  assert.throws(() => compile.normalizeJobDescription({ ...SALES, systemPrompt: 'raw prompt' }));
  assert.doesNotThrow(() => compile.normalizeJobDescription({ ...SALES, examples: [] }));
});

test('buildSystemPrompt appends the product context, or a no-facts instruction when it is empty', () => {
  const compiledPrompt = compile.compilePrompt(SALES);
  const withContext = compile.buildSystemPrompt({ compiledPrompt, productContext: 'We sell handmade candles. Small: 500. Large: 900.' });
  assert.ok(withContext.startsWith(`${compile.PLAYBOOK_PREAMBLE}\n\n${compiledPrompt}\n\n`));
  assert.ok(withContext.endsWith('We sell handmade candles. Small: 500. Large: 900.'));
  assert.ok(compile.buildSystemPrompt({ compiledPrompt, productContext: '  ' }).endsWith(compile.NO_PRODUCT_CONTEXT));
});

test('every template compiles and passes the payment-detail guard', () => {
  for (const t of TEMPLATES) {
    const jd = compile.normalizeJobDescription(t.jobDescription);
    assert.ok(compile.compilePrompt(jd).length > 500, t.key);
    assert.doesNotThrow(() => compile.assertNoPaymentDetails(compile.jobDescriptionTexts(jd)), t.key);
  }
});

test('looksLikePaymentDetails catches bank and card details but not ordinary numbers', () => {
  for (const bad of [
    'IBAN PK36SCBL0000001123456702',
    'Pay to account number: 0123456789012',
    'A/C 00112233445 at Test Bank',
    'card 4111 1111 1111 1111',
    'Send to easypaisa 03001234567',
    'Sort code 12-34-56 account 12345678',
  ]) assert.equal(compile.looksLikePaymentDetails(bad), true, bad);
  for (const ok of [
    'Call us on 0300 1234567',
    'Order #12345678 ships in 3 days',
    'Open 9-5. Small candle 500, large 900.',
    'We accept bank transfer and cash on delivery.',
    'Never share bank account numbers or card numbers.',
    '',
  ]) assert.equal(compile.looksLikePaymentDetails(ok), false, ok);
});

// ── Agents ───────────────────────────────────────────────────────────

test('a new agent from the Sales template is ready without writing any prompt text', async () => {
  const agent = await svc.createAgent(ACME, { name: 'Shop assistant', templateKey: 'sales' }, { userId: 'user-1' });
  assert.equal(agent.status, 'DRAFT');
  assert.equal(agent.templateKey, 'sales');
  assert.equal(agent.liveVersionId ?? null, null);
  assert.equal(agent.latestVersion.number, 1);

  const v1 = await svc.getVersion(ACME, agent.id, 'latest');
  assert.deepEqual(v1.jobDescription, SALES);
  assert.equal(v1.compiledPrompt, compile.compilePrompt(SALES));
  assert.equal(v1.productContext, '');
  assert.equal(v1.createdBy, 'user-1');

  const cases = db._tables.agentTestCase.filter((c) => c.agentId === agent.id);
  assert.equal(cases.length, 10, 'starter test sheet copied');
  assert.ok(cases.every((c) => c.tenantId === ACME));
});

test('createAgent validates the name and the template, and caps the number of agents', async () => {
  await assert.rejects(svc.createAgent(ACME, { name: '', templateKey: 'sales' }), (e) => e.statusCode === 422);
  await assert.rejects(svc.createAgent(ACME, { name: 'x'.repeat(81), templateKey: 'sales' }), (e) => e.statusCode === 422);
  await assert.rejects(svc.createAgent(ACME, { name: 'A', templateKey: 'nope' }), (e) => e.statusCode === 422);
  await assert.rejects(svc.createAgent(ACME, { name: 'A' }), (e) => e.statusCode === 422);
  assert.equal(db._tables.agent.length, 0);

  for (let i = 0; i < svc.MAX_AGENTS_PER_TENANT; i += 1) await svc.createAgent(ACME, { name: `Agent ${i}`, templateKey: 'support' });
  await assert.rejects(svc.createAgent(ACME, { name: 'One too many', templateKey: 'support' }), (e) => e.statusCode === 409);
});

test('agents are scoped to their tenant', async () => {
  const mine = await svc.createAgent(ACME, { name: 'Mine', templateKey: 'booking' });
  const theirs = await svc.createAgent(OTHER, { name: 'Theirs', templateKey: 'booking' });

  assert.deepEqual((await svc.listAgents(ACME)).map((a) => a.id), [mine.id]);
  await assert.rejects(svc.getAgent(ACME, theirs.id), (e) => e.statusCode === 404);
  await assert.rejects(svc.listVersions(ACME, theirs.id), (e) => e.statusCode === 404);
  await assert.rejects(svc.getVersion(ACME, theirs.id, 'latest'), (e) => e.statusCode === 404);
  await assert.rejects(svc.createVersion(ACME, theirs.id, { jobDescription: SALES }), (e) => e.statusCode === 404);
  await assert.rejects(svc.renameAgent(ACME, theirs.id, { name: 'Stolen' }), (e) => e.statusCode === 404);
  await assert.rejects(svc.deleteAgent(ACME, theirs.id), (e) => e.statusCode === 404);
  assert.equal(db._tables.agent.find((a) => a.id === theirs.id).name, 'Theirs');
});

test('rename and delete; a LIVE agent cannot be deleted', async () => {
  const agent = await svc.createAgent(ACME, { name: 'Old name', templateKey: 'sales' });
  assert.equal((await svc.renameAgent(ACME, agent.id, { name: '  New name ' })).name, 'New name');

  db._tables.agent.find((a) => a.id === agent.id).status = 'LIVE';
  await assert.rejects(svc.deleteAgent(ACME, agent.id), (e) => e.statusCode === 409);
  db._tables.agent.find((a) => a.id === agent.id).status = 'PAUSED';
  await svc.deleteAgent(ACME, agent.id);
  assert.equal(db._tables.agent.length, 0);
});

// ── Versions ─────────────────────────────────────────────────────────

test('saving the builder form compiles the prompt and creates the next version; older versions are untouched', async () => {
  const agent = await svc.createAgent(ACME, { name: 'Shop', templateKey: 'sales' });
  const v1Before = JSON.stringify(db._tables.agentVersion[0]);

  const edited = { ...SALES, tone: 'Short and cheerful.' };
  const v2 = await svc.createVersion(ACME, agent.id, {
    jobDescription: edited, productContext: '  We sell candles. Small 500, large 900.  ', note: 'Added prices',
  }, { userId: 'user-2' });

  assert.equal(v2.number, 2);
  assert.equal(v2.compiledPrompt, compile.compilePrompt(edited));
  assert.ok(v2.compiledPrompt.includes('Short and cheerful.'));
  assert.equal(v2.productContext, 'We sell candles. Small 500, large 900.');
  assert.equal(v2.note, 'Added prices');
  assert.equal(v2.createdBy, 'user-2');

  const v3 = await svc.createVersion(ACME, agent.id, { jobDescription: SALES });
  assert.equal(v3.number, 3);

  assert.equal(JSON.stringify(db._tables.agentVersion[0]), v1Before, 'version 1 unchanged');
  assert.deepEqual((await svc.listVersions(ACME, agent.id)).map((v) => v.number), [3, 2, 1]);
  assert.equal((await svc.getAgent(ACME, agent.id)).latestVersion.number, 3);
  assert.equal((await svc.getVersion(ACME, agent.id, v2.id)).number, 2);
});

test('an invalid or oversized save creates nothing', async () => {
  const agent = await svc.createAgent(ACME, { name: 'Shop', templateKey: 'sales' });
  await assert.rejects(svc.createVersion(ACME, agent.id, { jobDescription: { ...SALES, goal: '' } }), (e) => e.statusCode === 422);
  await assert.rejects(svc.createVersion(ACME, agent.id, { jobDescription: null }), (e) => e.statusCode === 422);
  await assert.rejects(svc.createVersion(ACME, agent.id, { jobDescription: SALES, productContext: 'x'.repeat(20001) }), (e) => e.statusCode === 422);
  assert.equal(db._tables.agentVersion.length, 1);
});

test('bank or payment details are never stored: every text field is checked', async () => {
  const agent = await svc.createAgent(ACME, { name: 'Shop', templateKey: 'sales' });
  const iban = 'Pay to IBAN PK36SCBL0000001123456702';
  const configured = db._tables.aiConfig.find((c) => c.tenantId === ACME).paymentDetails;

  for (const payload of [
    { jobDescription: SALES, productContext: iban },
    { jobDescription: SALES, productContext: `How to pay:\n${configured}` },
    { jobDescription: { ...SALES, rules: [...SALES.rules, iban] } },
    { jobDescription: { ...SALES, examples: [{ customer: 'How do I pay?', agent: 'Account number: 0011223344556' }] } },
    { jobDescription: SALES, note: 'card 4111 1111 1111 1111' },
  ]) {
    await assert.rejects(svc.createVersion(ACME, agent.id, payload), (e) => e.statusCode === 422 && /payment details/.test(e.message));
  }
  await assert.rejects(svc.createAgent(ACME, { name: 'A/C 00112233445', templateKey: 'sales' }), (e) => e.statusCode === 422);
  await assert.rejects(svc.renameAgent(ACME, agent.id, { name: 'easypaisa 03001234567' }), (e) => e.statusCode === 422);

  assert.equal(db._tables.agentVersion.length, 1);
  assert.doesNotMatch(JSON.stringify([db._tables.agent, db._tables.agentVersion, db._tables.agentTestCase]), /PK36SCBL|0011223344556|4111 1111/);
});

// src/modules/agent-builder/agentBuilder.tests.js
//
// The test sheet: a list of customer questions with plain-text expectations,
// run against one version of an agent.
//
// A run is created QUEUED by the API, executed by the agent-test worker, and
// ends COMPLETED (with pass/fail counts) or FAILED (could not finish).
// Checking is text matching only — no second model call judges the reply.
'use strict';

const prisma = require('../../config/database');
const logger = require('../../utils/logger');
const usage = require('./agentBuilder.usage');
const sandbox = require('./agentBuilder.sandbox');
const { isAgentBuilderEnabled } = require('./agentBuilder.flag');
const { assertNoPaymentDetails } = require('./agentBuilder.compile');
const { publishAgentTestRun } = require('../../queues/agentTest.queue');

const MAX_CASES = 50;
const MAX_QUESTION = 500;
const MAX_PHRASES = 10;
const MAX_PHRASE = 200;
// A QUEUED/RUNNING run older than this is treated as abandoned.
const ACTIVE_RUN_WINDOW_MS = 15 * 60 * 1000;

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });

const CASE_ORDER = [{ position: 'asc' }, { createdAt: 'asc' }];
const RUN_SUMMARY = {
  id: true, versionId: true, status: true, passed: true, failed: true, total: true, tokensUsed: true,
  error: true, createdBy: true, createdAt: true, startedAt: true, completedAt: true,
};

const findAgent = async (tenantId, agentId) => {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId } });
  if (!agent) throw httpError('Agent not found', 404);
  return agent;
};

// ── Plain-text checks ────────────────────────────────────────────────
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Pure. Case-insensitive substring matching against the reply:
 *   - every mustInclude phrase must appear,
 *   - no mustNotInclude phrase may appear,
 *   - the handoff outcome must equal expectHandoff.
 */
const evaluateCase = (testCase, outcome) => {
  const reply = norm(outcome.reply);
  const missing = (testCase.mustInclude || []).filter((p) => !reply.includes(norm(p)));
  const forbidden = (testCase.mustNotInclude || []).filter((p) => reply.includes(norm(p)));
  const handoffMismatch = (outcome.handoff === true) !== (testCase.expectHandoff === true);
  return { passed: missing.length === 0 && forbidden.length === 0 && !handoffMismatch, missing, forbidden, handoffMismatch };
};

// ── Test cases ───────────────────────────────────────────────────────
const phraseList = (value, label) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_PHRASES) throw httpError(`${label}: at most ${MAX_PHRASES} phrases`, 422);
  const out = value.map((p) => (typeof p === 'string' ? p.trim() : ''));
  if (out.some((p) => !p || p.length > MAX_PHRASE)) throw httpError(`${label}: each phrase must be 1 to ${MAX_PHRASE} characters`, 422);
  return [...new Set(out)];
};

const cleanCases = (cases) => {
  if (!Array.isArray(cases)) throw httpError('cases must be a list', 422);
  if (cases.length > MAX_CASES) throw httpError(`A test sheet can hold at most ${MAX_CASES} cases`, 422);
  return cases.map((c, i) => {
    const question = typeof c?.question === 'string' ? c.question.trim() : '';
    if (!question || question.length > MAX_QUESTION) throw httpError(`Case ${i + 1}: the question must be 1 to ${MAX_QUESTION} characters`, 422);
    return {
      question,
      mustInclude: phraseList(c.mustInclude, `Case ${i + 1} "must include"`),
      mustNotInclude: phraseList(c.mustNotInclude, `Case ${i + 1} "must not include"`),
      expectHandoff: c.expectHandoff === true,
      position: i,
    };
  });
};

const listCases = async (tenantId, agentId) => {
  await findAgent(tenantId, agentId);
  return prisma.agentTestCase.findMany({ where: { tenantId, agentId }, orderBy: CASE_ORDER });
};

// PUT semantics: the sheet becomes exactly the list sent.
const replaceCases = async (tenantId, agentId, { cases } = {}) => {
  const agent = await findAgent(tenantId, agentId);
  const clean = cleanCases(cases);

  const aiConfig = await prisma.aiConfig.findUnique({ where: { tenantId }, select: { paymentDetails: true } });
  assertNoPaymentDetails(
    clean.flatMap((c) => [c.question, ...c.mustInclude, ...c.mustNotInclude]),
    { tenantPaymentDetails: aiConfig?.paymentDetails || null },
  );

  await prisma.$transaction(async (tx) => {
    await tx.agentTestCase.deleteMany({ where: { tenantId, agentId: agent.id } });
    for (const c of clean) await tx.agentTestCase.create({ data: { tenantId, agentId: agent.id, ...c } });
  });
  return listCases(tenantId, agentId);
};

// ── Runs ─────────────────────────────────────────────────────────────
const versionIdsOf = async (tenantId, agentId) =>
  (await prisma.agentVersion.findMany({ where: { tenantId, agentId }, select: { id: true } })).map((v) => v.id);

const startRun = async (tenant, agentId, { versionId = 'latest' } = {}, { userId = null } = {}) => {
  const tenantId = tenant.id;
  await findAgent(tenantId, agentId);

  const version = !versionId || versionId === 'latest'
    ? await prisma.agentVersion.findFirst({ where: { tenantId, agentId }, orderBy: { number: 'desc' }, select: { id: true, number: true } })
    : await prisma.agentVersion.findFirst({ where: { id: versionId, tenantId, agentId }, select: { id: true, number: true } });
  if (!version) throw httpError('Version not found', 404);

  const total = await prisma.agentTestCase.count({ where: { tenantId, agentId } });
  if (total === 0) throw httpError('Add at least one test case before running the tests', 422);

  await usage.assertPlanHasTokens(tenant);

  const active = await prisma.agentTestRun.findFirst({
    where: {
      tenantId, versionId: { in: await versionIdsOf(tenantId, agentId) },
      status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { gte: new Date(Date.now() - ACTIVE_RUN_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (active) throw Object.assign(httpError('A test run is already in progress for this agent', 409), { runId: active.id });

  const run = await prisma.agentTestRun.create({
    data: { tenantId, versionId: version.id, status: 'QUEUED', total, createdBy: userId },
    select: RUN_SUMMARY,
  });
  try {
    await publishAgentTestRun({ tenantId, runId: run.id });
  } catch (err) {
    logger.error({ err: err?.message, runId: run.id }, 'Could not queue agent test run');
    await failRun({ tenantId, runId: run.id }, 'The test run could not be queued. Please try again.');
    throw httpError('The test run could not be started. Please try again.', 503);
  }
  return { ...run, versionNumber: version.number };
};

const getRun = async (tenantId, agentId, runId) => {
  await findAgent(tenantId, agentId);
  const run = await prisma.agentTestRun.findFirst({ where: { id: runId, tenantId } });
  const version = run && await prisma.agentVersion.findFirst({ where: { id: run.versionId, tenantId, agentId }, select: { number: true } });
  if (!run || !version) throw httpError('Test run not found', 404);
  return { ...run, versionNumber: version.number };
};

const listRuns = async (tenantId, agentId, { versionId = null } = {}) => {
  await findAgent(tenantId, agentId);
  const versions = await prisma.agentVersion.findMany({ where: { tenantId, agentId }, select: { id: true, number: true } });
  const numberOf = Object.fromEntries(versions.map((v) => [v.id, v.number]));
  const ids = versionId ? versions.filter((v) => v.id === versionId).map((v) => v.id) : versions.map((v) => v.id);
  if (!ids.length) return [];
  const runs = await prisma.agentTestRun.findMany({
    where: { tenantId, versionId: { in: ids } }, orderBy: { createdAt: 'desc' }, take: 20, select: RUN_SUMMARY,
  });
  return runs.map((r) => ({ ...r, versionNumber: numberOf[r.versionId] }));
};

// The most recent run for a version — what the publish gate looks at.
const latestRunForVersion = (tenantId, versionId) => prisma.agentTestRun.findFirst({
  where: { tenantId, versionId }, orderBy: { createdAt: 'desc' }, select: RUN_SUMMARY,
});

const failRun = ({ tenantId, runId }, error) => prisma.agentTestRun.updateMany({
  where: { id: runId, tenantId, status: { in: ['QUEUED', 'RUNNING'] } },
  data: { status: 'FAILED', error, completedAt: new Date() },
});

// ── Worker body ──────────────────────────────────────────────────────
// Must be called inside the tenant's request context (RLS). Never throws for
// an ordinary failure: the outcome is written on the run row.
const executeRun = async ({ tenantId, runId }) => {
  if (!tenantId || !runId) return null;

  // Claim it. Only a QUEUED run starts; a redelivered job for a run that was
  // already RUNNING is failed rather than run (and charged) a second time.
  const claimed = await prisma.agentTestRun.updateMany({
    where: { id: runId, tenantId, status: 'QUEUED' },
    data: { status: 'RUNNING', startedAt: new Date() },
  });
  if (claimed.count !== 1) {
    await prisma.agentTestRun.updateMany({
      where: { id: runId, tenantId, status: 'RUNNING' },
      data: { status: 'FAILED', error: 'The test run was interrupted. Please run the tests again.', completedAt: new Date() },
    });
    return null;
  }

  const finish = (data) => prisma.agentTestRun.updateMany({ where: { id: runId, tenantId }, data: { ...data, completedAt: new Date() } });

  const run = await prisma.agentTestRun.findFirst({ where: { id: runId, tenantId } });
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, plan: true, settings: true } });
  if (!isAgentBuilderEnabled(tenant)) {
    await finish({ status: 'FAILED', error: 'The Agent Builder is not enabled for this account.' });
    return null;
  }
  const version = await prisma.agentVersion.findFirst({ where: { id: run.versionId, tenantId } });
  const cases = version ? await prisma.agentTestCase.findMany({ where: { tenantId, agentId: version.agentId }, orderBy: CASE_ORDER }) : [];
  if (!version || cases.length === 0) {
    await finish({ status: 'FAILED', error: 'There was nothing to run: the version or its test cases no longer exist.' });
    return null;
  }
  const aiConfig = await prisma.aiConfig.findUnique({ where: { tenantId } });

  const results = [];
  let tokensUsed = 0;
  let stoppedBecause = null;

  for (const testCase of cases) {
    try {
      await usage.assertPlanHasTokens(tenant);
    } catch (err) {
      stoppedBecause = err.statusCode === 402
        ? 'Your plan ran out of AI tokens before the run finished.'
        : 'The test run could not check your token allowance.';
      break;
    }

    const base = {
      caseId: testCase.id, question: testCase.question, expectHandoff: testCase.expectHandoff,
      mustInclude: testCase.mustInclude, mustNotInclude: testCase.mustNotInclude,
    };
    try {
      // Each case is one fresh, single-turn conversation.
      const outcome = await sandbox.runTurn({ tenantId, version, aiConfig, message: testCase.question });
      tokensUsed += outcome.tokensUsed;
      await usage.chargeTenantTokens(tenantId, outcome.meteredTokens);
      results.push({
        ...base, ...evaluateCase(testCase, outcome),
        reply: outcome.reply, handoff: outcome.handoff, handoffReason: outcome.handoffReason,
        score: outcome.score, signalType: outcome.signalType, error: null,
      });
    } catch (err) {
      logger.warn({ runId, caseId: testCase.id, err: err?.message }, 'Agent test case could not run');
      results.push({
        ...base, passed: false, missing: [], forbidden: [], handoffMismatch: false,
        reply: null, handoff: false, handoffReason: null, score: null, signalType: null,
        error: 'The agent could not answer this question.',
      });
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const summary = { passed, failed: results.length - passed, results, tokensUsed, total: cases.length };
  await finish(stoppedBecause ? { ...summary, status: 'FAILED', error: stoppedBecause } : { ...summary, status: 'COMPLETED', error: null });
  logger.info({ runId, tenantId, passed, failed: summary.failed, status: stoppedBecause ? 'FAILED' : 'COMPLETED' }, 'Agent test run finished');
  return summary;
};

module.exports = {
  MAX_CASES, ACTIVE_RUN_WINDOW_MS,
  evaluateCase, listCases, replaceCases, startRun, getRun, listRuns, latestRunForVersion, failRun, executeRun,
};

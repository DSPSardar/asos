// src/modules/agent-builder/agentBuilder.service.js
//
// Agents and their versions. Every query carries tenantId (and runs under
// the tenant's RLS context). Saving never edits a version: it compiles the
// seven-part job description into one prompt and inserts a new, numbered,
// immutable row.
'use strict';

const prisma = require('../../config/database');
const {
  LIMITS, normalizeJobDescription, compilePrompt, assertNoPaymentDetails, jobDescriptionTexts,
} = require('./agentBuilder.compile');

const usage = require('./agentBuilder.usage');
const sandbox = require('./agentBuilder.sandbox');

const MAX_AGENTS_PER_TENANT = 20;

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });
const notFound = (what = 'Agent') => httpError(`${what} not found`, 404);

const VERSION_SUMMARY = { id: true, number: true, note: true, createdBy: true, createdAt: true };

// The tenant's configured payment instructions, used only to refuse saving
// them into an agent. Never returned to a caller and never sent to a model.
const tenantPaymentDetails = async (tenantId) => {
  const row = await prisma.aiConfig.findUnique({ where: { tenantId }, select: { paymentDetails: true } });
  return row?.paymentDetails || null;
};

const listTemplates = () => prisma.agentTemplate.findMany({
  orderBy: { name: 'asc' },
  select: { key: true, name: true, category: true, jobDescription: true, sampleTests: true },
});

// full: the whole row (prompt included) rather than the list summary.
const latestVersionOf = (tenantId, agentId, { full = false, select = VERSION_SUMMARY } = {}) => prisma.agentVersion.findFirst({
  where: { tenantId, agentId }, orderBy: { number: 'desc' }, ...(full ? {} : { select }),
});

const decorate = async (agent) => {
  const [latestVersion, liveVersion] = await Promise.all([
    latestVersionOf(agent.tenantId, agent.id),
    agent.liveVersionId
      ? prisma.agentVersion.findFirst({ where: { id: agent.liveVersionId, tenantId: agent.tenantId }, select: VERSION_SUMMARY })
      : null,
  ]);
  return { ...agent, latestVersion, liveVersion };
};

const listAgents = async (tenantId) => {
  const agents = await prisma.agent.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
  return Promise.all(agents.map(decorate));
};

const findAgent = async (tenantId, agentId) => {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId } });
  if (!agent) throw notFound();
  return agent;
};

const getAgent = async (tenantId, agentId) => decorate(await findAgent(tenantId, agentId));

const cleanName = (name) => {
  const value = String(name ?? '').trim();
  if (!value || value.length > LIMITS.name) throw httpError(`Name must be 1 to ${LIMITS.name} characters`, 422);
  return value;
};

// New agent from a template: the agent, version 1 (the template's job
// description, compiled) and the template's starter test sheet, in one
// transaction. The owner gets a working draft without writing any prompt.
const createAgent = async (tenantId, { name, templateKey }, { userId = null } = {}) => {
  const agentName = cleanName(name);
  const template = await prisma.agentTemplate.findUnique({ where: { key: String(templateKey || '') } });
  if (!template) throw httpError('Unknown template', 422);
  assertNoPaymentDetails([agentName], { tenantPaymentDetails: await tenantPaymentDetails(tenantId) });

  const count = await prisma.agent.count({ where: { tenantId } });
  if (count >= MAX_AGENTS_PER_TENANT) throw httpError(`You can have at most ${MAX_AGENTS_PER_TENANT} agents`, 409);

  const jobDescription = normalizeJobDescription(template.jobDescription);
  const agent = await prisma.$transaction(async (tx) => {
    const created = await tx.agent.create({ data: { tenantId, name: agentName, templateKey: template.key } });
    await tx.agentVersion.create({
      data: {
        tenantId, agentId: created.id, number: 1, jobDescription,
        productContext: '', compiledPrompt: compilePrompt(jobDescription),
        createdBy: userId, note: `Created from the ${template.name} template`,
      },
    });
    const starters = Array.isArray(template.sampleTests) ? template.sampleTests : [];
    for (const [position, tc] of starters.entries()) {
      await tx.agentTestCase.create({
        data: {
          tenantId, agentId: created.id, position, question: tc.question,
          mustInclude: tc.mustInclude || [], mustNotInclude: tc.mustNotInclude || [],
          expectHandoff: tc.expectHandoff === true,
        },
      });
    }
    return created;
  });
  return decorate(agent);
};

const renameAgent = async (tenantId, agentId, { name }) => {
  const agent = await findAgent(tenantId, agentId);
  const agentName = cleanName(name);
  assertNoPaymentDetails([agentName], { tenantPaymentDetails: await tenantPaymentDetails(tenantId) });
  await prisma.agent.updateMany({ where: { id: agent.id, tenantId }, data: { name: agentName } });
  return getAgent(tenantId, agentId);
};

// A live agent is answering customers; it has to be paused before it can go.
const deleteAgent = async (tenantId, agentId) => {
  const agent = await findAgent(tenantId, agentId);
  if (agent.status === 'LIVE') throw httpError('Pause this agent before deleting it', 409);
  await prisma.agent.deleteMany({ where: { id: agent.id, tenantId } });
  return { id: agent.id };
};

const listVersions = async (tenantId, agentId) => {
  await findAgent(tenantId, agentId);
  return prisma.agentVersion.findMany({ where: { tenantId, agentId }, orderBy: { number: 'desc' }, select: VERSION_SUMMARY });
};

const getVersion = async (tenantId, agentId, versionId) => {
  await findAgent(tenantId, agentId);
  const version = versionId === 'latest'
    ? await latestVersionOf(tenantId, agentId, { full: true })
    : await prisma.agentVersion.findFirst({ where: { id: versionId, tenantId, agentId } });
  if (!version) throw notFound('Version');
  return version;
};

const isUniqueViolation = (err) => err?.code === 'P2002';

// Saving the builder form. Always a new row; the previous versions stay
// exactly as they were.
const createVersion = async (tenantId, agentId, { jobDescription, productContext = '', note = null }, { userId = null } = {}) => {
  const agent = await findAgent(tenantId, agentId);

  let jd;
  try {
    jd = normalizeJobDescription(jobDescription);
  } catch (err) {
    throw Object.assign(httpError('The job description is incomplete or too long', 422), { errors: err.flatten?.().fieldErrors });
  }
  const context = String(productContext ?? '').trim();
  if (context.length > LIMITS.productContext) throw httpError(`Product context must be at most ${LIMITS.productContext} characters`, 422);
  const versionNote = note == null ? null : String(note).trim().slice(0, LIMITS.note) || null;

  assertNoPaymentDetails([...jobDescriptionTexts(jd), context, versionNote], {
    tenantPaymentDetails: await tenantPaymentDetails(tenantId),
  });

  const compiledPrompt = compilePrompt(jd);
  const insert = async () => {
    const latest = await latestVersionOf(tenantId, agent.id, { select: { number: true } });
    return prisma.agentVersion.create({
      data: {
        tenantId, agentId: agent.id, number: (latest?.number || 0) + 1,
        jobDescription: jd, productContext: context, compiledPrompt, createdBy: userId, note: versionNote,
      },
    });
  };
  // Two saves at once race for the same number; the unique index refuses the
  // loser, which simply takes the next one.
  try {
    return await insert();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return insert();
  }
};

// ── Sandbox ──────────────────────────────────────────────────────────
// One turn against a chosen version (latest by default). Stateless: the
// caller holds the thread and sends it back each time; nothing about the
// conversation is stored. Tokens are charged to the tenant and to the daily
// sandbox allowance.
const sandboxTurn = async (tenant, agentId, { versionId = 'latest', message, thread, lastSentiment } = {}) => {
  const tenantId = tenant.id;
  const version = await getVersion(tenantId, agentId, versionId || 'latest');
  await usage.assertSandboxAllowed(tenant);

  const aiConfig = await prisma.aiConfig.findUnique({ where: { tenantId } });
  let outcome;
  try {
    outcome = await sandbox.runTurn({ tenantId, version, aiConfig, message, thread, lastSentiment });
  } catch (err) {
    if (err.expose) throw err;
    throw httpError('The agent could not answer just now. Please try again.', 503);
  }

  await usage.chargeTenantTokens(tenantId, outcome.meteredTokens);
  await usage.recordSandboxTokens(tenantId, outcome.meteredTokens);

  return {
    version: { id: version.id, number: version.number },
    ...outcome,
    usage: await usage.getSandboxUsage(tenant),
  };
};

const sandboxUsage = (tenant) => usage.getSandboxUsage(tenant);

module.exports = {
  sandboxTurn, sandboxUsage,
  MAX_AGENTS_PER_TENANT,
  listTemplates, listAgents, getAgent, findAgent, createAgent, renameAgent, deleteAgent,
  listVersions, getVersion, createVersion, latestVersionOf,
};

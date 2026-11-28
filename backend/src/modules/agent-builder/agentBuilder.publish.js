// src/modules/agent-builder/agentBuilder.publish.js
//
// Publish, roll back, pause and resume. These are the only operations that
// change what customers receive, so they are admin-only (enforced in the
// routes) and logged.
//
// Publishing is gated on the test sheet: the latest run on the version being
// published must have completed with zero failures, unless the admin
// explicitly overrides.
'use strict';

const prisma = require('../../config/database');
const logger = require('../../utils/logger');
const { latestRunForVersion } = require('./agentBuilder.tests');

const httpError = (message, statusCode, extra = {}) => Object.assign(new Error(message), { statusCode, expose: true, ...extra });

const findAgent = async (tenantId, agentId) => {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId } });
  if (!agent) throw httpError('Agent not found', 404);
  return agent;
};

const findVersion = async (tenantId, agentId, versionId) => {
  const version = !versionId || versionId === 'latest'
    ? await prisma.agentVersion.findFirst({ where: { tenantId, agentId }, orderBy: { number: 'desc' } })
    : await prisma.agentVersion.findFirst({ where: { id: String(versionId), tenantId, agentId } });
  if (!version) throw httpError('Version not found', 404);
  return version;
};

// Why a version may not be published, or null when its tests are green.
const testGateReason = (run) => {
  if (!run) return 'This version has not been tested yet.';
  if (run.status === 'QUEUED' || run.status === 'RUNNING') return 'A test run for this version is still in progress.';
  if (run.status === 'FAILED') return 'The latest test run for this version did not finish.';
  if (run.total === 0) return 'The latest test run had no test cases.';
  if (run.failed > 0) return `The latest test run for this version has ${run.failed} failing ${run.failed === 1 ? 'case' : 'cases'}.`;
  return null;
};

// One WhatsApp number, one agent answering it: making an agent LIVE pauses
// any other live agent of the same tenant, in the same transaction.
const goLive = (tenantId, agentId, liveVersionId) => prisma.$transaction(async (tx) => {
  await tx.agent.updateMany({ where: { tenantId, status: 'LIVE', id: { not: agentId } }, data: { status: 'PAUSED' } });
  await tx.agent.updateMany({ where: { id: agentId, tenantId }, data: { liveVersionId, status: 'LIVE' } });
});

const summary = async (tenantId, agentId) => {
  const agent = await findAgent(tenantId, agentId);
  const liveVersion = agent.liveVersionId
    ? await prisma.agentVersion.findFirst({ where: { id: agent.liveVersionId, tenantId }, select: { id: true, number: true } })
    : null;
  return { id: agent.id, name: agent.name, status: agent.status, liveVersionId: agent.liveVersionId, liveVersion };
};

const publish = async (tenantId, agentId, { versionId, override = false } = {}, { userId = null } = {}) => {
  await findAgent(tenantId, agentId);
  const version = await findVersion(tenantId, agentId, versionId);

  const reason = testGateReason(await latestRunForVersion(tenantId, version.id));
  const overridden = reason !== null && override === true;
  if (reason !== null && !overridden) {
    throw httpError(`${reason} Fix the tests, or publish with override.`, 409, { code: 'TESTS_NOT_PASSING' });
  }

  await goLive(tenantId, agentId, version.id);
  logger.info({ event: 'agent_builder.publish', tenantId, agentId, versionNumber: version.number, overridden, userId }, 'Agent version published');
  return { ...(await summary(tenantId, agentId)), overridden };
};

// Point the agent back at an earlier version. No test gate: it is the
// escape hatch for a bad publish and has to work when tests are red.
const rollback = async (tenantId, agentId, { versionId } = {}, { userId = null } = {}) => {
  const agent = await findAgent(tenantId, agentId);
  if (!agent.liveVersionId) throw httpError('This agent has never been published, so there is nothing to roll back', 409);
  if (!versionId || versionId === 'latest') throw httpError('Choose the version to roll back to', 422);

  const live = await findVersion(tenantId, agentId, agent.liveVersionId);
  const target = await findVersion(tenantId, agentId, versionId);
  if (target.number >= live.number) throw httpError(`Roll back to a version earlier than the live one (v${live.number})`, 422);

  await prisma.agent.updateMany({ where: { id: agentId, tenantId }, data: { liveVersionId: target.id } });
  logger.info({ event: 'agent_builder.rollback', tenantId, agentId, from: live.number, to: target.number, userId }, 'Agent rolled back');
  return summary(tenantId, agentId);
};

// Paused: customers are answered by the previous setup (AiConfig) again.
const pause = async (tenantId, agentId, { userId = null } = {}) => {
  const agent = await findAgent(tenantId, agentId);
  if (agent.status !== 'LIVE') throw httpError('Only a live agent can be paused', 409);
  await prisma.agent.updateMany({ where: { id: agentId, tenantId }, data: { status: 'PAUSED' } });
  logger.info({ event: 'agent_builder.pause', tenantId, agentId, userId }, 'Agent paused');
  return summary(tenantId, agentId);
};

const resume = async (tenantId, agentId, { userId = null } = {}) => {
  const agent = await findAgent(tenantId, agentId);
  if (agent.status !== 'PAUSED' || !agent.liveVersionId) throw httpError('Only a paused, previously published agent can be resumed', 409);
  await goLive(tenantId, agentId, agent.liveVersionId);
  logger.info({ event: 'agent_builder.resume', tenantId, agentId, userId }, 'Agent resumed');
  return summary(tenantId, agentId);
};

module.exports = { publish, rollback, pause, resume, testGateReason };

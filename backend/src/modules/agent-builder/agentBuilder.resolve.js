// src/modules/agent-builder/agentBuilder.resolve.js
//
// The one place the live WhatsApp path meets the Agent Builder.
//
// resolveAgentPrompt(tenantId) answers "which prompt should this tenant's
// inbound messages use right now?":
//
//   - DSP tenant                → AiConfig, decided on the tenant id alone,
//                                 before any query. It can never be switched.
//   - flag off (the default)    → AiConfig, unchanged.
//   - flag on, no LIVE agent    → AiConfig, unchanged (drafts and paused
//                                 agents never answer customers).
//   - flag on, one LIVE agent   → that agent's live version: its compiled
//                                 prompt and product context.
//
// Kept free of any import from the sandbox or the AI service, so requiring
// it from services/claude.service.js creates no cycle.
'use strict';

const prisma = require('../../config/database');
const logger = require('../../utils/logger');
const { isProtectedTenant, isAgentBuilderEnabled } = require('./agentBuilder.flag');
const { buildSystemPrompt, toRuntimeAiConfig } = require('./agentBuilder.compile');

const fromAiConfig = (aiConfig) => ({ source: 'aiConfig', systemPrompt: aiConfig?.systemPrompt ?? null });

// The live version for a tenant, or null. Only called once the flag is known
// to be on.
const findLiveVersion = async (tenantId) => {
  const agent = await prisma.agent.findFirst({
    where: { tenantId, status: 'LIVE', liveVersionId: { not: null } },
    orderBy: { updatedAt: 'desc' },
  });
  if (!agent) return null;
  return prisma.agentVersion.findFirst({ where: { id: agent.liveVersionId, tenantId, agentId: agent.id } });
};

/**
 * @param {string} tenantId
 * @param {object} [opts]
 * @param {object|null} [opts.aiConfig]  the tenant's AiConfig row if the caller
 *        already loaded it (saves a query); otherwise it is read here.
 * @returns {Promise<{source:'aiConfig', systemPrompt:string|null} |
 *                   {source:'agentBuilder', systemPrompt:string, compiledPrompt:string,
 *                    productContext:string, agentId:string, versionId:string, versionNumber:number}>}
 */
const resolveAgentPrompt = async (tenantId, { aiConfig } = {}) => {
  const stored = aiConfig !== undefined
    ? aiConfig
    : await prisma.aiConfig.findUnique({ where: { tenantId } });

  if (isProtectedTenant(tenantId)) return fromAiConfig(stored);

  let tenant;
  try {
    tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, settings: true } });
  } catch (err) {
    // Flag state unknown → behave exactly as before the builder existed.
    logger.error({ err: err?.message, tenantId }, 'Agent Builder flag lookup failed — using AiConfig');
    return fromAiConfig(stored);
  }
  if (!isAgentBuilderEnabled(tenant)) return fromAiConfig(stored);

  // From here the tenant has opted in. A failure is not papered over with the
  // legacy prompt (which may state different facts): it propagates, and the
  // worker's existing "AI service error" path hands the lead to a person.
  const version = await findLiveVersion(tenantId);
  if (!version) return fromAiConfig(stored);

  return {
    source: 'agentBuilder',
    systemPrompt: buildSystemPrompt(version),
    compiledPrompt: version.compiledPrompt,
    productContext: version.productContext,
    agentId: version.agentId,
    versionId: version.id,
    versionNumber: version.number,
  };
};

// What processMessage() calls. Returns the SAME object it was given whenever
// the answer is "AiConfig", so the flag-off path is not merely equivalent to
// the old code — it is the old code's object.
const applyAgentPrompt = async (tenantId, storedAiConfig) => {
  const resolved = await resolveAgentPrompt(tenantId, { aiConfig: storedAiConfig });
  if (resolved.source !== 'agentBuilder') return storedAiConfig;
  logger.info({ tenantId, agentId: resolved.agentId, versionNumber: resolved.versionNumber }, 'Agent Builder live version in use');
  return toRuntimeAiConfig(storedAiConfig, resolved);
};

module.exports = { resolveAgentPrompt, applyAgentPrompt };

// src/modules/agent-builder/agentBuilder.usage.js
//
// Token accounting for sandbox and test-sheet runs. Both spend real model
// tokens, so both are charged to the tenant's plan (Subscription.aiTokensUsed,
// the same counter and the same metered amount the live path uses). The
// sandbox additionally has a per-day cap so a free tenant cannot burn its
// whole month in one sitting.
'use strict';

const prisma = require('../../config/database');
const redis = require('../../config/redis');
const env = require('../../config/env');
const logger = require('../../utils/logger');
const billingService = require('../billing/billing.service');

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });

const DAILY_CAPS = () => ({
  FREE: env.AGENT_SANDBOX_DAILY_TOKENS_FREE,
  PRO: env.AGENT_SANDBOX_DAILY_TOKENS_PRO,
  ENTERPRISE: env.AGENT_SANDBOX_DAILY_TOKENS_ENTERPRISE,
});

const dailyCapFor = (tenant) => {
  const caps = DAILY_CAPS();
  return caps[tenant?.plan] ?? caps.FREE;
};

const dayKey = (now = new Date()) => now.toISOString().slice(0, 10);
const sandboxKey = (tenantId, now) => `asos:agent-sandbox:${tenantId}:${dayKey(now)}`;
const nextUtcMidnight = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

const getSandboxUsage = async (tenant, { now = new Date() } = {}) => {
  const usedToday = Number(await redis.get(sandboxKey(tenant.id, now))) || 0;
  const dailyCap = dailyCapFor(tenant);
  return { usedToday, dailyCap, remaining: Math.max(0, dailyCap - usedToday), resetsAt: nextUtcMidnight(now) };
};

// Charge the plan. Mirrors meterUsage() in services/claude.service.js.
const chargeTenantTokens = async (tenantId, metered) => {
  if (!metered) return;
  await prisma.subscription.upsert({
    where: { tenantId },
    update: { aiTokensUsed: { increment: metered } },
    create: { tenantId, aiTokensUsed: BigInt(metered) },
  });
};

const recordSandboxTokens = async (tenantId, metered, { now = new Date() } = {}) => {
  if (!metered) return;
  const key = sandboxKey(tenantId, now);
  await redis.incrby(key, metered);
  await redis.expire(key, 2 * 24 * 60 * 60);
};

// The plan's monthly limit applies to sandbox and test runs exactly as it
// does to live messages (402 when exhausted).
const assertPlanHasTokens = (tenant) => billingService.checkPlanLimits(tenant.id, 'ai_tokens', { tenant });

// The cap is checked before a turn, so the turn that crosses it still
// completes; the next one is refused.
const assertSandboxAllowed = async (tenant, opts) => {
  await assertPlanHasTokens(tenant);
  const usage = await getSandboxUsage(tenant, opts);
  if (usage.usedToday >= usage.dailyCap) {
    logger.info({ tenantId: tenant.id, event: 'agent_builder.sandbox_cap' }, 'Sandbox daily cap reached');
    throw Object.assign(
      httpError('You have used today\'s sandbox allowance. It resets at midnight UTC.', 429),
      { usage },
    );
  }
  return usage;
};

module.exports = {
  dailyCapFor, getSandboxUsage, chargeTenantTokens, recordSandboxTokens, assertPlanHasTokens, assertSandboxAllowed,
};

// src/modules/agent-builder/agentBuilder.flag.js
//
// The one place that reads or writes tenant.settings.agentBuilderEnabled.
//
// New accounts start with the Agent Builder on (newTenantSettings, applied at
// sign-up). Accounts that existed before that stay off until an operator
// turns it on (SUPERADMIN switch in the Admin Panel), and an operator can
// turn it off for anyone. A tenant admin cannot change it on their own
// account: settings.service strips the key from PUT /settings.
//
// The DSP tenant is permanently excluded. Its WhatsApp agent runs on the
// existing AiConfig path and must never be switched onto builder-managed
// prompts, so for that tenant:
//   - setAgentBuilderFlag refuses every write, and
//   - isAgentBuilderEnabled answers false even if the stored JSON says true
//     (e.g. after a hand-edit in the database).
'use strict';

const prisma = require('../../config/database');

const FLAG_KEY = 'agentBuilderEnabled';

// Hard-coded on purpose, not read from env: a missing or mistyped variable
// must not be able to lift the block.
const PROTECTED_TENANT_IDS = Object.freeze(['87bfa1b0-1774-4278-b630-d30836cf4183']);

const isProtectedTenant = (tenantId) =>
  typeof tenantId === 'string' && PROTECTED_TENANT_IDS.includes(tenantId.trim().toLowerCase());

const isAgentBuilderEnabled = (tenant) => {
  if (!tenant || isProtectedTenant(tenant.id)) return false;
  const settings = tenant.settings && typeof tenant.settings === 'object' ? tenant.settings : {};
  return settings[FLAG_KEY] === true;
};

// Settings a brand-new tenant starts with. Since the public landing page
// invites every visitor to build an agent, accounts created from now on get
// the Agent Builder without waiting for an operator. Accounts that already
// existed are not changed (switch them on in the Admin Panel), and the
// protected tenant is unaffected: it is never created through sign-up, and
// isAgentBuilderEnabled() answers false for it whatever is stored.
const newTenantSettings = () => ({ [FLAG_KEY]: true });

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });

// Operator-only. Callers are responsible for authorisation (the admin route
// is SUPERADMIN-gated); this function owns the tenant-level refusal.
const setAgentBuilderFlag = async (tenantId, enabled) => {
  if (typeof enabled !== 'boolean') throw httpError('enabled must be true or false', 422);
  if (isProtectedTenant(tenantId)) {
    throw httpError('The Agent Builder cannot be changed for this tenant', 403);
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, settings: true } });
  if (!tenant) throw httpError('Tenant not found', 404);

  const current = tenant.settings && typeof tenant.settings === 'object' ? tenant.settings : {};
  const updated = await prisma.tenant.update({
    where: { id: tenantId },
    data: { settings: { ...current, [FLAG_KEY]: enabled } },
    select: { id: true, settings: true },
  });
  return { id: updated.id, [FLAG_KEY]: isAgentBuilderEnabled(updated) };
};

module.exports = { FLAG_KEY, PROTECTED_TENANT_IDS, isProtectedTenant, isAgentBuilderEnabled, setAgentBuilderFlag, newTenantSettings };

// test/agent-builder-flag.test.js
//
// tenant.settings.agentBuilderEnabled:
//   - is off unless an operator turns it on,
//   - cannot be set by a tenant through PUT /settings (the service strips it),
//   - can never be set for the DSP tenant, and reads as off for that tenant
//     even if the stored JSON says otherwise.
//
// The HTTP layer (SUPERADMIN route, role checks) is covered against a real
// database in agent-builder-db.test.js.
'use strict';

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-only-value-not-a-real-secret-0000';
process.env.JWT_REFRESH_SECRET ||= 'test-only-value-not-a-real-secret-1111';
process.env.OPENAI_API_KEY ||= 'sk-test-placeholder-not-a-real-key';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { installFakePrisma } = require('./_fakePrisma');
const db = installFakePrisma();

const flag = require('../src/modules/agent-builder/agentBuilder.flag');
const settingsService = require('../src/modules/settings/settings.service');
const adminService = require('../src/modules/admin/admin.service');

const DSP = '87bfa1b0-1774-4278-b630-d30836cf4183';
const ACME = 'tenant-acme';

const stored = (id) => db._tables.tenant.find((t) => t.id === id).settings;

beforeEach(() => {
  for (const rows of Object.values(db._tables)) rows.length = 0;
  db._tables.tenant.push({ id: DSP, slug: 'dsp', name: 'DSP', status: 'ACTIVE', settings: { adminPhone: 'kept' } });
  db._tables.tenant.push({ id: ACME, slug: 'acme', name: 'Acme', status: 'ACTIVE', settings: { adminPhone: 'kept' } });
});

test('the flag is off by default and only the literal true turns it on', () => {
  assert.equal(flag.isAgentBuilderEnabled({ id: ACME, settings: {} }), false);
  assert.equal(flag.isAgentBuilderEnabled({ id: ACME, settings: null }), false);
  assert.equal(flag.isAgentBuilderEnabled({ id: ACME }), false);
  assert.equal(flag.isAgentBuilderEnabled(null), false);
  for (const truthy of ['true', 1, 'yes', {}]) {
    assert.equal(flag.isAgentBuilderEnabled({ id: ACME, settings: { agentBuilderEnabled: truthy } }), false);
  }
  assert.equal(flag.isAgentBuilderEnabled({ id: ACME, settings: { agentBuilderEnabled: true } }), true);
});

test('the DSP tenant id is the protected one', () => {
  assert.deepEqual([...flag.PROTECTED_TENANT_IDS], [DSP]);
  assert.equal(flag.isProtectedTenant(DSP), true);
  assert.equal(flag.isProtectedTenant(DSP.toUpperCase()), true);
  assert.equal(flag.isProtectedTenant(` ${DSP} `), true);
  assert.equal(flag.isProtectedTenant(ACME), false);
});

test('an operator can turn the flag on and off for an ordinary tenant, keeping other settings', async () => {
  assert.deepEqual(await flag.setAgentBuilderFlag(ACME, true), { id: ACME, agentBuilderEnabled: true });
  assert.deepEqual(stored(ACME), { adminPhone: 'kept', agentBuilderEnabled: true });

  assert.deepEqual(await flag.setAgentBuilderFlag(ACME, false), { id: ACME, agentBuilderEnabled: false });
  assert.deepEqual(stored(ACME), { adminPhone: 'kept', agentBuilderEnabled: false });
});

test('the flag cannot be set for the DSP tenant — not on, not off, not via the admin service', async () => {
  for (const attempt of [
    () => flag.setAgentBuilderFlag(DSP, true),
    () => flag.setAgentBuilderFlag(DSP, false),
    () => flag.setAgentBuilderFlag(DSP.toUpperCase(), true),
    () => adminService.setAgentBuilder(DSP, true),
  ]) {
    await assert.rejects(attempt, (err) => err.statusCode === 403);
  }
  assert.deepEqual(stored(DSP), { adminPhone: 'kept' }, 'DSP settings were not written');
});

test('the flag reads as off for DSP even when the stored JSON says true', () => {
  assert.equal(flag.isAgentBuilderEnabled({ id: DSP, settings: { agentBuilderEnabled: true } }), false);
});

test('a non-boolean value and an unknown tenant are rejected', async () => {
  await assert.rejects(() => flag.setAgentBuilderFlag(ACME, 'true'), (err) => err.statusCode === 422);
  await assert.rejects(() => flag.setAgentBuilderFlag(ACME, undefined), (err) => err.statusCode === 422);
  await assert.rejects(() => flag.setAgentBuilderFlag('no-such-tenant', true), (err) => err.statusCode === 404);
  assert.deepEqual(stored(ACME), { adminPhone: 'kept' });
});

test('PUT /settings cannot set the flag: the settings service strips it for every tenant', async () => {
  for (const id of [ACME, DSP]) {
    const out = await settingsService.updateSettings(id, { settings: { agentBuilderEnabled: true, quietHours: { start: 22, end: 9 } } });
    assert.equal('agentBuilderEnabled' in out.settings, false);
    assert.deepEqual(stored(id), { adminPhone: 'kept', quietHours: { start: 22, end: 9 } }, 'other keys still merge');
  }
});

test('PUT /settings cannot turn the flag off either once an operator has set it', async () => {
  await flag.setAgentBuilderFlag(ACME, true);
  await settingsService.updateSettings(ACME, { settings: { agentBuilderEnabled: false, adminPhone: 'changed' } });
  assert.deepEqual(stored(ACME), { adminPhone: 'changed', agentBuilderEnabled: true });
});

test('the admin tenant list reports the switch state, and marks the DSP tenant as locked', async () => {
  await flag.setAgentBuilderFlag(ACME, true);
  stored(DSP).agentBuilderEnabled = true; // hand-edited in the database
  const { tenants } = await adminService.listTenants({});
  const byId = Object.fromEntries(tenants.map((t) => [t.id, t.agentBuilder]));
  assert.deepEqual(byId[ACME], { enabled: true, locked: false });
  assert.deepEqual(byId[DSP], { enabled: false, locked: true });
});

test('new tenants start with the flag on; it is still read as off for the DSP tenant', () => {
  assert.deepEqual(flag.newTenantSettings(), { agentBuilderEnabled: true });
  assert.equal(flag.isAgentBuilderEnabled({ id: ACME, settings: flag.newTenantSettings() }), true);
  assert.equal(flag.isAgentBuilderEnabled({ id: DSP, settings: flag.newTenantSettings() }), false);
});

// test/users.roles.test.js
//
// Team management from inside a tenant can only hand out tenant roles. These
// routes used to pass req.body.role straight through, so a tenant admin could
// create, or promote themselves to, a platform operator (SUPERADMIN).
'use strict';

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-only-value-not-a-real-secret-0000';
process.env.JWT_REFRESH_SECRET ||= 'test-only-value-not-a-real-secret-1111';
process.env.OPENAI_API_KEY ||= 'sk-test-placeholder-not-a-real-key';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { installFakePrisma } = require('./_fakePrisma');
const db = installFakePrisma();

const svc = require('../src/modules/users/users.service');

const T = 'tenant-a';
const OTHER = 'tenant-b';
const user = (id) => db._tables.user.find((u) => u.id === id);

beforeEach(() => {
  db._tables.user.length = 0;
  db._tables.user.push(
    { id: 'admin-1', tenantId: T, email: 'admin@a.test', fullName: 'Admin', role: 'TENANT_ADMIN', isActive: true, passwordHash: 'x' },
    { id: 'agent-1', tenantId: T, email: 'agent@a.test', fullName: 'Agent', role: 'AGENT', isActive: true, passwordHash: 'x' },
    { id: 'other-1', tenantId: OTHER, email: 'agent@b.test', fullName: 'Other', role: 'AGENT', isActive: true, passwordHash: 'x' },
    { id: 'op-1', tenantId: T, email: 'op@a.test', fullName: 'Operator', role: 'SUPERADMIN', isActive: true, passwordHash: 'x' },
  );
});

const rejects = (fn, statusCode) => assert.rejects(fn, (err) => err.statusCode === statusCode);
const VALID = { email: 'New@A.test', fullName: 'New Person', role: 'AGENT', password: 'long-enough-1' };

test('an invite cannot create a platform operator or any unknown role', async () => {
  for (const role of ['SUPERADMIN', 'superadmin', 'OWNER', '', 7]) {
    await rejects(() => svc.inviteUser(T, { ...VALID, role }), 422);
  }
  assert.equal(db._tables.user.length, 4, 'nothing was created');
});

test('an invite needs a real email, a name and a password of at least 8 characters', async () => {
  await rejects(() => svc.inviteUser(T, { ...VALID, email: 'not-an-email' }), 422);
  await rejects(() => svc.inviteUser(T, { ...VALID, fullName: '  ' }), 422);
  await rejects(() => svc.inviteUser(T, { ...VALID, password: 'short' }), 422);
  await rejects(() => svc.inviteUser(T, { ...VALID, password: undefined }), 422);
  await rejects(() => svc.inviteUser(T, undefined), 422);
});

test('a valid invite creates the member in the caller\'s tenant and never returns the password hash', async () => {
  const out = await svc.inviteUser(T, VALID);
  assert.equal(out.email, 'new@a.test');
  assert.equal(out.role, 'AGENT');
  assert.equal('passwordHash' in out, false);
  const row = db._tables.user.find((u) => u.email === 'new@a.test');
  assert.equal(row.tenantId, T);
  assert.notEqual(row.passwordHash, VALID.password);
  await rejects(() => svc.inviteUser(T, VALID), 409);
});

test('a role change cannot grant SUPERADMIN, and does not leak the password hash', async () => {
  await rejects(() => svc.updateRole(T, 'agent-1', 'SUPERADMIN', 'admin-1'), 422);
  assert.equal(user('agent-1').role, 'AGENT');

  const out = await svc.updateRole(T, 'agent-1', 'TENANT_ADMIN', 'admin-1');
  assert.equal(out.role, 'TENANT_ADMIN');
  assert.equal('passwordHash' in out, false);
});

test('nobody changes their own role, another tenant\'s member, or an operator', async () => {
  await rejects(() => svc.updateRole(T, 'admin-1', 'AGENT', 'admin-1'), 400);
  await rejects(() => svc.updateRole(T, 'other-1', 'TENANT_ADMIN', 'admin-1'), 404);
  await rejects(() => svc.updateRole(T, 'op-1', 'AGENT', 'admin-1'), 404);
  await rejects(() => svc.removeUser(T, 'op-1', 'admin-1'), 404);
  await rejects(() => svc.removeUser(T, 'other-1', 'admin-1'), 404);
  assert.equal(user('op-1').role, 'SUPERADMIN');
  assert.equal(user('other-1').isActive, true);
});

test('the last active admin cannot be demoted', async () => {
  await svc.updateRole(T, 'agent-1', 'TENANT_ADMIN', 'admin-1');
  await svc.updateRole(T, 'admin-1', 'AGENT', 'agent-1');           // two admins: allowed
  await rejects(() => svc.updateRole(T, 'agent-1', 'AGENT', 'admin-1'), 409); // now the only one
  assert.equal(user('agent-1').role, 'TENANT_ADMIN');
});

test('removing a member deactivates them and returns no password hash', async () => {
  const out = await svc.removeUser(T, 'agent-1', 'admin-1');
  assert.equal(out.isActive, false);
  assert.equal('passwordHash' in out, false);
  await rejects(() => svc.removeUser(T, 'admin-1', 'admin-1'), 400);
});

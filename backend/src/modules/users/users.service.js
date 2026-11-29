// src/modules/users/users.service.js

const prisma = require('../../config/database');
const bcrypt = require('bcryptjs');
const { z } = require('zod');

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });

// The only roles a tenant admin may hand out. SUPERADMIN is a platform role
// and must never be reachable from a tenant-scoped route: these endpoints
// used to pass req.body.role straight to Prisma, so any tenant admin could
// invite, or promote themselves to, a platform operator.
const ASSIGNABLE_ROLES = ['TENANT_ADMIN', 'AGENT'];
const roleSchema = z.enum(ASSIGNABLE_ROLES);

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  fullName: z.string().trim().min(1).max(120),
  role: roleSchema.default('AGENT'),
  password: z.string().min(8).max(200),
});

const parse = (schema, input) => {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw httpError(`${issue.path.join('.') || 'value'}: ${issue.message}`, 422);
};

// Never select passwordHash in anything that is returned to a client.
const PUBLIC_USER = { id: true, email: true, fullName: true, role: true, isActive: true, lastLoginAt: true, createdAt: true };

const listUsers = async (tenantId) => {
  return prisma.user.findMany({
    where: { tenantId },
    select: PUBLIC_USER,
    orderBy: { createdAt: 'asc' },
  });
};

// Minimal directory for non-admin roles — just enough to populate "assign
// to" dropdowns, without exposing emails, roles, or login metadata.
const listAgentDirectory = async (tenantId) => {
  return prisma.user.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, fullName: true },
    orderBy: { fullName: 'asc' },
  });
};

// No email is sent. The admin sets a starting password and passes it on;
// the member can change it under Settings → Account.
const inviteUser = async (tenantId, input) => {
  const { email, fullName, role, password } = parse(inviteSchema, input || {});

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw httpError('Email already registered', 409);

  const passwordHash = await bcrypt.hash(password, 12);

  return prisma.user.create({
    data: { tenantId, email, fullName, role, passwordHash },
    select: PUBLIC_USER,
  });
};

const activeAdminCount = (tenantId) =>
  prisma.user.count({ where: { tenantId, role: 'TENANT_ADMIN', isActive: true } });

const updateRole = async (tenantId, userId, role, requestingUserId) => {
  const newRole = parse(roleSchema, role);
  if (userId === requestingUserId) throw httpError('You cannot change your own role', 400);

  const user = await prisma.user.findFirst({ where: { id: userId, tenantId } });
  if (!user) throw httpError('User not found', 404);
  // A platform operator is not managed from inside a tenant.
  if (user.role === 'SUPERADMIN') throw httpError('User not found', 404);
  if (user.role === 'TENANT_ADMIN' && newRole !== 'TENANT_ADMIN' && user.isActive && (await activeAdminCount(tenantId)) <= 1) {
    throw httpError('A workspace needs at least one admin', 409);
  }

  return prisma.user.update({ where: { id: userId }, data: { role: newRole }, select: PUBLIC_USER });
};

const removeUser = async (tenantId, userId, requestingUserId) => {
  if (userId === requestingUserId) throw httpError('Cannot remove yourself', 400);
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId } });
  if (!user || user.role === 'SUPERADMIN') throw httpError('User not found', 404);
  return prisma.user.update({ where: { id: userId }, data: { isActive: false }, select: PUBLIC_USER });
};

const updateProfile = async (userId, { fullName, password }) => {
  const data = {};
  if (fullName) data.fullName = fullName;
  if (password) data.passwordHash = await bcrypt.hash(password, 12);
  return prisma.user.update({
    where: { id: userId },
    data,
    select: { id: true, email: true, fullName: true, role: true },
  });
};

module.exports = { ASSIGNABLE_ROLES, listUsers, listAgentDirectory, inviteUser, updateRole, removeUser, updateProfile };

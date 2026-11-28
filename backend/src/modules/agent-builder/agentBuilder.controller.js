// src/modules/agent-builder/agentBuilder.controller.js
'use strict';

const svc = require('./agentBuilder.service');
const { success, created } = require('../../utils/response');

const canEdit = (req) => req.user?.role === 'TENANT_ADMIN';

const handle = (fn) => async (req, res, next) => {
  try { return await fn(req, res); } catch (err) { return next(err); }
};

// The dashboard probes this to decide whether to show the sidebar item. It
// sits behind the same gate as everything else, so flag off → 404.
const access = handle(async (req, res) => success(res, {
  enabled: true, canEdit: canEdit(req), canPublish: canEdit(req),
}));

const templates   = handle(async (req, res) => success(res, await svc.listTemplates()));
const list        = handle(async (req, res) => success(res, await svc.listAgents(req.tenantId)));
const getOne      = handle(async (req, res) => success(res, await svc.getAgent(req.tenantId, req.params.id)));
const create      = handle(async (req, res) => created(res, await svc.createAgent(req.tenantId, req.body || {}, { userId: req.user.id }), 'Agent created'));
const rename      = handle(async (req, res) => success(res, await svc.renameAgent(req.tenantId, req.params.id, req.body || {}), 'Agent updated'));
const remove      = handle(async (req, res) => success(res, await svc.deleteAgent(req.tenantId, req.params.id), 'Agent deleted'));
const versions    = handle(async (req, res) => success(res, await svc.listVersions(req.tenantId, req.params.id)));
const version     = handle(async (req, res) => success(res, await svc.getVersion(req.tenantId, req.params.id, req.params.versionId)));
const saveVersion = handle(async (req, res) => created(res, await svc.createVersion(req.tenantId, req.params.id, req.body || {}, { userId: req.user.id }), 'Version saved'));

// Sandbox: model only. Never sends WhatsApp, never writes a lead/contact/message.
const sandbox      = handle(async (req, res) => success(res, await svc.sandboxTurn(req.agentBuilderTenant, req.params.id, req.body || {})));
const sandboxUsage = handle(async (req, res) => success(res, await svc.sandboxUsage(req.agentBuilderTenant)));

// Test sheet. Runs are queued; the worker fills in the result.
const tests = require('./agentBuilder.tests');
const getTests = handle(async (req, res) => success(res, await tests.listCases(req.tenantId, req.params.id)));
const putTests = handle(async (req, res) => success(res, await tests.replaceCases(req.tenantId, req.params.id, req.body || {}), 'Test sheet saved'));
const runTests = handle(async (req, res) => success(res, await tests.startRun(req.agentBuilderTenant, req.params.id, req.body || {}, { userId: req.user.id }), 'Test run queued', 202));
const listRuns = handle(async (req, res) => success(res, await tests.listRuns(req.tenantId, req.params.id, { versionId: req.query.versionId || null })));
const getRun   = handle(async (req, res) => success(res, await tests.getRun(req.tenantId, req.params.id, req.params.runId)));

// Publish / rollback / pause / resume — the only actions that change what
// customers receive. Admin-only (see routes).
const pub = require('./agentBuilder.publish');
const by = (req) => ({ userId: req.user.id });
const publish  = handle(async (req, res) => success(res, await pub.publish(req.tenantId, req.params.id, req.body || {}, by(req)), 'Version published'));
const rollback = handle(async (req, res) => success(res, await pub.rollback(req.tenantId, req.params.id, req.body || {}, by(req)), 'Rolled back'));
const pause    = handle(async (req, res) => success(res, await pub.pause(req.tenantId, req.params.id, by(req)), 'Agent paused'));
const resume   = handle(async (req, res) => success(res, await pub.resume(req.tenantId, req.params.id, by(req)), 'Agent resumed'));

module.exports = { publish, rollback, pause, resume, getTests, putTests, runTests, listRuns, getRun, sandbox, sandboxUsage, access, templates, list, getOne, create, rename, remove, versions, version, saveVersion };

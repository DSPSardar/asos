// src/modules/agent-builder/agentBuilder.routes.js
//
// Mounted at /api/v1/agents. Every route is behind requireAgentBuilder, so
// with tenant.settings.agentBuilderEnabled off they all answer 404.
// TENANT_ADMIN can do everything; AGENT can read and use the sandbox but
// cannot change anything.
'use strict';

const { Router } = require('express');
const ctrl = require('./agentBuilder.controller');
const { authenticate, authorize } = require('../../middleware/auth.middleware');
const { requireActiveTenant } = require('../../middleware/tenant.middleware');
const { requireAgentBuilder } = require('./agentBuilder.middleware');

const router = Router();
router.use(authenticate, requireAgentBuilder, requireActiveTenant);

const adminOnly = authorize('TENANT_ADMIN');

router.get('/access',                     ctrl.access);
router.get('/templates',                  ctrl.templates);

router.get('/sandbox/usage',              ctrl.sandboxUsage);

router.get('/',                           ctrl.list);
router.post('/',               adminOnly, ctrl.create);
router.get('/:id',                        ctrl.getOne);
router.patch('/:id',           adminOnly, ctrl.rename);
router.delete('/:id',          adminOnly, ctrl.remove);

router.get('/:id/versions',               ctrl.versions);
router.post('/:id/versions',   adminOnly, ctrl.saveVersion);
router.get('/:id/versions/:versionId',    ctrl.version);

// Sandbox — open to AGENT as well as TENANT_ADMIN.
router.post('/:id/sandbox',               ctrl.sandbox);

// Test sheet — reading is open to AGENT; editing and running cost tokens
// and are admin-only.
router.get('/:id/tests',                  ctrl.getTests);
router.put('/:id/tests',       adminOnly, ctrl.putTests);
router.post('/:id/tests/run',  adminOnly, ctrl.runTests);
router.get('/:id/tests/runs',             ctrl.listRuns);
router.get('/:id/tests/runs/:runId',      ctrl.getRun);

// Going live — TENANT_ADMIN only. AGENT gets 403.
router.post('/:id/publish',    adminOnly, ctrl.publish);
router.post('/:id/rollback',   adminOnly, ctrl.rollback);
router.post('/:id/pause',      adminOnly, ctrl.pause);
router.post('/:id/resume',     adminOnly, ctrl.resume);

module.exports = router;

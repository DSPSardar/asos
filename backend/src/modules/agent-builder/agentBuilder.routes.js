// src/modules/agent-builder/agentBuilder.routes.js
//
// Mounted at /api/v1/agents. Every route is behind requireAgentBuilder, so
// with tenant.settings.agentBuilderEnabled off they all answer 404.
// TENANT_ADMIN can do everything; AGENT can read (and, in later steps, use
// the sandbox) but cannot change anything.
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

router.get('/',                           ctrl.list);
router.post('/',               adminOnly, ctrl.create);
router.get('/:id',                        ctrl.getOne);
router.patch('/:id',           adminOnly, ctrl.rename);
router.delete('/:id',          adminOnly, ctrl.remove);

router.get('/:id/versions',               ctrl.versions);
router.post('/:id/versions',   adminOnly, ctrl.saveVersion);
router.get('/:id/versions/:versionId',    ctrl.version);

module.exports = router;

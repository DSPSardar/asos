// src/modules/agent-builder/agentBuilder.middleware.js
//
// Gate for every Agent Builder route. With the flag off (the default, and
// always for the DSP tenant) the routes answer 404 — indistinguishable from
// routes that do not exist.
'use strict';

const prisma = require('../../config/database');
const { error } = require('../../utils/response');
const { isAgentBuilderEnabled } = require('./agentBuilder.flag');

const requireAgentBuilder = async (req, res, next) => {
  try {
    if (!req.tenantId) return error(res, 'Not found', 404);
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.tenantId },
      select: { id: true, plan: true, settings: true },
    });
    if (!isAgentBuilderEnabled(tenant)) return error(res, 'Not found', 404);
    req.agentBuilderTenant = tenant;
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = { requireAgentBuilder };

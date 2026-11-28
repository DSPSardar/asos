// src/workers/agentTest.worker.js
//
// Runs Agent Builder test sheets off the asos-agent-tests queue.
//
// Every job runs inside requestContext.run({ tenantId }) — the same
// AsyncLocalStorage the API and the message worker use — so each query is
// scoped to the job's tenant by Postgres row-level security. tenantId comes
// from job.data, which the API wrote from the authenticated request.
//
// A test run calls the model only: it reuses the sandbox runner, which sends
// nothing on WhatsApp and writes no lead, contact or message.
//
// Started from the API process (server.js) so no new deployable service is
// needed. It can also run on its own:  node src/workers/agentTest.worker.js
'use strict';

const { Worker } = require('bullmq');
const redis = require('../config/redis');
const logger = require('../utils/logger');
const { requestContext } = require('../middleware/requestContext.middleware');
const { AGENT_TEST_QUEUE } = require('../queues/agentTest.queue');
const tests = require('../modules/agent-builder/agentBuilder.tests');

const processJob = (job) => requestContext.run(
  { requestId: `agent-test_${job.id}`, tenantId: job.data?.tenantId || '' },
  async () => tests.executeRun({ tenantId: job.data?.tenantId, runId: job.data?.runId }),
);

let worker = null;
const start = () => {
  if (worker) return worker;
  worker = new Worker(AGENT_TEST_QUEUE, processJob, { connection: redis, concurrency: 2 });
  worker.on('failed', (job, err) => {
    logger.error({ err: err?.message, jobId: job?.id }, 'Agent test run job failed');
    if (!job?.data?.tenantId || !job?.data?.runId) return;
    requestContext.run(
      { requestId: `agent-test_${job.id}_failed`, tenantId: job.data.tenantId },
      async () => tests.failRun(job.data, 'The test run stopped unexpectedly. Please run the tests again.'),
    ).catch((e) => logger.warn({ err: e?.message }, 'Could not mark agent test run as failed'));
  });
  logger.info('Agent test worker started');
  return worker;
};

const stop = async () => { if (worker) { await worker.close(); worker = null; } };

if (require.main === module) start();

module.exports = { start, stop, processJob };

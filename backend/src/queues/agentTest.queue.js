// src/queues/agentTest.queue.js
//
// Queue for Agent Builder test-sheet runs. Deliberately its own queue: it
// shares nothing with asos-messages, so a long test run can never delay or
// fail an inbound WhatsApp message. The Queue is created on first use so
// merely requiring this file opens no Redis connection.
'use strict';

const { Queue } = require('bullmq');
const redis = require('../config/redis');

const AGENT_TEST_QUEUE = 'asos-agent-tests';

let queue = null;
const getQueue = () => {
  if (!queue) {
    queue = new Queue(AGENT_TEST_QUEUE, {
      connection: redis,
      defaultJobOptions: {
        // One attempt: a retry would run the model again and charge the
        // tenant twice. A failed run is reported; the owner re-runs it.
        attempts: 1,
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 200 },
      },
    });
  }
  return queue;
};

// tenantId rides in job.data so the worker can set the RLS context from it,
// the same way the message worker does.
const publishAgentTestRun = ({ tenantId, runId }) =>
  getQueue().add('agent-test-run', { tenantId, runId }, { jobId: `agent-test-run_${runId}` });

module.exports = { AGENT_TEST_QUEUE, publishAgentTestRun };

// src/modules/agent-builder/agentBuilder.sandbox.js
//
// Runs one turn of a chosen agent version against a pretend customer.
//
// What it does: calls the same Qualifier and Closer the live path uses, with
// the version's prompt in the business-context slot, and reports the reply
// plus what the live path would have decided (score, signal, handoff).
//
// What it never does — by construction, not by flag:
//   - it does not import or call the WhatsApp service or any outbound sender;
//   - it creates no contact, lead, conversation, message, activity or
//     AI-log row: the "customer" below is a plain object that exists only for
//     the duration of the call, and the thread is whatever the caller passes;
//   - it does not record knowledge gaps;
//   - payment details never reach the model: the tenant's configured
//     instructions are redacted from the thread, and a message carrying them
//     is refused.
// The only writes are token accounting, done by the caller (see
// agentBuilder.usage.js).
'use strict';

const claudeService = require('../../services/claude.service');
const escalation = require('../../services/agent-guards/escalation');
const kgSvc = require('../knowledge-gaps/knowledge-gaps.service');
const { sanitizeHistoryForAI } = require('../../utils/aiHistory');
const { toRuntimeAiConfig } = require('./agentBuilder.compile');

const MAX_MESSAGE = 2000;
const MAX_THREAD = 40;
const SENDERS = ['CONTACT', 'AI'];
const SENTIMENTS = ['POSITIVE', 'NEUTRAL', 'NEGATIVE'];

const httpError = (message, statusCode) => Object.assign(new Error(message), { statusCode, expose: true });

const cleanMessage = (message) => {
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) throw httpError('Type a message to send to the agent', 422);
  if (text.length > MAX_MESSAGE) throw httpError(`Messages can be at most ${MAX_MESSAGE} characters`, 422);
  return text;
};

const cleanThread = (thread) => {
  if (thread == null) return [];
  if (!Array.isArray(thread) || thread.length > MAX_THREAD) throw httpError(`The thread can hold at most ${MAX_THREAD} messages`, 422);
  return thread.map((m) => {
    const content = typeof m?.content === 'string' ? m.content.trim() : '';
    if (!SENDERS.includes(m?.sender) || !content || content.length > MAX_MESSAGE) throw httpError('Invalid thread', 422);
    return { sender: m.sender, content };
  });
};

// Our own wording for the keyword escalations: the shared module's reason
// strings are written for one business and name a person.
const HARD_HANDOFF_REASONS = {
  refund_dispute: 'Refund or payment dispute — a person is needed',
  complaint_legal: 'Complaint or legal issue — a person is needed',
  human_requested: 'The customer asked to speak to a person',
};

// A stand-in for the lead the prompts describe. Never persisted.
const fakeCustomer = (tenantId) => ({
  lead: { id: 'sandbox', tenantId, stage: 'NEW', aiScore: 0, scoreLabel: 'COLD', qualificationData: {} },
  contact: { id: 'sandbox', name: 'Sandbox customer' },
});

const handoffOutcome = (reason, extra = {}) => ({
  reply: null, handoff: true, handoffReason: reason,
  score: null, leadStatus: null, intent: null, sentiment: null, signalType: null,
  nextAction: null, closingType: null, wouldSendPaymentDetails: false, knowledgeGap: null,
  tokensUsed: 0, meteredTokens: 0, ...extra,
});

/**
 * One sandbox turn. Mirrors the decision order of claudeService.processMessage:
 * hard escalation → Qualifier → handoff gate → Closer.
 *
 * @param {object} args
 * @param {string} args.tenantId
 * @param {object} args.version        { compiledPrompt, productContext }
 * @param {object|null} args.aiConfig  the tenant's stored AiConfig, if any
 * @param {string} args.message        what the pretend customer says now
 * @param {Array}  args.thread         earlier turns, [{ sender, content }]
 * @param {string|null} args.lastSentiment  sentiment of the previous customer turn
 */
const runTurn = async ({ tenantId, version, aiConfig = null, message, thread = [], lastSentiment = null }) => {
  const newMessage = cleanMessage(message);
  const history = cleanThread(thread);

  const paymentDetails = aiConfig?.paymentDetails?.trim() || null;
  if (paymentDetails && newMessage.includes(paymentDetails)) {
    throw httpError('Payment details cannot be sent to the sandbox.', 422);
  }
  const messageHistory = sanitizeHistoryForAI(history, paymentDetails);

  // 0. Keyword escalation: refund / legal / "talk to a human" → human, no model call.
  const hard = escalation.detectHardEscalation(newMessage);
  if (hard.escalate) return handoffOutcome(HARD_HANDOFF_REASONS[hard.kind] || 'A person is needed', { handoffKind: hard.kind });

  const runtimeConfig = toRuntimeAiConfig(aiConfig, version);
  const { lead, contact } = fakeCustomer(tenantId);

  // 1. Qualifier
  const qualifier = await claudeService.runQualifier({
    tenantId, aiConfig: runtimeConfig, lead, contact, messageHistory, newMessage,
  });

  const scored = {
    score: qualifier.score,
    leadStatus: qualifier.lead_status,
    intent: qualifier.intent,
    sentiment: qualifier.sentiment,
    signalType: qualifier.signal_type && qualifier.signal_type !== 'NONE' ? qualifier.signal_type : null,
    nextAction: qualifier.next_action,
  };
  const qualifierTokens = { tokensUsed: qualifier._tokens || 0, meteredTokens: qualifier._metered || 0 };

  // 2. Handoff gate — same two triggers as the live path.
  const previous = SENTIMENTS.includes(lastSentiment) ? lastSentiment : null;
  if (escalation.isConsecutiveNegative(previous, qualifier.sentiment)) {
    return handoffOutcome('Two consecutive negative messages — human required', { ...scored, ...qualifierTokens, handoffKind: 'negative_sentiment' });
  }
  if (qualifier.is_enrollment_confirmed === true) {
    return handoffOutcome('Customer confirmed they want to go ahead — handed to the team', { ...scored, ...qualifierTokens, handoffKind: 'confirmed' });
  }

  // 3. Closer (with the tenant's admin-verified Q&As, read-only, as live)
  let resolvedQAs = [];
  try { resolvedQAs = await kgSvc.getResolvedQAs(tenantId); } catch (_) { /* non-blocking, as on the live path */ }

  const closer = await claudeService.runCloser({
    tenantId, aiConfig: runtimeConfig, lead, contact, messageHistory, newMessage,
    qualifierOutput: qualifier, resolvedQAs,
  });

  return {
    reply: closer.reply_message || null,
    handoff: false,
    handoffReason: null,
    ...scored,
    closingType: closer.closing_type,
    wouldSendPaymentDetails: closer.send_payment_details === true,
    knowledgeGap: closer.knowledge_gap || null,
    tokensUsed: qualifierTokens.tokensUsed + (closer._tokens || 0),
    meteredTokens: qualifierTokens.meteredTokens + (closer._metered || 0),
  };
};

module.exports = { runTurn, MAX_MESSAGE, MAX_THREAD };

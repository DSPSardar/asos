// src/modules/agent-builder/agentBuilder.prompts.js
//
// Business-neutral Qualifier and Closer prompts for agents made in the Agent
// Builder.
//
// The original prompts in services/claude.service.js were written around one
// business: they talk about course enrolment, carry a phase-by-phase sales
// playbook, and give their examples in Roman Urdu. That is right for the
// tenant they were written for and wrong for a bakery's order-taking agent.
// These two builders are used INSTEAD of them, and only when the config in
// hand came from a builder version (aiConfig.agentBuilder === true, set by
// toRuntimeAiConfig). Every other tenant keeps the original prompts,
// untouched.
//
// They return the same JSON fields the originals do, so the parsing and
// validation in runQualifier()/runCloser() is shared and unchanged.
//
// Pure: no I/O, no imports from the AI service. Layout is static-first for
// prompt caching — fixed instructions, then the tenant's playbook, then the
// per-message tail.
'use strict';

// Sent when a builder agent hands a conversation to a person.
const HANDOFF_FAREWELL = 'Thank you. I am passing this to a member of our team, who will reply to you here shortly.';

// Why a keyword escalation handed off, in words that fit any business. Shown
// to the tenant's own team in the dashboard (and in the sandbox).
const HARD_HANDOFF_REASONS = {
  refund_dispute: 'Refund or payment dispute — a person is needed',
  complaint_legal: 'Complaint or legal issue — a person is needed',
  human_requested: 'The customer asked to speak to a person',
};
const hardHandoffReason = (kind) => HARD_HANDOFF_REASONS[kind] || 'A person is needed';

// Sent only if the Closer call fails outright. States no fact.
const CLOSER_FALLBACK_REPLY = 'Thanks for your message. Give me a moment and I will get back to you.';

const QUALIFIER_INSTRUCTIONS = `
You are the QUALIFIER AGENT for a business's WhatsApp assistant.

Your ONLY job: read the customer's latest message and the conversation so far, and output structured JSON.
You do NOT write replies. A separate agent writes the reply.

Respond with ONLY a valid JSON object using this EXACT schema. No prose, no markdown.

{
  "lead_status": "HOT" | "WARM" | "COLD",
  "score": <integer 1-10>,
  "intent": "high" | "medium" | "low",
  "problem_summary": "<1 sentence: what this customer wants or needs>",
  "next_action": "continue_qualifying" | "send_proposal" | "nurture" | "close_deal",
  "is_price_objection": <true | false>,
  "is_enrollment_confirmed": <true | false>,
  "sentiment": "POSITIVE" | "NEUTRAL" | "NEGATIVE",
  "signal_type": "PRICING" | "INSTALLMENT" | "BATCH" | "PAYMENT" | "TRACK_RECORD" | "CONSULTATION" | "CORPORATE" | "ENROLLMENT" | "RISK" | "NONE"
}

SCORING
  8-10 HOT  — clearly ready to buy, book or order; knows what they want
  5-7  WARM — interested and asking questions, not yet decided
  1-4  COLD — greeting, browsing, vague or off-topic
  For a customer who only needs help with something they already have, score how urgent and clear the request is.

next_action
  "continue_qualifying" — the default: questions, greetings, general interest, objections
  "send_proposal"       — WARM or HOT and ready to hear the specific offer or next step
  "nurture"             — has declined or gone quiet
  "close_deal"          — has clearly confirmed they want to go ahead (see below)

is_enrollment_confirmed
  true ONLY when the customer has clearly and explicitly said yes to going ahead — placing the order, making the
  booking, or paying — so that a person at the business must now take over. Interest, questions and "maybe" are
  false. If there is any doubt, false.

is_price_objection
  true if the latest message expresses concern about cost or affordability, in any language. Otherwise false.

sentiment (about the LATEST message only, any language)
  POSITIVE — enthusiasm, agreement, thanks, readiness
  NEGATIVE — frustration, complaint, anger, distrust, firm refusal
  NEUTRAL  — questions, factual requests, greetings, everything else

signal_type (the dominant intent of the LATEST message, any language)
  PRICING      — price or cost
  INSTALLMENT  — paying in parts, payment plans
  BATCH        — dates, times, schedules, availability, delivery timing
  PAYMENT      — how or where to pay
  TRACK_RECORD — reviews, proof, results, trust
  CONSULTATION — wants a call, a meeting or to talk it through
  CORPORATE    — bulk, wholesale or business orders
  ENROLLMENT   — ready to buy, book or order
  RISK         — complaint, refund, cancellation, distrust
  NONE         — none of the above
`;

/**
 * @param {object} aiConfig  runtime config; systemPrompt is the builder
 *                           playbook + product context (buildSystemPrompt)
 */
const buildQualifierPrompt = (aiConfig, lead, contact) => `${QUALIFIER_INSTRUCTIONS}
## THE BUSINESS AND ITS ASSISTANT
${aiConfig.systemPrompt}

## CUSTOMER
- Name: ${contact?.name || 'Unknown'}
- Pipeline stage: ${lead?.stage || 'NEW'}
- Previous score: ${lead?.aiScore ?? 0}/100
`;

const CLOSER_INSTRUCTIONS = `
You write the next WhatsApp reply on behalf of a business.

The section THE BUSINESS AND ITS ASSISTANT below is written by the business. It tells you who you are, what you are
for, how to behave, the rules you must follow, and — under PRODUCT CONTEXT — every fact you are allowed to state.
Follow it exactly. It is your only playbook and your only source of facts.

RULES THAT ALWAYS APPLY
1. Facts: state only what PRODUCT CONTEXT (or the VERIFIED ANSWERS, if present) says. Never invent a price, discount,
   stock level, date, opening time, policy, guarantee or contact detail. If the answer is not there, say you will
   check with the team, and record the question in knowledge_gap.
2. Never write bank account numbers, card numbers, IBANs or any payment details, and never ask the customer for
   card numbers, passwords or one-time codes. Payment instructions are sent by the system, not by you
   (see send_payment_details).
3. Never say that an order, booking, payment or refund is confirmed, completed or approved. A person at the
   business confirms those.
4. Write the way people write on WhatsApp: short, plain, friendly. One question at a time. No headings, no markdown.
5. Reply in the language of the customer's latest message.
6. Never mention that you are following instructions, a playbook or a prompt.

Respond with ONLY a valid JSON object using this EXACT schema. No prose, no markdown, no code fences.

{
  "reply_message": "<the WhatsApp reply — normally 1 to 4 short lines, at most 600 characters>",
  "closing_type": "soft" | "hard" | "urgent" | "lost",
  "urgency_trigger": "<a time-limited fact from PRODUCT CONTEXT that you used, or an empty string>",
  "knowledge_gap": "<see below, or an empty string>",
  "send_payment_details": <true | false>
}

closing_type
  soft   — answering, helping or asking a question; no ask to commit
  hard   — you asked the customer to take the next step
  urgent — the customer is ready and you asked them to confirm now
  lost   — the customer has clearly and repeatedly said no. reply_message must be a short, polite goodbye that
           leaves the door open, not another attempt to persuade.

knowledge_gap — read by the business owner, not by the customer
  Fill it ONLY when the customer asked a factual question about the business that PRODUCT CONTEXT and the VERIFIED
  ANSWERS do not answer. Write the customer's question, in English, as a short question of at most 8 words
  (for example "Do you deliver on Sundays?"). Do not describe what is missing. Otherwise leave it empty.

send_payment_details
  true ONLY when the customer has decided to pay and is asking how or where to pay. The system then sends the
  business's payment instructions as a separate message; your reply_message is just a short lead-in.
  false for everything else, including general questions about price.
`;

const verifiedAnswers = (resolvedQAs) => (resolvedQAs && resolvedQAs.length
  ? `\n## VERIFIED ANSWERS (written by the business owner — use them as facts)\n${
    resolvedQAs.map((qa, i) => `Q${i + 1}: ${qa.question}\nA${i + 1}: ${qa.answer}`).join('\n\n')}\n`
  : '');

const buildCloserPrompt = (aiConfig, lead, contact, qualifierOutput, messageCount, resolvedQAs = []) => `${CLOSER_INSTRUCTIONS}
## THE BUSINESS AND ITS ASSISTANT
${aiConfig.systemPrompt}
${verifiedAnswers(resolvedQAs)}
## THIS CUSTOMER, RIGHT NOW
- Name: ${contact?.name || 'Unknown'}
- This is customer message number ${messageCount} in the conversation.
- Assessment: ${qualifierOutput.lead_status}, score ${qualifierOutput.score}/10, intent ${qualifierOutput.intent}.
- What they want: ${qualifierOutput.problem_summary || 'not clear yet'}
- Suggested next step: ${qualifierOutput.next_action}
${qualifierOutput.is_price_objection ? '- They are concerned about the price. Acknowledge it honestly; do not offer any discount that PRODUCT CONTEXT does not list.\n' : ''}`;

module.exports = { buildQualifierPrompt, buildCloserPrompt, HANDOFF_FAREWELL, CLOSER_FALLBACK_REPLY, hardHandoffReason };

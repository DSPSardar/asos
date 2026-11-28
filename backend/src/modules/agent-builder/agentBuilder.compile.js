// src/modules/agent-builder/agentBuilder.compile.js
//
// Pure functions that turn the builder's seven-part job description into the
// text the model sees. No database, no I/O — everything here is deterministic
// so a saved version always compiles to the same prompt, and the sandbox, the
// test sheet and the live path all build the final prompt the same way.
'use strict';

const { z } = require('zod');
const { JOB_DESCRIPTION_PARTS } = require('./agentTemplates.data');

const LIMITS = Object.freeze({
  text: 1000,           // role, goal, audience, tone
  listItems: 20,        // steps, rules
  listItem: 500,
  examples: 10,
  exampleCustomer: 500,
  exampleAgent: 1000,
  productContext: 20000,
  name: 80,
  note: 280,
});

const line = (max) => z.string().trim().min(1).max(max);

const jobDescriptionSchema = z.object({
  role:     line(LIMITS.text),
  goal:     line(LIMITS.text),
  audience: line(LIMITS.text),
  tone:     line(LIMITS.text),
  steps:    z.array(line(LIMITS.listItem)).min(1).max(LIMITS.listItems),
  rules:    z.array(line(LIMITS.listItem)).min(1).max(LIMITS.listItems),
  examples: z.array(z.object({
    customer: line(LIMITS.exampleCustomer),
    agent:    line(LIMITS.exampleAgent),
  }).strict()).max(LIMITS.examples).default([]),
}).strict();

// Returns the seven parts in canonical key order with whitespace trimmed, so
// two saves of the same content are byte-identical.
const normalizeJobDescription = (input) => {
  const parsed = jobDescriptionSchema.parse(input);
  return Object.fromEntries(JOB_DESCRIPTION_PARTS.map((part) => [part, parsed[part]]));
};

const section = (title, body) => `${title}\n${body}`;

const compilePrompt = (jobDescription) => {
  const jd = normalizeJobDescription(jobDescription);
  const parts = [
    section('YOUR ROLE', jd.role),
    section('YOUR GOAL', jd.goal),
    section('WHO YOU ARE TALKING TO', jd.audience),
    section('TONE', jd.tone),
    section('HOW TO HANDLE A CONVERSATION', jd.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')),
    section('RULES YOU MUST FOLLOW', jd.rules.map((r) => `- ${r}`).join('\n')),
  ];
  if (jd.examples.length) {
    parts.push(section(
      'EXAMPLE EXCHANGES (for style only, never as facts)',
      jd.examples.map((e) => `Customer: ${e.customer}\nYou: ${e.agent}`).join('\n\n'),
    ));
  }
  return parts.join('\n\n');
};

const NO_PRODUCT_CONTEXT =
  'No product context has been provided yet. Do not state any fact about products, services, prices, ' +
  'availability or policies. Say you will check with the team.';

// The shared Qualifier and Closer prompts were written around one business
// and carry a generic sales playbook of their own. They also state that a
// playbook found in the business-context slot overrides it — this preamble
// claims that override explicitly, so a Support or Booking agent is not
// pulled back into a sales script.
const PLAYBOOK_PREAMBLE =
  'AGENT PLAYBOOK\n' +
  'This playbook was written by the business you work for. It overrides any generic playbook, phase script, ' +
  'example or assumption elsewhere in this prompt wherever they differ. Do not mention courses, enrolment, ' +
  'seats, batches, fees or any product unless it appears in the PRODUCT CONTEXT below.';

// The single string that fills the "business context" slot of the shared
// Qualifier and Closer prompts. Used by the sandbox, the test sheet and the
// live path alike — there is deliberately only one way to build it.
const buildSystemPrompt = ({ compiledPrompt, productContext }) =>
  `${PLAYBOOK_PREAMBLE}\n\n${compiledPrompt}\n\n` +
  section('PRODUCT CONTEXT (your only source of facts about the business)', (productContext || '').trim() || NO_PRODUCT_CONTEXT);

// The AiConfig-shaped object the shared agents expect, for a builder version.
// Starts from the tenant's stored config (model limits, handoff rules) and
// replaces the prompt. The legacy closing script belongs to the old prompt,
// and payment fields are dropped so they can never ride along to a model.
const toRuntimeAiConfig = (storedAiConfig, version) => {
  const { paymentDetails: _pd, paymentProofMessage: _ppm, ...rest } = storedAiConfig || {};
  return { handoffRules: {}, ...rest, systemPrompt: buildSystemPrompt(version), closingScript: null };
};

// ── Payment-detail guard ─────────────────────────────────────────────
// Bank and payment details are never stored in the builder tables and never
// sent to the model: they live in AiConfig.paymentDetails and the worker
// sends them verbatim. This check refuses text that looks like it carries
// them. It is a heuristic, not a proof — it looks for IBANs, card numbers
// (Luhn-valid 13–19 digit runs) and long digit runs next to banking words.
// A plain phone number or order number on its own is allowed.
const IBAN = /\b[A-Z]{2}\d{2}[ -]?(?:[A-Z0-9]{4}[ -]?){2,7}[A-Z0-9]{1,4}\b/;
const BANK_WORDS = /\b(?:iban|account\s*(?:no|number|#|num)|acc(?:ount|t)?\s*(?:no|number|#)|a\/c|sort\s*code|routing(?:\s*(?:no|number))?|swift|bic|bank\s*(?:account|details|transfer)|easypaisa|jazzcash|raast|card\s*(?:no|number))\b/i;
const DIGIT_RUN = /\d(?:[ -]?\d){7,}/g;

const luhnValid = (digits) => {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
};

const looksLikePaymentDetails = (text) => {
  const value = String(text || '');
  if (!value) return false;
  if (IBAN.test(value.toUpperCase()) && /\d{6,}/.test(value.replace(/[ -]/g, ''))) return true;

  for (const match of value.matchAll(DIGIT_RUN)) {
    const digits = match[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) return true;
    const start = Math.max(0, match.index - 60);
    const end = Math.min(value.length, match.index + match[0].length + 60);
    if (BANK_WORDS.test(value.slice(start, end))) return true;
  }
  return false;
};

const PAYMENT_DETAILS_MESSAGE =
  'This looks like it contains bank or payment details. They cannot be saved in an agent. ' +
  'Payment instructions are kept in Settings and sent to customers separately.';

// Throws a 422 if any of the given strings looks like payment details, or
// contains the tenant's configured payment instructions verbatim.
const assertNoPaymentDetails = (texts, { tenantPaymentDetails = null } = {}) => {
  const configured = (tenantPaymentDetails || '').trim();
  for (const text of texts) {
    if (!text) continue;
    if (looksLikePaymentDetails(text) || (configured && String(text).includes(configured))) {
      throw Object.assign(new Error(PAYMENT_DETAILS_MESSAGE), { statusCode: 422, expose: true });
    }
  }
};

const jobDescriptionTexts = (jd) => [
  jd.role, jd.goal, jd.audience, jd.tone, ...jd.steps, ...jd.rules,
  ...jd.examples.flatMap((e) => [e.customer, e.agent]),
];

module.exports = {
  LIMITS,
  jobDescriptionSchema,
  normalizeJobDescription,
  compilePrompt,
  buildSystemPrompt,
  toRuntimeAiConfig,
  PLAYBOOK_PREAMBLE,
  NO_PRODUCT_CONTEXT,
  looksLikePaymentDetails,
  assertNoPaymentDetails,
  jobDescriptionTexts,
  PAYMENT_DETAILS_MESSAGE,
};

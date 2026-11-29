// src/lib/agentIntent.js — remembers what a visitor said they want to build.
//
// The landing page asks "what should your agent do?". The answer has to
// survive sign-up, approval and the first sign-in, which can be days and a
// different tab apart, so it is kept in localStorage (this browser only,
// never sent to the server) and expires after two weeks.
//
// Everything here is safe to call during server-side prerendering and in
// browsers that block storage: it simply does nothing.

const KEY = 'asos_agent_intent';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const MAX_DESCRIPTION = 500;

export const TEMPLATE_CHOICES = [
  { key: 'sales',        label: 'Sales',        hint: 'Answer enquiries and move buyers to the next step' },
  { key: 'support',      label: 'Support',      hint: 'Help existing customers and pass on what needs a person' },
  { key: 'booking',      label: 'Booking',      hint: 'Collect appointment or reservation requests' },
  { key: 'order-taking', label: 'Order-taking', hint: 'Take complete orders for your team to confirm' },
];

// Which starter template fits a free-text description. Plain keyword
// matching — no model call — and Sales when nothing matches.
const KEYWORDS = [
  ['order-taking', /\b(orders?|ordering|menu|deliver(y|ies)?|takeaway|take-away|pickup|pick-up|restaurant|bakery|cafe|food|pizza|cakes?|grocer(y|ies)|shop orders)\b/i],
  ['booking',      /\b(book(ing|ings)?|appointments?|reserv(e|ation|ations)|schedul(e|ing)|slots?|clinic|salon|dentist|doctor|spa|barber|table for|class(es)?)\b/i],
  ['support',      /\b(support|help ?desk|troubleshoot(ing)?|complaints?|after[- ]sales|existing customers?|returns?|warranty|faq|questions about my (order|account))\b/i],
  ['sales',        /\b(sell(ing)?|sales|leads?|enquir(y|ies)|inquir(y|ies)|quotes?|buy(ers?)?|close deals?|prospects?)\b/i],
];

export const guessTemplate = (description) => {
  const text = String(description || '');
  for (const [key, pattern] of KEYWORDS) if (pattern.test(text)) return key;
  return 'sales';
};

const storage = () => {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
};

export const saveAgentIntent = ({ description = '', templateKey = null } = {}) => {
  const text = String(description).trim().slice(0, MAX_DESCRIPTION);
  const key = TEMPLATE_CHOICES.some((t) => t.key === templateKey) ? templateKey : guessTemplate(text);
  const intent = { description: text, templateKey: key, savedAt: Date.now() };
  try { storage()?.setItem(KEY, JSON.stringify(intent)); } catch { /* storage full or blocked */ }
  return intent;
};

export const readAgentIntent = () => {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const intent = JSON.parse(raw);
    if (!intent || typeof intent !== 'object') return null;
    if (!TEMPLATE_CHOICES.some((t) => t.key === intent.templateKey)) return null;
    if (!Number.isFinite(intent.savedAt) || Date.now() - intent.savedAt > MAX_AGE_MS) { clearAgentIntent(); return null; }
    return { description: String(intent.description || '').slice(0, MAX_DESCRIPTION), templateKey: intent.templateKey, savedAt: intent.savedAt };
  } catch {
    return null;
  }
};

export const clearAgentIntent = () => {
  try { storage()?.removeItem(KEY); } catch { /* nothing to clear */ }
};

// A short default name for the agent, from the template.
export const suggestedAgentName = (templateKey) => {
  const choice = TEMPLATE_CHOICES.find((t) => t.key === templateKey);
  return choice ? `${choice.label} agent` : 'My agent';
};

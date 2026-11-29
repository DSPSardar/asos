// src/lib/plans.js — the plans an account can actually be on.
//
// These three, with these limits, are what the backend stores and enforces:
// keep this file in step with PLANS in backend/src/modules/billing/
// billing.service.js, the plan limits in admin.service.js, and the sandbox
// caps in backend/src/config/env.js (AGENT_SANDBOX_DAILY_TOKENS_*).
//
// There are deliberately NO prices here. Paid plans are sold by contacting
// the team and paid by bank transfer; publish a number only when it is the
// number customers are really charged.

export const PLANS = [
  {
    key: 'FREE',
    name: 'Free',
    blurb: 'Build, test and run an agent on a small number of conversations.',
    limits: { contacts: 100, messages: 1000, aiTokens: 100000, sandboxDaily: 10000 },
    paid: false,
  },
  {
    key: 'PRO',
    name: 'Pro',
    blurb: 'For a business answering customers on WhatsApp every day.',
    limits: { contacts: 5000, messages: 50000, aiTokens: 5000000, sandboxDaily: 200000 },
    paid: true,
  },
  {
    key: 'ENTERPRISE',
    name: 'Enterprise',
    blurb: 'For high volume, or agencies running many clients.',
    limits: { contacts: 99999, messages: 999999, aiTokens: 100000000, sandboxDaily: 1000000 },
    paid: true,
  },
];

export const planByKey = (key) => PLANS.find((p) => p.key === key) || null;

const compact = (n) => {
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)} million`;
  return Number(n).toLocaleString('en-US');
};

// The limits as short lines for a plan card.
export const planFeatureLines = (plan) => [
  `${compact(plan.limits.contacts)} contacts`,
  `${compact(plan.limits.messages)} messages a month`,
  `${compact(plan.limits.aiTokens)} AI tokens a month`,
  `${compact(plan.limits.sandboxDaily)} sandbox tokens a day`,
];

export const formatCount = (n) => Number(n || 0).toLocaleString('en-US');

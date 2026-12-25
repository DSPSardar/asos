// src/config/constants.js
//
// Business constants shared across the API server and the worker.

// AI Agent Mastery enrolment fee — the only product since the 7-day bootcamp
// was sunset (2026-08). Every CLOSED_WON path (payment confirm, manual stage
// change) and the worker's payment-proof amount check key off this value.
// A USD sale is recorded as this PKR amount at the point of sale — USD is
// never stored on a lead.
//
// vite-app/src/lib/constants.js mirrors this value for the dashboard's fee
// prompts — keep the two in sync when the price changes.
const ENROLMENT_FEE_PKR = 30000;

// Amounts that count as a paid enrolment. The list price moved from PKR
// 28,000 to PKR 30,000 on 2026-12-09 (owner ruling): the old price stays
// valid so a student who was quoted 28,000 before the change can still be
// verified. Every "won means paid" check goes through isAcceptedEnrolmentFee
// — never compare against ENROLMENT_FEE_PKR directly.
const ACCEPTED_ENROLMENT_FEES_PKR = [ENROLMENT_FEE_PKR, 28000];
// The list price on the day someone enrolled. The course site's re-sync always
// reports today's price, so repairing a September enrolment would otherwise
// book it at 30,000.
const PRICE_30K_FROM = new Date('2026-12-09T00:00:00+05:00');
const enrolmentFeeOn = (date) => (date < PRICE_30K_FROM ? 28000 : ENROLMENT_FEE_PKR);
const isAcceptedEnrolmentFee = (amount) => ACCEPTED_ENROLMENT_FEES_PKR.includes(Number(amount));

// handoffReason written when the plan's AI-token cap pauses a conversation.
// The usage tick (services/usageCycle.service.js) matches on it EXACTLY to
// hand those threads back to the AI once there is headroom, and the backlog
// sweep matches on it to leave them alone — change it in one place only.
const TOKEN_LIMIT_HANDOFF_REASON = 'AI token limit reached — plan upgrade required';

module.exports = { ENROLMENT_FEE_PKR, ACCEPTED_ENROLMENT_FEES_PKR, enrolmentFeeOn, isAcceptedEnrolmentFee, TOKEN_LIMIT_HANDOFF_REASON };

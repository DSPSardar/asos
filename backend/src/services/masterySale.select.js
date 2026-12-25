// src/services/masterySale.select.js
//
// Which of a contact's leads should an approved Mastery enrolment land on?
// Pure — no DB — so the choice can be unit-tested.
//
// A student who already bought something else (a bootcamp seat at PKR 10,000 or
// 20,000) and now buys Mastery has made a SECOND purchase. It used to land on
// the old paid lead, which kept its old date and fee, so the Mastery sale never
// reached the roster or revenue. That purchase now gets its own lead.
//
// The recorded fee decides, not Lead.product: earlier syncs flipped the product
// of paid bootcamp leads to MASTERY while leaving the 10,000 fee on them.

const { isAcceptedEnrolmentFee } = require('../config/constants');
const { feeOf } = require('./enrollment.definition');

const isWon = (l) => l.stage === 'CLOSED_WON';
const isMasterySale = (l) => isWon(l) && isAcceptedEnrolmentFee(feeOf(l));
const isPriorSale = (l) => isWon(l) && feeOf(l) > 0 && !isAcceptedEnrolmentFee(feeOf(l));

/**
 * @param {Array} leads the contact's leads, newest first
 * @returns {{ existing: object|null, priorSale: object|null }}
 *   existing  — lead to reuse; null means open a new one
 *   priorSale — the earlier, different purchase, when that is why a new one opens
 */
const selectMasteryLead = (leads) => {
  const usable = leads.filter((l) => !isPriorSale(l));
  const existing =
    usable.find(isMasterySale) ||                                   // already recorded: a re-sync converges here
    usable.find((l) => l.product === 'MASTERY') ||
    usable.find(isWon) ||                                           // legacy won row with no fee
    // Never reopen an unrelated old lead for someone who already bought: only
    // a contact with no earlier sale falls back to their latest lead.
    (usable.length === leads.length ? usable[0] : null) ||
    null;
  return { existing, priorSale: existing ? null : leads.find(isPriorSale) || null };
};

module.exports = { selectMasteryLead, isMasterySale, isPriorSale };

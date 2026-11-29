// src/services/paymentAutoVerify.service.js
//
// Decides whether a payment screenshot can be confirmed without a person.
//
// Until now every recognised receipt was parked for a human (see
// paymentGate.service.js). The owner asked for the agent to verify the
// screenshot itself and enrol the student. A screenshot is NOT proof that
// money arrived — it can be edited — so this only auto-confirms when every
// check below passes, and anything short of that goes to the human queue
// exactly as before. Nothing here talks to a bank.
//
// The checks, all on values read off the image by the vision classifier:
//   1. it is a receipt, with a readable amount and reference;
//   2. the amount is exactly the enrolment fee, in rupees;
//   3. the money went to OUR account: the recipient account digits (or, when
//      the receipt hides them, the recipient name) appear in the tenant's
//      own payment details. Compared locally — bank details are never sent
//      to the model, never logged;
//   4. the receipt is recent;
//   5. neither this exact image nor this reference number was used before.
'use strict';

const prisma = require('../config/database');
const env = require('../config/env');

const MAX_AGE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const RUPEE_RE = /^(pkr|rs\.?|₨|rupees?|pak(istani)? rupees?)$/i;

// Words too generic to identify an account holder.
const NAME_STOPWORDS = new Set(['muhammad', 'mohammad', 'mohammed', 'bank', 'limited', 'account', 'title',
  'private', 'pakistan', 'services', 'company', 'transfer', 'payment']);

const alnum = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Digit runs of 4+ in a (possibly masked) account string: "****5678" -> ["5678"]. */
const digitRuns = (s) => (String(s || '').replace(/[\s-]/g, '').match(/\d{4,}/g) || []);

/** Did the receipt's recipient match the tenant's own payment details? */
const recipientMatches = ({ recipientAccount, recipientName, paymentDetails }) => {
  const ours = alnum(paymentDetails);
  if (!ours) return false;

  // A receipt shows the full number or, masked, its LAST digits. So a short
  // run must be the tail of one of our numbers ("****0123"), and only a long
  // run (8+) may match anywhere. A loose "contains" would let "0000" match
  // the padding inside almost any IBAN.
  const runs = digitRuns(recipientAccount);
  if (runs.length) {
    const lines = String(paymentDetails || '').split(/[\n,;|]+/).map(alnum).filter(Boolean);
    return runs.some((run) => lines.some((line) => line.endsWith(run) || (run.length >= 8 && line.includes(run))));
  }

  // No account digits on the receipt: fall back to the account holder's name.
  const words = String(recipientName || '').toLowerCase().split(/[^a-z]+/)
    .filter((w) => w.length >= 4 && !NAME_STOPWORDS.has(w));
  if (!words.length) return false;
  const oursText = String(paymentDetails || '').toLowerCase();
  return words.every((w) => oursText.includes(w));
};

const isEnabled = (tenant) =>
  env.PAYMENT_AUTO_VERIFY !== 'false' && tenant?.settings?.autoVerifyPayments !== false;

/**
 * Pure decision. Returns { verified, reasons } — reasons lists every check
 * that failed (empty when verified), for the reviewer and the logs.
 */
const decide = ({ enabled, messageType, classification, requiredFee, expectedFee, duplicate, referenceUsed, paymentDetails, now = new Date() }) => {
  const reasons = [];
  const c = classification || {};

  if (!enabled) reasons.push('auto-verification is switched off');
  if (String(messageType || '').toLowerCase() !== 'image') reasons.push('not an image, so it could not be read');
  if (c.isPaymentProof !== true) reasons.push('not recognised as a payment receipt');

  if (!(c.amount > 0)) reasons.push('amount not readable');
  else if (c.amount !== requiredFee || expectedFee !== requiredFee) reasons.push(`amount ${c.amount} is not the fee ${requiredFee}`);

  if (c.currency && !RUPEE_RE.test(String(c.currency).trim())) reasons.push(`currency ${c.currency} is not rupees`);

  const reference = String(c.reference || '').trim();
  if (reference.length < 4) reasons.push('reference number not readable');

  if (duplicate) reasons.push('the same image was submitted before');
  if (referenceUsed !== false) reasons.push(referenceUsed ? 'the reference number was used before' : 'could not check the reference number');

  if (!recipientMatches({ recipientAccount: c.recipientAccount, recipientName: c.recipientName, paymentDetails })) {
    reasons.push('recipient does not match our account');
  }

  if (c.date) {
    const when = new Date(c.date);
    if (!Number.isNaN(when.getTime())) {
      const age = now.getTime() - when.getTime();
      if (age > MAX_AGE_DAYS * DAY_MS) reasons.push(`receipt is older than ${MAX_AGE_DAYS} days`);
      if (age < -DAY_MS) reasons.push('receipt is dated in the future');
    }
  }

  return { verified: reasons.length === 0, reasons };
};

/**
 * Has this reference number already been presented to this tenant?
 * true / false, or null when the check itself failed (treated as "do not
 * auto-verify" by decide()).
 */
const referenceAlreadyUsed = async ({ tenantId, reference }) => {
  const ref = String(reference || '').trim();
  if (ref.length < 4) return null;
  try {
    const hit = await prisma.activity.findFirst({
      where: {
        tenantId,
        metadata: { path: ['extracted', 'reference'], equals: ref },
      },
      select: { id: true },
    });
    return Boolean(hit);
  } catch {
    return null;
  }
};

module.exports = { decide, recipientMatches, referenceAlreadyUsed, isEnabled, MAX_AGE_DAYS };

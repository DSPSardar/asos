// test/payment-auto-verify.test.js
//
// A payment is confirmed without a person only when EVERY check passes.
// One failed check, an unreadable field, or a failed lookup sends it to the
// human verification queue, as before.
'use strict';

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-only-value-not-a-real-secret-0000';
process.env.JWT_REFRESH_SECRET ||= 'test-only-value-not-a-real-secret-1111';
process.env.OPENAI_API_KEY ||= 'sk-test-placeholder-not-a-real-key';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installFakePrisma } = require('./_fakePrisma');
installFakePrisma();

const { decide, recipientMatches, isEnabled } = require('../src/services/paymentAutoVerify.service');

const FEE = 28000;
const NOW = new Date('2026-11-29T12:00:00Z');
// Made-up bank details for the test only.
const OURS = 'Bank: Test Bank Ltd\nAccount title: Example Academy\nAccount no: 0123-4567890123\nIBAN: PK00TEST0000004567890123';

const good = (over = {}, cls = {}) => ({
  enabled: true,
  messageType: 'image',
  classification: {
    isPaymentProof: true, amount: FEE, currency: 'PKR', date: '2026-11-29T09:30:00Z',
    reference: 'TXN-99887766', recipientAccount: '****890123', recipientName: 'EXAMPLE ACADEMY', ...cls,
  },
  requiredFee: FEE, expectedFee: FEE,
  duplicate: false, referenceUsed: false,
  paymentDetails: OURS, now: NOW,
  ...over,
});

const failsWith = (input, pattern) => {
  const d = decide(input);
  assert.equal(d.verified, false);
  assert.ok(d.reasons.some((r) => pattern.test(r)), `expected a reason matching ${pattern}, got ${JSON.stringify(d.reasons)}`);
};

test('a clean receipt for the exact fee, to our account, is verified', () => {
  assert.deepEqual(decide(good()), { verified: true, reasons: [] });
  // Currency not printed, date in a format that does not parse: still fine.
  assert.equal(decide(good({}, { currency: null, date: '29/11/2026 2:30pm' })).verified, true);
  assert.equal(decide(good({}, { currency: 'Rs.' })).verified, true);
});

test('the switch: off by env or by tenant setting means a person verifies', () => {
  failsWith(good({ enabled: false }), /switched off/);
  assert.equal(isEnabled({ settings: {} }), true);
  assert.equal(isEnabled({ settings: { autoVerifyPayments: false } }), false);
  assert.equal(isEnabled(null), true);
});

test('wrong, missing or foreign-currency amounts are never verified', () => {
  failsWith(good({}, { amount: 2800 }), /not the fee/);
  failsWith(good({}, { amount: 28001 }), /not the fee/);
  failsWith(good({}, { amount: null }), /amount not readable/);
  failsWith(good({}, { currency: 'USD' }), /not rupees/);
  // A tenant configured for a different fee does not get Mastery auto-confirmation.
  failsWith(good({ expectedFee: 15000 }), /not the fee/);
});

test('not a receipt, not an image, or no reference: a person verifies', () => {
  failsWith(good({}, { isPaymentProof: false }), /not recognised/);
  failsWith(good({ messageType: 'document' }), /not an image/);
  failsWith(good({}, { reference: null }), /reference number not readable/);
  failsWith(good({}, { reference: '12' }), /reference number not readable/);
  failsWith(good({ classification: null }), /not recognised/);
});

test('a reused screenshot or reference number is never verified', () => {
  failsWith(good({ duplicate: true }), /same image/);
  failsWith(good({ referenceUsed: true }), /used before/);
  // The lookup itself failed: fail closed.
  failsWith(good({ referenceUsed: null }), /could not check/);
});

test('money sent to someone else is never verified', () => {
  failsWith(good({}, { recipientAccount: '****111222', recipientName: 'EXAMPLE ACADEMY' }), /recipient/);
  failsWith(good({}, { recipientAccount: null, recipientName: 'Someone Else' }), /recipient/);
  failsWith(good({}, { recipientAccount: null, recipientName: null }), /recipient/);
  failsWith(good({ paymentDetails: '' }), /recipient/);
  failsWith(good({ paymentDetails: null }), /recipient/);
});

test('recipient matching: account digits first, then the account holder name', () => {
  const m = (recipientAccount, recipientName) => recipientMatches({ recipientAccount, recipientName, paymentDetails: OURS });
  assert.equal(m('0123-4567890123', null), true);
  assert.equal(m('PK00 TEST 0000 0045 6789 0123', null), true);
  assert.equal(m('XXXX XXXX 0123', null), true);          // masked, last four shown
  assert.equal(m('****9999', 'Example Academy'), false);  // digits shown and wrong: the name does not rescue it
  assert.equal(m(null, 'Example Academy'), true);
  assert.equal(m(null, 'EXAMPLE'), true);
  assert.equal(m(null, 'Example Traders'), false);        // every significant word must match
  assert.equal(m(null, 'Muhammad Bank Limited'), false);  // generic words identify nobody
  assert.equal(m('****0000', null), false);                // zeros inside an IBAN are not a match
  assert.equal(m('4567', null), false);                    // a short run must be the END of our number
  assert.equal(m('12', 'Al'), false);
});

test('an old or future-dated receipt is never verified', () => {
  failsWith(good({}, { date: '2026-11-20T09:00:00Z' }), /older than 3 days/);
  failsWith(good({}, { date: '2026-12-05T09:00:00Z' }), /future/);
  assert.equal(decide(good({}, { date: '2026-11-27T09:00:00Z' })).verified, true);
});

test('every failed check is reported, not just the first', () => {
  const d = decide(good({ duplicate: true }, { amount: 100, recipientAccount: '****0000' }));
  assert.equal(d.verified, false);
  assert.ok(d.reasons.length >= 3);
});

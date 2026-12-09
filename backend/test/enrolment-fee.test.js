// The Mastery list price moved from PKR 28,000 to PKR 30,000 on 2026-12-09.
// Won means paid at an accepted list price: the current one, or the previous
// one for students quoted before the change. Nothing else counts.
const test = require('node:test');
const assert = require('node:assert');
const { ENROLMENT_FEE_PKR, ACCEPTED_ENROLMENT_FEES_PKR, isAcceptedEnrolmentFee } = require('../src/config/constants');

test('the list price is PKR 30,000', () => {
  assert.strictEqual(ENROLMENT_FEE_PKR, 30000);
});

test('the current and the previous list price both count as paid', () => {
  assert.deepStrictEqual(ACCEPTED_ENROLMENT_FEES_PKR, [30000, 28000]);
  assert.strictEqual(isAcceptedEnrolmentFee(30000), true);
  assert.strictEqual(isAcceptedEnrolmentFee(28000), true);
  assert.strictEqual(isAcceptedEnrolmentFee('30000'), true);
});

test('any other amount is not a paid enrolment', () => {
  for (const bad of [0, 10000, 13800, 25000, 29999, 30001, 56000, null, undefined, NaN, 'abc']) {
    assert.strictEqual(isAcceptedEnrolmentFee(bad), false, `accepted ${bad}`);
  }
});

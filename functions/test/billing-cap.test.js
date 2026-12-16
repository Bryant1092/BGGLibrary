// Run: node --test functions/test   (also runs before every deploy)
// Spending cap (billing-cap.js, 2026-12-16): billing turns off at $0.50 for the month.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { capReached, turnBillingOff, CAP_USD } = require('../billing-cap');

test('the cap is reached at $0.50 of cost, not before', () => {
  assert.equal(CAP_USD, 0.5);
  assert.equal(capReached({ costAmount: 0.49, budgetAmount: 1 }), false);
  assert.equal(capReached({ costAmount: 0.5, budgetAmount: 1 }), true);
  assert.equal(capReached({}), false);
  assert.equal(capReached(undefined), false);
});

test('turning billing off: only when on; a dry run changes nothing', async () => {
  const calls = [];
  const request = enabled => async opts => { calls.push(opts.method || 'GET'); return { data: { billingEnabled: enabled } }; };
  assert.equal(await turnBillingOff({ projectId: 'p', request: request(false) }), 'already-off');
  assert.equal(await turnBillingOff({ projectId: 'p', request: request(true), dryRun: true }), 'dry-run');
  assert.deepEqual(calls, ['GET', 'GET']);
  assert.equal(await turnBillingOff({ projectId: 'p', request: request(true) }), 'turned-off');
  assert.deepEqual(calls.slice(-2), ['GET', 'PUT']);
});

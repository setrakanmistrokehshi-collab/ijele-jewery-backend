import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAllowedActions, planOrderAction } from '../src/services/order-workflow.js';

const paidOrder = { status: 'paid', step: 0, carrier: '', trackingNumber: '' };

test('each status only offers the actions that make sense', () => {
  assert.deepEqual(getAllowedActions({ status: 'pending' }), ['cancel']);
  assert.deepEqual(getAllowedActions({ status: 'review' }), ['mark-paid', 'cancel']);
  assert.deepEqual(getAllowedActions({ status: 'refund_pending' }), ['mark-refunded']);
  assert.deepEqual(getAllowedActions({ status: 'refunded' }), []);
  assert.ok(getAllowedActions(paidOrder).includes('refund'));
});

test('shipping details are optional when marking an order as shipped', () => {
  const plan = planOrderAction(paidOrder, 'shipped', {});
  assert.equal(plan.ok, true);
  assert.equal(plan.changes.carrier, '');
  assert.equal(plan.changes.trackingNumber, '');
  assert.equal(plan.notifyCustomer, 'step');
  const shipped = planOrderAction(paidOrder, 'shipped', { carrier: 'DHL', trackingNumber: '123' });
  assert.equal(shipped.ok, true);
  assert.equal(shipped.notifyCustomer, 'step');
  assert.equal(shipped.changes.step, 2);
  const carrierOnly = planOrderAction(paidOrder, 'shipped', { carrier: 'DHL' });
  assert.equal(carrierOnly.ok, true);
  assert.equal(carrierOnly.changes.trackingNumber, '');
});

test('moving an order back a step does not notify the customer', () => {
  const plan = planOrderAction({ ...paidOrder, step: 2, carrier: 'DHL', trackingNumber: '1' }, 'packed', {});
  assert.equal(plan.ok, true);
  assert.equal(plan.notifyCustomer, null);
});

test('marking paid and refunding both require a note', () => {
  assert.equal(planOrderAction({ status: 'review' }, 'mark-paid', {}).ok, false);
  assert.equal(planOrderAction(paidOrder, 'refund', {}).ok, false);
  assert.equal(planOrderAction(paidOrder, 'refund', { note: 'Damaged', restock: true }).shouldRestock, true);
});

test('cancelling restocks, and a reviewed order needs a reason', () => {
  assert.equal(planOrderAction({ status: 'pending' }, 'cancel', {}).shouldRestock, true);
  assert.equal(planOrderAction({ status: 'review' }, 'cancel', {}).ok, false);
});

test('cancellation decisions clear the request and declining requires an audit note', () => {
  const cancelRequest = { status: 'pending', cancelRequestedAt: new Date() };
  assert.ok(getAllowedActions(cancelRequest).includes('decline-cancel-request'));
  assert.deepEqual(planOrderAction(cancelRequest, 'cancel', {}).unset, { cancelRequestedAt: '' });
  assert.deepEqual(planOrderAction({ ...paidOrder, cancelRequestedAt: new Date() }, 'refund', { note: 'Customer request' }).unset, { cancelRequestedAt: '' });
  assert.equal(planOrderAction(cancelRequest, 'decline-cancel-request', {}).ok, false);
  const declined = planOrderAction(cancelRequest, 'decline-cancel-request', { note: 'Already shipped by carrier' });
  assert.equal(declined.ok, true);
  assert.deepEqual(declined.unset, { cancelRequestedAt: '' });
  assert.equal(planOrderAction({ status: 'pending' }, 'decline-cancel-request', { note: 'No request' }).ok, false);
});

test('actions not allowed in the current state are refused', () => {
  const plan = planOrderAction({ status: 'refunded' }, 'cancel', {});
  assert.equal(plan.ok, false);
});

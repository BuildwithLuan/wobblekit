import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveDates, canSimulate } from '../src/frontend/leaveDates.js';

test('local midnight starts seven inclusive days across New Year', () => {
  assert.deepEqual(leaveDates(null, new Date(2026, 11, 30, 0, 1)),
    { from: '2026-12-30', to: '2027-01-05' });
});
test('late local evening includes leap day', () => {
  assert.deepEqual(leaveDates(null, new Date(2028, 1, 23, 23, 59)),
    { from: '2028-02-23', to: '2028-02-29' });
});
test('sample dates survive initialization', () => {
  const dates = { from: '2026-10-01', to: '2026-10-30' };
  assert.deepEqual(leaveDates(dates), dates);
});
test('require a person and ordered dates, allow one day', () => {
  const { from, to } = leaveDates(null);
  assert.equal(canSimulate(null, from, to), false);
  assert.equal(canSimulate('A', '', to), false);
  assert.equal(canSimulate('A', from, null), false);
  assert.equal(canSimulate('A', to, from), false);
  assert.equal(canSimulate('A', from, from), true);
  assert.equal(canSimulate('A', from, to), true);
});

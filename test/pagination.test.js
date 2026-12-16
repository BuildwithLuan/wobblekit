import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPages } from '../src/core/pagination.js';

const pageOf = (start, count, extra = {}) => ({
  issues: Array.from({ length: count }, (_, i) => ({ key: `BB-${start + i}` })),
  nextToken: null,
  isLast: true,
  total: null,
  ...extra,
});

test('collectPages pages with cursor tokens up to the limit', async () => {
  const calls = [];
  const fetchPage = async ({ pageSize, token }) => {
    calls.push({ pageSize, token });
    if (!token) return pageOf(1, pageSize, { nextToken: 't2', isLast: false });
    return pageOf(51, pageSize, { nextToken: 't3', isLast: false });
  };
  const result = await collectPages(fetchPage, { limit: 100, pageSize: 50 });
  assert.equal(result.issues.length, 100);
  assert.equal(result.truncated, true); // more pages exist beyond the limit
  assert.deepEqual(calls, [
    { pageSize: 50, token: null },
    { pageSize: 50, token: 't2' },
  ]);
});

test('collectPages stops at the last page without truncation', async () => {
  const fetchPage = async ({ startAt }) =>
    startAt === 0
      ? pageOf(1, 50, { isLast: false, total: 70 })
      : pageOf(51, 20, { isLast: true, total: 70 });
  const result = await collectPages(fetchPage, { limit: 100, pageSize: 50 });
  assert.equal(result.issues.length, 70);
  assert.equal(result.total, 70);
  assert.equal(result.truncated, false);
});

test('collectPages stops inside the time budget and reports truncation', async () => {
  let clock = 0;
  const fetchPage = async ({ startAt }) => {
    clock += 20000; // each page is slow
    return pageOf(startAt + 1, 50, { isLast: false, total: 500 });
  };
  const result = await collectPages(fetchPage, {
    limit: 100,
    pageSize: 50,
    timeBudgetMs: 15000,
    now: () => clock,
  });
  assert.equal(result.issues.length, 50);
  assert.equal(result.truncated, true);
});

test('collectPages dedupes overlapping pages and survives empty pages', async () => {
  const pages = [
    pageOf(1, 3, { isLast: false }),
    pageOf(3, 3, { isLast: false }), // BB-3 repeats
    { issues: [], nextToken: null, isLast: false, total: null }, // failed page
  ];
  let index = 0;
  const result = await collectPages(async () => pages[index++], {
    limit: 100,
    pageSize: 3,
  });
  assert.deepEqual(
    result.issues.map((i) => i.key),
    ['BB-1', 'BB-2', 'BB-3', 'BB-4', 'BB-5'],
  );
  assert.equal(result.truncated, true);
});

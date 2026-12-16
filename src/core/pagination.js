// Bounded pagination for project issue collection.
//
// The replay window used to be a flat 30 issues, which silently cut
// older signals on real projects. Now collection pages up to `limit`
// (default 100) but stops early when the time budget is spent, so a
// slow Jira cannot push the resolver past its timeout. Whatever the
// reason for stopping short, `truncated` says so — surfaces display
// "based on the most recent N issues" instead of presenting a window
// as the whole project.
//
// fetchPage({ pageSize, token, startAt }) must resolve to
// { issues, nextToken, isLast, total } where issues are normalized
// objects with a `key`. Pure apart from fetchPage and the clock, so
// the stop conditions are unit-testable.

export async function collectPages(fetchPage, options = {}) {
  const limit = options.limit ?? 100;
  const pageSize = Math.min(options.pageSize ?? 50, limit);
  const timeBudgetMs = options.timeBudgetMs ?? 15000;
  const now = options.now ?? Date.now;
  const startedAt = now();

  const issues = [];
  const seen = new Set();
  let token = null;
  let total = null;
  let truncated = false;

  while (issues.length < limit) {
    // First page always runs; later pages only inside the time budget.
    if (issues.length > 0 && now() - startedAt > timeBudgetMs) {
      truncated = true;
      break;
    }

    const page = await fetchPage({
      pageSize: Math.min(pageSize, limit - issues.length),
      token,
      startAt: issues.length,
    });

    if (typeof page.total === 'number') total = page.total;

    let added = 0;
    for (const issue of page.issues || []) {
      if (issue.key && seen.has(issue.key)) continue;
      if (issue.key) seen.add(issue.key);
      issues.push(issue);
      added += 1;
      if (issues.length >= limit) break;
    }

    const moreAvailable =
      page.isLast === false ||
      Boolean(page.nextToken) ||
      (total !== null && issues.length < total);

    if (!moreAvailable || added === 0) {
      truncated = Boolean(moreAvailable && added === 0);
      break;
    }
    if (issues.length >= limit) {
      truncated = true;
      break;
    }
    token = page.nextToken || null;
  }

  if (total !== null && issues.length < total) truncated = true;

  return { issues, truncated, total, limit };
}

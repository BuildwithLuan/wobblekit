// Assign a unique display label per account across the entire replay.
// Never expose raw IDs in labels. Preserve names when unambiguous.
export function identifyPeople(issues) {
  const names = new Map();
  const reserved = new Set();
  function add(id, name) {
    if (!name) return;
    reserved.add(name);
    if (id && !names.has(id)) names.set(id, name);
  }
  for (const i of issues) {
    add(i.assigneeAccountId, i.assignee);
    for (const c of i.comments || []) add(c.authorAccountId, c.author);
  }
  const labels = new Map();
  const next = new Map();
  for (const [id, name] of [...names].sort(([a],[b]) => a.localeCompare(b))) {
    let n = next.get(name) || 1;
    let label = name;
    if (n > 1) {
      do { label = name + ' (' + n++ + ')'; } while (reserved.has(label));
    } else n++;
    next.set(name, n);
    reserved.add(label);
    labels.set(id, label);
  }
  return issues.map(i => ({
    ...i, assignee: labels.get(i.assigneeAccountId) || i.assignee,
    comments: (i.comments || []).map(c => ({
      ...c, author: labels.get(c.authorAccountId) || c.author,
    })),
  }));
}

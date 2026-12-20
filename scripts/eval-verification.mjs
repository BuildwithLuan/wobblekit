// Scores the verification-comment classifier against eval/verification-comments.json.
// Labels were fixed before the rules were changed; "ambiguous" rows are excluded.
// Usage: node scripts/eval-verification.mjs [dev|heldout|all] [--errors]
import { readFileSync } from 'node:fs';
import { classifyVerificationComment } from '../src/core/verification.js';

const split = process.argv[2] || 'all';
const showErrors = process.argv.includes('--errors');
import { createHash } from 'node:crypto';
const labels = JSON.parse(readFileSync(new URL('../eval/labels.json', import.meta.url)));
const local = JSON.parse(readFileSync(new URL('../eval/verification-comments.json', import.meta.url)));
if (local.length !== labels.length) throw Error('Unexpected sample size');
const rows = labels.map((row, i) => {
  const {text, id} = local[i];
  if (id !== row.id || createHash('sha256').update(text).digest('hex') !== row.sha256)
    throw Error('Changed sample: ' + row.id);
  return {...row, text};
}).filter((r) => r.label !== 'ambiguous' && (split === 'all' || r.split === split));

const norm = (c) => (c === 'unverified' ? 'unverified' : c);
let tp = 0, fp = 0, fn = 0, exact = 0, falseReject = 0;
const errors = [];
for (const r of rows) {
  const got = norm(classifyVerificationComment(r.text).class);
  if (got === r.label) exact += 1;
  if (got === 'rejected' && r.label !== 'rejected') falseReject += 1;
  if (got === 'verified' && r.label === 'verified') tp += 1;
  else if (got === 'verified') { fp += 1; errors.push(['FALSE-SIGNOFF', r, got]); }
  else if (r.label === 'verified') { fn += 1; errors.push(['MISSED-SIGNOFF', r, got]); }
  else if (got !== r.label) errors.push(['OTHER', r, got]);
}
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}% (${a}/${b})` : 'n/a (0)');
console.log(`split=${split} rows=${rows.length}`);
console.log(`sign-off precision ${pct(tp, tp + fp)}  recall ${pct(tp, tp + fn)}  exact-class ${pct(exact, rows.length)}`);
console.log(`false sign-offs among non-sign-off comments: ${pct(fp, rows.filter((r) => r.label !== 'verified').length)}`);
console.log(`false rejections among non-rejection comments: ${pct(falseReject, rows.filter((r) => r.label !== 'rejected').length)}`);
if (showErrors) for (const [kind, r, got] of errors) console.log(`${kind} ${r.id} label=${r.label} got=${got} | ${r.text.slice(0, 140)}`);

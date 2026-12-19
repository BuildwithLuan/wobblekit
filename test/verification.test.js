import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyVerificationComment, readVerification } from '../src/core/verification.js';
import { evaluateEvidence, VERDICTS } from '../src/core/evaluate.js';

const cls = (text) => classifyVerificationComment(text).class;

// Second-round judge counterexamples: each used to count as a sign-off
// because the old rule was text.includes('tested' | 'verify' | 'approved').
test('judge counterexamples are not sign-offs', () => {
  assert.equal(cls('Not tested. Do not release.'), 'rejected');
  assert.equal(cls('Can you verify?'), 'requested');
  assert.equal(cls('Not approved'), 'rejected');
});

test('English negations, failures and rejections', () => {
  assert.equal(cls('Not tested yet.'), 'unverified');
  assert.equal(cls('Never verified on staging.'), 'unverified');
  assert.equal(cls("Haven't checked this."), 'unverified');
  assert.equal(cls('Untested on iOS.'), 'unverified');
  assert.equal(cls('QA failed on checkout.'), 'rejected');
  assert.equal(cls('Rejected — wrong currency rounding.'), 'rejected');
  assert.equal(cls("Don't ship this."), 'rejected');
  assert.equal(cls('Code reviewed, changes requested.'), 'rejected');
  assert.equal(cls('Verified on Android, but it fails on iOS.'), 'rejected');
});

test('negated failures stay positive', () => {
  assert.equal(cls('Verified on staging, no failures.'), 'verified');
  assert.equal(cls('Tested end to end and nothing failed.'), 'verified');
  assert.equal(cls('No issues found, verified.'), 'verified');
});

test('questions and requests are not verification', () => {
  assert.equal(cls('Has anyone tested this?'), 'requested');
  assert.equal(cls('Please verify the refund flow.'), 'requested');
  assert.equal(cls('Needs review before release.'), 'requested');
  assert.equal(cls('Was this approved?'), 'requested');
});

test('positive English sign-offs', () => {
  assert.equal(cls('Verified against the published page. Approved.'), 'verified');
  assert.equal(cls('Tested on staging, works.'), 'verified');
  assert.equal(cls('LGTM'), 'verified');
});

test('Korean: 안 됨, 미검증, 반려, requests and sign-offs', () => {
  assert.equal(cls('검증 안 됨'), 'unverified');
  assert.equal(cls('미검증 상태입니다.'), 'unverified');
  assert.equal(cls('테스트 안 했어요.'), 'unverified');
  assert.equal(cls('반려합니다. 금액 계산이 틀립니다.'), 'rejected');
  assert.equal(cls('결제가 안 됨'), 'rejected');
  assert.equal(cls('테스트 실패'), 'rejected');
  assert.equal(cls('승인 불가'), 'rejected');
  assert.equal(cls('확인 부탁드립니다.'), 'requested');
  assert.equal(cls('검증했나요?'), 'requested');
  assert.equal(cls('검증 완료했습니다.'), 'verified');
  assert.equal(cls('스테이징에서 테스트 완료, 승인합니다.'), 'verified');
});

test('latest decisive record wins when records conflict', () => {
  const failedThenFixed = readVerification(
    [
      { author: 'QA', authorAccountId: 'qa', text: 'Tests failed on checkout.', created: '2026-12-01T10:00:00Z' },
      { author: 'QA', authorAccountId: 'qa', text: 'Verified after the fix.', created: '2026-12-02T10:00:00Z' },
    ],
    'dev',
  );
  assert.equal(failedThenFixed.state, 'verified');
  assert.equal(failedThenFixed.independent, true);
  assert.equal(failedThenFixed.superseded.length, 1);

  const approvedThenRegressed = readVerification(
    [
      { author: 'QA', authorAccountId: 'qa', text: 'Verified. Approved.', created: '2026-12-01T10:00:00Z' },
      { author: 'QA', authorAccountId: 'qa', text: 'Regression found in refunds.', created: '2026-12-03T10:00:00Z' },
    ],
    'dev',
  );
  assert.equal(approvedThenRegressed.state, 'rejected');
  assert.equal(approvedThenRegressed.latest.author, 'QA');
});

test('an independent sign-off before a failure does not survive it', () => {
  const read = readVerification(
    [
      { author: 'QA', authorAccountId: 'qa', text: 'Verified.', created: '2026-12-01T10:00:00Z' },
      { author: 'QA', authorAccountId: 'qa', text: 'Broken again on staging.', created: '2026-12-02T10:00:00Z' },
      { author: 'Dev', authorAccountId: 'dev', text: 'Fixed and tested locally.', created: '2026-12-03T10:00:00Z' },
    ],
    'dev',
  );
  assert.equal(read.state, 'verified');
  assert.equal(read.independent, false);
  assert.equal(read.selfOnly, true);
});

test('comment order uses the edit time of an edited comment', () => {
  const read = readVerification(
    [
      // Written first, edited last: its current text is the latest record.
      { author: 'QA', authorAccountId: 'qa', text: 'Rejected: totals wrong.', created: '2026-12-01T10:00:00Z', updated: '2026-12-05T10:00:00Z' },
      { author: 'QA', authorAccountId: 'qa', text: 'Verified.', created: '2026-12-03T10:00:00Z' },
    ],
    'dev',
  );
  assert.equal(read.state, 'rejected');
});

const doneWithEvidence = (comments, extra = {}) => ({
  issueKey: 'V-1',
  statusName: 'Done',
  statusCategory: 'done',
  assigneeAccountId: 'dev',
  subtasks: [],
  blockers: [],
  remoteLinks: [{ title: 'PR', url: 'https://example.com/pr/1', kind: 'pull-request' }],
  attachments: [],
  acceptanceCriteria: [],
  comments,
  ...extra,
});

test('judge counterexamples no longer make an issue Proven', () => {
  for (const text of ['Not tested. Do not release.', 'Can you verify?', 'Not approved']) {
    const result = evaluateEvidence(
      doneWithEvidence([{ author: 'QA', authorAccountId: 'qa', text, created: '2026-12-01T10:00:00Z' }]),
    );
    assert.notEqual(result.verdict, VERDICTS.PROVEN, text);
  }
});

test('a rejection on a Done issue is Contradicted, with the record quoted', () => {
  const result = evaluateEvidence(
    doneWithEvidence([
      { author: 'QA', authorAccountId: 'qa', text: 'Not tested. Do not release.', created: '2026-12-01T10:00:00Z' },
    ]),
  );
  assert.equal(result.verdict, VERDICTS.CONTRADICTED);
  assert.match(result.headline, /rejection/);
  assert.match(result.headline, /Do not release/);
  assert.equal(result.verification.state, 'rejected');
});

test('a question is a request: Claimed only, not Proven', () => {
  const result = evaluateEvidence(
    doneWithEvidence([
      { author: 'Dev', authorAccountId: 'dev', text: 'Can you verify?', created: '2026-12-01T10:00:00Z' },
    ]),
  );
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
  const signal = result.signals.find((s) => s.key === 'verification');
  assert.match(signal.detail, /requested/);
});

test('assignee self-verification alone never makes Proven', () => {
  const result = evaluateEvidence(
    doneWithEvidence([
      { author: 'Dev', authorAccountId: 'dev', text: 'Verified and tested on staging.', created: '2026-12-01T10:00:00Z' },
    ]),
  );
  assert.equal(result.verdict, VERDICTS.CLAIMED_ONLY);
  assert.ok(!result.evidenceKinds.includes('verification'));
  assert.equal(result.verification.selfOnly, true);
  assert.match(result.headline, /self-report/);
});

test('self-verification plus checked criteria is Proven by the criteria, not the self-report', () => {
  const result = evaluateEvidence(
    doneWithEvidence(
      [{ author: 'Dev', authorAccountId: 'dev', text: 'Verified.', created: '2026-12-01T10:00:00Z' }],
      { acceptanceCriteria: [{ text: 'Refund posts', checked: true }] },
    ),
  );
  assert.equal(result.verdict, VERDICTS.PROVEN);
  assert.deepEqual(result.evidenceKinds, ['artifact', 'criteria']);
});

test('independent verification after a fixed failure is Proven and shows the latest record', () => {
  const result = evaluateEvidence(
    doneWithEvidence([
      { author: 'QA', authorAccountId: 'qa', text: 'Tests failed.', created: '2026-12-01T10:00:00Z' },
      { author: 'QA', authorAccountId: 'qa', text: 'Verified after the fix.', created: '2026-12-02T10:00:00Z' },
    ]),
  );
  assert.equal(result.verdict, VERDICTS.PROVEN);
  const signal = result.signals.find((s) => s.key === 'verification');
  assert.match(signal.detail, /Verified after the fix/);
  assert.match(signal.detail, /superseded/);
});

test('Korean 반려 on an In Review issue is Contradicted', () => {
  const result = evaluateEvidence(
    doneWithEvidence(
      [{ author: '검토자', authorAccountId: 'qa', text: '반려합니다.', created: '2026-12-01T10:00:00Z' }],
      { statusName: 'In Review', statusCategory: 'indeterminate' },
    ),
  );
  assert.equal(result.verdict, VERDICTS.CONTRADICTED);
});

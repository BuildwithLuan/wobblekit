// Comment date confidence. Pure, no Forge imports, unit-tested.

// Jira writes `updated` equal to `created` for an unedited comment; allow
// a little clock slack before calling a comment edited.
const EDIT_SLACK_MS = 1000;

// A comment's timestamp is exact only if the comment was never edited.
// An edited comment's current text may have been written at any time up
// to its last edit, and Jira's REST API keeps no edit history for
// comments, so its date is estimated.
export function commentDateInfo(comment) {
  const created = comment?.created || null;
  const updated = comment?.updated || null;
  if (!created) {
    return { created: null, updated, edited: false, dateConfidence: 'estimated', dateSource: 'comment (no timestamp)' };
  }
  const createdMs = new Date(created).getTime();
  const updatedMs = updated ? new Date(updated).getTime() : NaN;
  const edited = Number.isFinite(updatedMs) && Number.isFinite(createdMs) && updatedMs - createdMs > EDIT_SLACK_MS;
  return edited
    ? {
        created,
        updated,
        edited: true,
        dateConfidence: 'estimated',
        dateSource: `comment-created (edited ${String(updated).slice(0, 10)}; no edit history)`,
      }
    : { created, updated, edited: false, dateConfidence: 'exact', dateSource: 'comment-created' };
}

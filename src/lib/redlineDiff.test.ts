import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWordRedlineDiff, summarizeDiffStats } from './redlineDiff';

test('computeWordRedlineDiff highlights exact clause removals and additions', () => {
  const original = 'Client will remit payment within ninety (90) days after subjective acceptance.';
  const revised = 'Client will remit payment within fifteen (15) days of invoice receipt.';

  const diff = computeWordRedlineDiff(original, revised);
  const reconstructedOriginal = diff
    .filter((s) => s.type !== 'add')
    .map((s) => s.text)
    .join('');
  const reconstructedRevised = diff
    .filter((s) => s.type !== 'remove')
    .map((s) => s.text)
    .join('');

  assert.equal(reconstructedOriginal, original);
  assert.equal(reconstructedRevised, revised);
  assert.ok(diff.some((s) => s.type === 'equal' && s.text.includes('Client will remit payment within')));
  assert.ok(diff.some((s) => s.type === 'remove' && s.text.includes('ninety')));
  assert.ok(diff.some((s) => s.type === 'add' && s.text.includes('fifteen')));

  const stats = summarizeDiffStats(diff);
  assert.ok(stats.addedWords >= 4);
  assert.ok(stats.removedWords >= 4);
});

test('computeWordRedlineDiff handles identical clauses and empty inputs cleanly', () => {
  const same = computeWordRedlineDiff('Mutual 30-day termination.', 'Mutual 30-day termination.');
  assert.deepEqual(same, [{ type: 'equal', text: 'Mutual 30-day termination.' }]);
  assert.deepEqual(summarizeDiffStats(same), { addedWords: 0, removedWords: 0 });
  assert.deepEqual(computeWordRedlineDiff('', ''), []);
});

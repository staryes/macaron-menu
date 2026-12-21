import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { encodeCsv, parseCsv, summarizeVotes } from '../scripts/summarize-name-votes.mjs';

const definition = JSON.parse(readFileSync(new URL('../assets/name-vote/ballot.json', import.meta.url), 'utf8'));
const [first, second] = definition.companions;
const header = ['campaign', 'submission_id', 'submitted_at', ...definition.companions.map(c => c.id), 'suggestion', 'payload_hash'];
function row(id, firstNames, secondNames = '', suggestion = '') {
  return [definition.id, id, '2026-12-18T00:00:00Z', firstNames, secondNames, ...Array(definition.companions.length - 2).fill(''), suggestion, ''];
}
const idA = '6a89ebd0-5e7c-4db9-93de-d525a8d7053b';
const idB = '7b89ebd0-5e7c-4db9-93de-d525a8d7053c';

test('counts unique ballots, drops retries and flags conflicting duplicates', () => {
  const csv = encodeCsv([
    header,
    row(idA, `${first.names[0]}, ${first.names[1]}`, '', "'=cmd"),
    row(idA, `${first.names[0]}, ${first.names[1]}`),
    row(idA, first.names[2]),
    row(idB, first.names[0], second.names[0]),
    row('not-a-uuid', first.names[0]),
  ]);
  const result = summarizeVotes(parseCsv(csv), definition);
  assert.equal(result.uniqueBallots, 2);
  assert.equal(result.duplicateRows, 2);
  assert.equal(result.invalidRows, 1);
  assert.equal(result.issues.filter(issue => /Conflicting/.test(issue.reason)).length, 1);
  const votes = Object.fromEntries(result.summary.map(([, name, count]) => [name, count]));
  assert.equal(votes[first.names[0]], 2);
  assert.equal(votes[first.names[1]], 1);
  assert.equal(votes[first.names[2]], 0);
  assert.equal(votes[second.names[0]], 1);
  assert.deepEqual(result.suggestions, [[idA, "'=cmd"]]);
});

test('escapes formula-like text when writing CSV', () => {
  assert.equal(encodeCsv([['=1+1', 'plain']]), `"'=1+1","plain"\r\n`);
});

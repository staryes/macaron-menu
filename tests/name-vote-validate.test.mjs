import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateNameVote } from '../server/utils/name-vote.mjs';

const definition = JSON.parse(readFileSync(new URL('../assets/name-vote/ballot.json', import.meta.url), 'utf8'));
const [first, second] = definition.companions;
const valid = () => ({
  campaign: definition.id,
  submissionId: '6a89ebd0-5e7c-4db9-93de-d525a8d7053b',
  choices: { [first.id]: [first.names[1], first.names[0]], [second.id]: [] },
  suggestion: '  Nova  ',
});

test('accepts a valid ballot and keeps the ballot order of names', () => {
  const fields = validateNameVote(valid(), definition);
  assert.equal(fields[first.id], `${first.names[0]}, ${first.names[1]}`);
  assert.equal(fields[second.id], '');
  assert.equal(fields.suggestion, 'Nova');
  assert.match(fields.payload_hash, /^[0-9a-f]{64}$/);
});

const rejects = [
  ['a missing body', () => null, /required/],
  ['an array body', () => [], /required/],
  ['another campaign', body => ({ ...body, campaign: 'other' }), /campaign/],
  ['a malformed identifier', body => ({ ...body, submissionId: 'not-a-uuid' }), /identifier/],
  ['an unknown group', body => ({ ...body, choices: { unknown: [first.names[0]] } }), /group/],
  ['an inherited key', body => ({ ...body, choices: JSON.parse('{"__proto__":["x"]}') }), /group|choose/],
  ['a repeated name', body => ({ ...body, choices: { [first.id]: [first.names[0], first.names[0]] } }), /current ballot/],
  ['a name from another group', body => ({ ...body, choices: { [first.id]: [second.names[0]] } }), /current ballot/],
  ['a non-string name', body => ({ ...body, choices: { [first.id]: [1] } }), /current ballot/],
  ['no names at all', body => ({ ...body, choices: { [first.id]: [] } }), /at least one/],
  ['a 301-character suggestion', body => ({ ...body, suggestion: 'x'.repeat(301) }), /300/],
  ['a non-text suggestion', body => ({ ...body, suggestion: 7 }), /300/],
];

for (const [label, change, message] of rejects) {
  test(`rejects ${label}`, () => {
    assert.throws(() => validateNameVote(change(valid()), definition), message);
  });
}

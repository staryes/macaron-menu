import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { appendNameVote, nameVoteRow, nameVoteSheetConfigured } from '../server/utils/name-vote-sheet.mjs';
import { validateNameVote } from '../server/utils/name-vote.mjs';

const definition = JSON.parse(readFileSync(new URL('../assets/name-vote/ballot.json', import.meta.url), 'utf8'));
const ballot = validateNameVote({
  campaign: definition.id,
  submissionId: '6a89ebd0-5e7c-4db9-93de-d525a8d7053b',
  choices: { magic: [definition.companions[0].names[0]] },
  suggestion: '=HYPERLINK("https://example.invalid")',
}, definition);

function credentials() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    config: {
      nameVoteGoogleSheetId: 'abcdefghijklmnopqrstuvwxyz123456',
      nameVoteGoogleSheetTab: 'Votes',
      nameVoteGoogleClientEmail: 'name-vote@example.iam.gserviceaccount.com',
      nameVoteGooglePrivateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    },
    publicKey,
  };
}

test('signs a scoped Google token request and appends one RAW ballot row', async () => {
  const { config, publicKey } = credentials();
  const requests = [];
  const fakeFetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (requests.length === 1) return { ok: true, json: async () => ({ access_token: 'fake-token', expires_in: 3600 }) };
    return { ok: true, json: async () => ({ updates: { updatedRows: 1 } }) };
  };
  assert.equal(nameVoteSheetConfigured(config), true);
  assert.deepEqual(await appendNameVote(ballot, definition, config, fakeFetch), {
    accepted: true, receipt: ballot.submission_id,
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://oauth2.googleapis.com/token');
  const assertion = new URLSearchParams(requests[0].options.body).get('assertion');
  const [header, claims, signature] = assertion.split('.');
  assert.equal(verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url')), true);
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).scope, 'https://www.googleapis.com/auth/spreadsheets');
  const appendUrl = new URL(requests[1].url);
  assert.equal(appendUrl.hostname, 'sheets.googleapis.com');
  assert.equal(appendUrl.searchParams.get('valueInputOption'), 'RAW');
  assert.equal(appendUrl.searchParams.get('insertDataOption'), 'INSERT_ROWS');
  assert.equal(requests[1].options.headers.Authorization, 'Bearer fake-token');
  const row = JSON.parse(requests[1].options.body).values[0];
  assert.deepEqual(row, nameVoteRow(ballot, definition));
  assert.equal(row.length, 12);
  assert.equal(row[10], `'=HYPERLINK("https://example.invalid")`);
});

test('does not confirm a ballot when Sheets fails to add one row', async () => {
  const { config } = credentials();
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    if (calls === 1) return { ok: true, json: async () => ({ access_token: 'fake-token', expires_in: 3600 }) };
    return { ok: true, json: async () => ({ updates: { updatedRows: 0 } }) };
  };
  await assert.rejects(appendNameVote(ballot, definition, config, fakeFetch), /did not confirm/);
  assert.equal(calls, 2);
});

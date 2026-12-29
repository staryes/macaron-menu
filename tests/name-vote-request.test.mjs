import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleNameVote, maxBallotBytes } from '../server/utils/name-vote-request.mjs';
import { checkNameVoteToken, issueNameVoteToken, maxTokenAgeMs, minFillMs } from '../server/utils/name-vote-token.mjs';

const definition = JSON.parse(readFileSync(new URL('../assets/name-vote/ballot.json', import.meta.url), 'utf8'));
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = {
  nameVoteGoogleSheetId: 'abcdefghijklmnopqrstuvwxyz123456',
  nameVoteGoogleSheetTab: 'Votes',
  nameVoteGoogleClientEmail: 'name-vote@example.iam.gserviceaccount.com',
  nameVoteGooglePrivateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  public: { nameVoteEnabled: true },
};
const now = 1_800_000_000_000;
const quietLog = { warn() {}, error() {} };

function ballot(extra = {}) {
  return {
    campaign: definition.id,
    submissionId: '6a89ebd0-5e7c-4db9-93de-d525a8d7053b',
    choices: { [definition.companions[0].id]: [definition.companions[0].names[0]] },
    token: issueNameVoteToken(config, now - 60_000),
    website: '',
    ...extra,
  };
}

function request(body = ballot(), extra = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    origin: 'https://enkiatelier.com',
    expectedOrigin: 'https://enkiatelier.com',
    contentType: 'application/json; charset=utf-8',
    contentLength: String(Buffer.byteLength(raw)),
    readBody: async () => raw,
    ...extra,
  };
}

function recorder() {
  const saved = [];
  return { saved, append: async fields => { saved.push(fields); return { accepted: true, receipt: fields.submission_id }; } };
}

async function statusOf(promise) {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error.statusCode;
  }
}

test('saves a valid ballot and answers 201', async () => {
  const { saved, append } = recorder();
  const result = await handleNameVote(request(), definition, config, { append, now, log: quietLog });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, { accepted: true, receipt: '6a89ebd0-5e7c-4db9-93de-d525a8d7053b' });
  assert.equal(saved.length, 1);
});

test('answers 503 while voting is switched off or not configured', async () => {
  const { saved, append } = recorder();
  let read = false;
  const closed = { ...config, public: { nameVoteEnabled: false } };
  assert.equal(await statusOf(handleNameVote(request(ballot(), { readBody: async () => { read = true; return ''; } }), definition, closed, { append, now })), 503);
  assert.equal(await statusOf(handleNameVote(request(), definition, { ...config, nameVoteGoogleSheetId: '' }, { append, now })), 503);
  assert.equal(read, false);
  assert.equal(saved.length, 0);
});

test('rejects other origins, wrong content types and oversized bodies', async () => {
  const { saved, append } = recorder();
  const deps = { append, now, log: quietLog };
  assert.equal(await statusOf(handleNameVote(request(ballot(), { origin: 'https://evil.example' }), definition, config, deps)), 403);
  assert.equal(await statusOf(handleNameVote(request(ballot(), { origin: undefined }), definition, config, deps)), 403);
  assert.equal(await statusOf(handleNameVote(request(ballot(), { contentType: 'text/plain' }), definition, config, deps)), 415);
  assert.equal(await statusOf(handleNameVote(request(ballot(), { contentLength: String(maxBallotBytes + 1) }), definition, config, deps)), 413);
  assert.equal(await statusOf(handleNameVote(request('x'.repeat(maxBallotBytes + 1), { contentLength: undefined }), definition, config, deps)), 413);
  assert.equal(await statusOf(handleNameVote(request('', { contentLength: '0' }), definition, config, deps)), 413);
  assert.equal(await statusOf(handleNameVote(request('{not json'), definition, config, deps)), 400);
  assert.equal(saved.length, 0);
});

test('pretends to accept a honeypot ballot without saving it', async () => {
  const { saved, append } = recorder();
  const warnings = [];
  const result = await handleNameVote(request(ballot({ website: 'https://spam.example' })), definition, config, {
    append, now, log: { warn: message => warnings.push(message), error() {} },
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.accepted, true);
  assert.equal(saved.length, 0);
  assert.equal(warnings.length, 1);
});

test('asks a too-fast ballot to wait and refuses missing or forged stamps', async () => {
  const { saved, append } = recorder();
  const deps = { append, now, log: quietLog };
  assert.equal(await statusOf(handleNameVote(request(ballot({ token: issueNameVoteToken(config, now - 500) })), definition, config, deps)), 429);
  assert.equal(await statusOf(handleNameVote(request(ballot({ token: undefined })), definition, config, deps)), 400);
  const forged = issueNameVoteToken({ nameVoteGooglePrivateKey: 'another key' }, now - 60_000);
  assert.equal(await statusOf(handleNameVote(request(ballot({ token: forged })), definition, config, deps)), 400);
  assert.equal(saved.length, 0);
});

test('logs only the stage and status when Google fails', async () => {
  const errors = [];
  const append = async () => { throw Object.assign(new Error('secret details'), { stage: 'append', status: 429 }); };
  const status = await statusOf(handleNameVote(request(), definition, config, {
    append, now, log: { warn() {}, error: (...args) => errors.push(args) },
  }));
  assert.equal(status, 502);
  assert.deepEqual(errors, [['[name-vote] Google request failed', { stage: 'append', status: 429 }]]);
});

test('the stamp checks age bounds', () => {
  const token = issueNameVoteToken(config, now);
  assert.equal(checkNameVoteToken(token, config, now + minFillMs - 1), 'too-fast');
  assert.equal(checkNameVoteToken(token, config, now + minFillMs), 'ok');
  assert.equal(checkNameVoteToken(token, config, now + maxTokenAgeMs + 1), 'expired');
  const [issued, mac] = token.split('.');
  const tampered = `${issued}.${mac[0] === 'A' ? 'B' : 'A'}${mac.slice(1)}`;
  assert.equal(checkNameVoteToken(tampered, config, now + minFillMs), 'invalid');
  assert.equal(checkNameVoteToken(`${now + 1000}.${mac}`, config, now + minFillMs + 1000), 'invalid');
  assert.equal(checkNameVoteToken('nonsense', config, now), 'invalid');
});

test('names only the rejections that a retry of the same ballot cannot fix', async () => {
  const reasonOf = (body, settings = config, extra) => handleNameVote(
    request(body, extra), definition, settings, { append: async () => { throw new Error('busy'); }, now, log: quietLog },
  ).then(() => assert.fail('expected a rejection'), error => error.data?.reason);
  assert.equal(await reasonOf(ballot(), { ...config, public: { nameVoteEnabled: false } }), 'closed');
  assert.equal(await reasonOf(ballot({ choices: { [definition.companions[0].id]: ['Not on the list'] } })), 'invalid');
  assert.equal(await reasonOf('{'), 'invalid');
  assert.equal(await reasonOf(ballot({ token: undefined })), undefined);
  assert.equal(await reasonOf(ballot({ token: issueNameVoteToken(config, now - 1000) })), undefined);
  assert.equal(await reasonOf(ballot(), config, { origin: 'https://example.com' }), undefined);
  assert.equal(await reasonOf(ballot()), undefined); // Google failed: the row may exist
});

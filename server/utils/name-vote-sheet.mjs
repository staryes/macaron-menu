import { createHash, sign } from 'node:crypto';

const scope = 'https://www.googleapis.com/auth/spreadsheets';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const sheetIdPattern = /^[A-Za-z0-9_-]{20,200}$/;
const sheetTabPattern = /^[A-Za-z0-9 _-]{1,100}$/;
const serviceEmailPattern = /^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/;
let tokenCache;

export function nameVoteSheetConfigured(config) {
  return sheetIdPattern.test(config.nameVoteGoogleSheetId ?? '')
    && sheetTabPattern.test(config.nameVoteGoogleSheetTab ?? '')
    && serviceEmailPattern.test(config.nameVoteGoogleClientEmail ?? '')
    && typeof config.nameVoteGooglePrivateKey === 'string'
    && config.nameVoteGooglePrivateKey.includes('BEGIN PRIVATE KEY');
}

function spreadsheetText(value) {
  // RAW prevents Sheets from parsing formulas. This also protects later CSV exports.
  return /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
}

export function nameVoteRow(fields, definition) {
  return [
    fields.campaign,
    fields.submission_id,
    fields.submitted_at,
    ...definition.companions.map(companion => fields[companion.id]),
    spreadsheetText(fields.suggestion),
    fields.payload_hash,
  ];
}

export class GoogleRequestError extends Error {
  constructor(stage, status, message) {
    super(message || `Google ${stage} request failed (${status ?? 'no status'}).`);
    this.stage = stage;
    this.status = status;
  }
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const retryable = status => status === 429 || status >= 500;

// One request, retried once after a short pause when Google says it is busy
// (429, quota) or failing (5xx). A retried append can still add a duplicate
// row if the first one was saved; the summary script removes duplicate UUIDs.
async function send(stage, request, sleep) {
  const attempt = async () => {
    try {
      return await request();
    } catch (error) {
      throw new GoogleRequestError(stage, error?.name === 'TimeoutError' ? 'timeout' : 'network');
    }
  };
  let response = await attempt();
  if (!response.ok && retryable(response.status)) {
    await sleep(800 + Math.floor(Math.random() * 700));
    response = await attempt();
  }
  if (!response.ok) throw new GoogleRequestError(stage, response.status);
  return response;
}

export function columnLetter(count) {
  let letters = '';
  for (let rest = count; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters;
}

export function nameVoteColumnCount(definition) {
  // campaign, submission_id, submitted_at, one per companion, suggestion, payload_hash
  return definition.companions.length + 5;
}

export function nameVoteRange(tab, definition) {
  return `'${tab}'!A:${columnLetter(nameVoteColumnCount(definition))}`;
}

async function accessToken(config, fetchImpl, sleep) {
  const privateKey = config.nameVoteGooglePrivateKey.replace(/\\n/g, '\n');
  const credentialId = createHash('sha256')
    .update(config.nameVoteGoogleClientEmail).update('\0').update(privateKey).digest('hex');
  if (tokenCache?.credentialId === credentialId && tokenCache.expiresAt > Date.now() + 60_000) {
    return tokenCache.value;
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const message = `${encoded({ alg: 'RS256', typ: 'JWT' })}.${encoded({
    iss: config.nameVoteGoogleClientEmail,
    scope,
    aud: tokenUrl,
    iat: issuedAt,
    exp: issuedAt + 3600,
  })}`;
  const assertion = `${message}.${sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')}`;
  const response = await send('token', () => fetchImpl(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion,
    }),
    signal: AbortSignal.timeout(10_000),
  }), sleep);
  const result = await response.json();
  if (typeof result.access_token !== 'string' || !result.access_token) {
    throw new GoogleRequestError('token', response.status, 'Google did not return an access token.');
  }
  tokenCache = {
    credentialId,
    value: result.access_token,
    expiresAt: Date.now() + Math.min(Number(result.expires_in) || 3600, 3600) * 1000,
  };
  return tokenCache.value;
}

export async function appendNameVote(fields, definition, config, fetchImpl = fetch, { sleep = defaultSleep } = {}) {
  if (!nameVoteSheetConfigured(config)) throw new Error('Vote sheet is not configured.');
  const token = await accessToken(config, fetchImpl, sleep);
  const range = nameVoteRange(config.nameVoteGoogleSheetTab, definition);
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${config.nameVoteGoogleSheetId}/values/${encodeURIComponent(range)}:append`);
  url.searchParams.set('valueInputOption', 'RAW');
  url.searchParams.set('insertDataOption', 'INSERT_ROWS');
  let response;
  try {
    response = await send('append', () => fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ majorDimension: 'ROWS', values: [nameVoteRow(fields, definition)] }),
      signal: AbortSignal.timeout(10_000),
    }), sleep);
  } catch (error) {
    // A rejected token should not be reused by the next ballot.
    if (error?.status === 401) tokenCache = undefined;
    throw error;
  }
  const result = await response.json();
  if (result.updates?.updatedRows !== 1) {
    throw new GoogleRequestError('confirm', response.status, 'Google Sheets did not confirm one saved ballot.');
  }
  return { accepted: true, receipt: fields.submission_id };
}

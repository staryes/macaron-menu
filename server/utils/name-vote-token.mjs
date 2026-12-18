import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

// A signed "page opened at" stamp. It adds friction for scripts that post
// ballots without loading the page, and lets the server check a minimum
// fill time without storing anything about the visitor.
export const minFillMs = 3000;
export const maxTokenAgeMs = 24 * 60 * 60 * 1000;
const tokenPattern = /^\d{13}\.[A-Za-z0-9_-]{43}$/;

function tokenKey(config) {
  // Derived from the existing private key so no extra secret is needed.
  return createHash('sha256')
    .update('enki-name-vote-token\0')
    .update(String(config.nameVoteGooglePrivateKey ?? ''))
    .digest();
}

function signature(issued, config) {
  return createHmac('sha256', tokenKey(config)).update(issued).digest();
}

export function issueNameVoteToken(config, now = Date.now()) {
  const issued = String(Math.floor(now)).padStart(13, '0');
  return `${issued}.${signature(issued, config).toString('base64url')}`;
}

// Returns 'ok', 'invalid', 'too-fast' or 'expired'.
export function checkNameVoteToken(token, config, now = Date.now()) {
  if (typeof token !== 'string' || !tokenPattern.test(token)) return 'invalid';
  const [issued, mac] = token.split('.');
  const expected = signature(issued, config);
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
  const age = now - Number(issued);
  if (age < minFillMs) return 'too-fast';
  if (age > maxTokenAgeMs) return 'expired';
  return 'ok';
}

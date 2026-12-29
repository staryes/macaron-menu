import { validateNameVote, votingEnabled } from './name-vote.mjs';
import { appendNameVote, nameVoteSheetConfigured } from './name-vote-sheet.mjs';
import { checkNameVoteToken } from './name-vote-token.mjs';

export const maxBallotBytes = 16384;

export class NameVoteRequestError extends Error {
  // reason: 'closed' or 'invalid' when resending the same ballot cannot succeed,
  // so the page can unlock it. Leave it out for anything a retry may fix.
  constructor(statusCode, message, reason) {
    super(message);
    this.statusCode = statusCode;
    this.data = reason && { reason };
  }
}

export function nameVoteOpen(config) {
  return votingEnabled(config.public?.nameVoteEnabled) && nameVoteSheetConfigured(config);
}

// Framework-free request handling so it can be tested without Nuxt.
// request: { origin, expectedOrigin, contentType, contentLength, readBody }
export async function handleNameVote(request, definition, config, deps = {}) {
  const { append = appendNameVote, now = Date.now(), log = console } = deps;
  if (!nameVoteOpen(config)) throw new NameVoteRequestError(503, 'Voting is not open yet.', 'closed');
  if (!request.origin || request.origin !== request.expectedOrigin) {
    throw new NameVoteRequestError(403, 'Please submit the ballot from this website.');
  }
  if (request.contentType?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new NameVoteRequestError(415, 'A JSON ballot is required.');
  }
  if (Number(request.contentLength || 0) > maxBallotBytes) {
    throw new NameVoteRequestError(413, 'The ballot is too large.');
  }
  const rawBody = await request.readBody();
  if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > maxBallotBytes) {
    throw new NameVoteRequestError(413, 'The ballot is empty or too large.');
  }
  let body;
  let fields;
  try {
    body = JSON.parse(rawBody);
    fields = validateNameVote(body, definition);
  } catch (error) {
    throw new NameVoteRequestError(400, error.message || 'The ballot is not valid.', 'invalid');
  }

  // Honeypot: people never see this field. Answer as if accepted so a bot
  // gets no signal, but save nothing.
  if (typeof body.website === 'string' && body.website.trim()) {
    log.warn('[name-vote] honeypot ballot ignored');
    return { status: 201, body: { accepted: true, receipt: fields.submission_id } };
  }

  const tokenState = checkNameVoteToken(body.token, config, now);
  if (tokenState === 'too-fast') {
    throw new NameVoteRequestError(429, 'Please take a moment to review your choices, then try again.');
  }
  if (tokenState !== 'ok') {
    throw new NameVoteRequestError(400, 'Please reload the page and try again. Your choices are kept.');
  }

  try {
    const receipt = await append(fields, definition, config);
    return { status: 201, body: receipt };
  } catch (error) {
    // Only the stage and Google's status code: never the ballot or credentials.
    log.error('[name-vote] Google request failed', { stage: error?.stage ?? 'unknown', status: error?.status ?? null });
    throw new NameVoteRequestError(502, 'The vote could not be confirmed. Please try again later.');
  }
}

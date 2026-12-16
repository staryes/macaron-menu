import { createError, defineEventHandler, getHeader, getRequestURL, readRawBody, setHeader, setResponseStatus } from 'h3';
import definition from '../../assets/name-vote/ballot.json';
import { validateNameVote, votingEnabled } from '../utils/name-vote.mjs';
import { appendNameVote, nameVoteSheetConfigured } from '../utils/name-vote-sheet.mjs';

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store');
  const config = useRuntimeConfig(event);
  if (!votingEnabled(config.public.nameVoteEnabled) || !nameVoteSheetConfigured(config)) {
    throw createError({ statusCode: 503, statusMessage: 'Voting is not open yet.' });
  }
  if (getHeader(event, 'origin') !== getRequestURL(event).origin) {
    throw createError({ statusCode: 403, statusMessage: 'Please submit the ballot from this website.' });
  }
  if (getHeader(event, 'content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw createError({ statusCode: 415, statusMessage: 'A JSON ballot is required.' });
  }
  if (Number(getHeader(event, 'content-length') || 0) > 16384) {
    throw createError({ statusCode: 413, statusMessage: 'The ballot is too large.' });
  }
  const rawBody = await readRawBody(event);
  if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > 16384) {
    throw createError({ statusCode: 413, statusMessage: 'The ballot is empty or too large.' });
  }
  let fields;
  try {
    fields = validateNameVote(JSON.parse(rawBody), definition);
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: error.message || 'The ballot is not valid.' });
  }
  try {
    const receipt = await appendNameVote(fields, definition, config);
    setResponseStatus(event, 201);
    return receipt;
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'The vote could not be confirmed. Please try again later.' });
  }
});

import { createError, defineEventHandler, setHeader } from 'h3';
import { nameVoteOpen } from '../utils/name-vote-request.mjs';
import { issueNameVoteToken } from '../utils/name-vote-token.mjs';

export default defineEventHandler(event => {
  setHeader(event, 'Cache-Control', 'no-store');
  const config = useRuntimeConfig(event);
  if (!nameVoteOpen(config)) {
    throw createError({ statusCode: 503, statusMessage: 'Voting is not open yet.', data: { reason: 'closed' } });
  }
  return { token: issueNameVoteToken(config) };
});

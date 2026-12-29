import { createError, defineEventHandler, getHeader, getRequestURL, readRawBody, setHeader, setResponseStatus } from 'h3';
import definition from '../../assets/name-vote/ballot.json';
import { handleNameVote, NameVoteRequestError } from '../utils/name-vote-request.mjs';

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store');
  const config = useRuntimeConfig(event);
  try {
    const result = await handleNameVote({
      origin: getHeader(event, 'origin'),
      expectedOrigin: getRequestURL(event).origin,
      contentType: getHeader(event, 'content-type'),
      contentLength: getHeader(event, 'content-length'),
      readBody: () => readRawBody(event),
    }, definition, config);
    setResponseStatus(event, result.status);
    return result.body;
  } catch (error) {
    if (error instanceof NameVoteRequestError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message, data: error.data });
    }
    throw error;
  }
});

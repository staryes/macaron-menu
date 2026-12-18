// Lets Netlify apply its rate limit to the ballot API before the Nuxt server
// function runs. The function itself does nothing: returning undefined passes
// the request on unchanged. Netlify counts requests per visitor IP and domain
// on its own side; this site stores no IP. Over the limit, Netlify answers 429.
//
// Free plans allow 2 code-based rate limit rules per project.
export default () => undefined;

export const config = {
  path: ['/api/name-vote', '/api/name-vote-token'],
  rateLimit: {
    windowLimit: 10,
    windowSize: 60,
    aggregateBy: ['ip', 'domain'],
  },
};

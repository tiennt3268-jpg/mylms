import { createClient } from '@libsql/client/web';
import { createRemoteJWKSet } from 'jose';
import { createApp } from '../server/app.js';
import { openStorage } from '../server/storage.js';

const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken, GOOGLE_CLIENT_ID: clientId } = process.env;
const missing = Object.entries({ TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken, GOOGLE_CLIENT_ID: clientId })
  .filter(([, value]) => !value).map(([name]) => name);

const app = missing.length
  ? () => Response.json({ error: 'MyLMS is not set up yet. Add these to the Vercel project, then redeploy: ' + missing.join(', ') }, { status: 503 })
  : createApp({
      storage: openStorage(createClient({ url, authToken })),
      googleKeys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
      clientId, secret: authToken
    });

export default { fetch: request => app(request) };

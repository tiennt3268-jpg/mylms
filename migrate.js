// Creates or updates the database tables. Runs on every Vercel build.
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/web';

export async function migrate(client) {
  await client.execute('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  const done = new Set((await client.execute('SELECT name FROM schema_migrations')).rows.map(row => row.name));
  const folder = new URL('./migrations/', import.meta.url);
  for (const name of readdirSync(folder).sort()) {
    if (done.has(name)) continue;
    const statements = readFileSync(new URL(name, folder), 'utf8').split('--> statement-breakpoint');
    await client.batch([...statements, { sql: 'INSERT INTO schema_migrations VALUES (?)', args: [name] }], 'write');
    console.log('Applied ' + name);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;
  if (url) await migrate(createClient({ url, authToken }));
  else console.warn('TURSO_DATABASE_URL is not set: tables were not created. Connect the database, then redeploy.');
}

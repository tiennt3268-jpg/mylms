// Gives the handlers the same DB and BUCKET interface as the offline app, backed by Turso.
const partSize = 1024 * 1024;

export function openStorage(client) {
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...values) => statement(sql, values),
    async first() { return (await client.execute({ sql, args })).rows[0] ?? null; },
    async all() { return { results: (await client.execute({ sql, args })).rows }; },
    async run() { return { meta: { changes: (await client.execute({ sql, args })).rowsAffected } }; }
  });
  const DB = {
    prepare: sql => statement(sql),
    batch: async statements => (await client.batch(statements.map(({ sql, args }) => ({ sql, args })), 'write')).map(r => ({ meta: { changes: r.rowsAffected } }))
  };

  const readPart = async (key, part) =>
    (await client.execute({ sql: 'SELECT data,size,content_type FROM stored_files WHERE key=? AND part=?', args: [key, part] })).rows[0];

  const BUCKET = {
    async put(key, data, options) {
      const bytes = new Uint8Array(data), now = new Date().toISOString();
      await this.delete([key]);
      // Part 0 goes last: a file whose upload stopped halfway is never readable.
      for (let part = Math.max(0, Math.ceil(bytes.length / partSize) - 1); part >= 0; part--) {
        await client.execute({
          sql: 'INSERT INTO stored_files (key,part,data,size,content_type,created_at) VALUES (?,?,?,?,?,?)',
          args: [key, part, bytes.slice(part * partSize, (part + 1) * partSize), bytes.length,
            options?.httpMetadata?.contentType ?? 'application/octet-stream', now]
        });
      }
    },
    async head(key) {
      const row = (await client.execute({ sql: 'SELECT size FROM stored_files WHERE key=? AND part=0', args: [key] })).rows[0];
      return row ? { key, size: row.size } : null;
    },
    async get(key) {
      const first = await readPart(key, 0);
      if (!first) return null;
      let part = 0;
      const body = new ReadableStream({
        async pull(controller) {
          const row = part ? await readPart(key, part) : first;
          if (!row) throw Error('Stored file is incomplete: ' + key);
          controller.enqueue(new Uint8Array(row.data));
          if (++part * partSize >= first.size) controller.close();
        }
      });
      return { key, size: first.size, body, text: () => new Response(body).text() };
    },
    async list({ prefix }) {
      const { rows } = await client.execute({ sql: 'SELECT DISTINCT key FROM stored_files WHERE key>=? AND key<?', args: [prefix, prefix + '\uffff'] });
      return { objects: rows.map(row => ({ key: row.key })), truncated: false };
    },
    async delete(keys) {
      if (keys.length) await client.batch(keys.map(key => ({ sql: 'DELETE FROM stored_files WHERE key=?', args: [key] })), 'write');
    }
  };
  return { DB, BUCKET };
}

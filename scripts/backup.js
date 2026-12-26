import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { connectPostgres } from '../postgres.js';

export async function backup(client, file) {
  const { rows } = await client.query(`
    SELECT (SELECT json_agg(r ORDER BY rowid) FROM ratings r) AS ratings,
           (SELECT json_agg(c) FROM city_ratings c) AS cities`);
  const data = { version: 1, ratings: rows[0].ratings ?? [], cities: rows[0].cities ?? [] };
  await writeFile(file, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
}

export async function restore(client, file) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  if (data.version !== 1 || !Array.isArray(data.ratings) || !Array.isArray(data.cities))
    throw new Error('Invalid backup');
  await client.query('BEGIN');
  try {
    await client.query('LOCK TABLE ratings,city_ratings IN EXCLUSIVE MODE');
    const { rows } = await client.query('SELECT 1 FROM ratings UNION ALL SELECT 1 FROM city_ratings LIMIT 1');
    if (rows.length) throw new Error('Destination must be empty');
    for (const r of data.ratings)
      await client.query('INSERT INTO ratings(id,country,role,score,comment) VALUES($1,$2,$3,$4,$5)',
        [r.id, r.country, r.role, r.score, r.comment]);
    for (const c of data.cities)
      await client.query('INSERT INTO city_ratings(city,country,id,score) VALUES($1,$2,$3,$4)',
        [c.city, c.country, c.id, c.score]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , action, file] = process.argv;
  if (!['backup', 'restore'].includes(action) || !file || !process.env.DATABASE_URL)
    throw new Error('Set DATABASE_URL and use backup or restore with a file path');
  let pool, client;
  try {
    pool = await connectPostgres(process.env.DATABASE_URL, false);
    client = await pool.connect();
    await (action === 'backup' ? backup : restore)(client, file);
    console.log('Completed', action);
  } catch {
    console.error('Operation failed. Check connection, file and schema. Restore requires empty tables.');
    process.exitCode = 1;
  } finally {
    client?.release();
    await pool?.end();
  }
}

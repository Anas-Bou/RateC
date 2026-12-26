import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, restore } from '../scripts/backup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../server.js';
import { schema, postgresStore } from '../postgres.js';

test('production never falls back to local ratings', () => {
  for (const url of ['', 'bad-secret']) {
    const child = spawnSync(process.execPath, ['server.js'], {
      env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: url },
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /DATABASE_URL/);
    assert.doesNotMatch(child.stderr, /bad-secret/);
  }
});

test('PostgreSQL retains votes across server restarts and rolls back incomplete submissions', async (t) => {
  const db = new PGlite();
  const client = { query: db.query.bind(db), release() {} };
  const pool = { ...client, connect: async () => client, end() {} };
  let server, base, cookie = '';
  async function start() {
    await db.exec(schema);
    server = createApp({ pool }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api/';
  }
  t.after(async () => {
    server?.close();
    await db.close();
  });
  async function request(path, method = 'GET', body) {
    const response = await fetch(base + path, {
      method, body: JSON.stringify(body),
      headers: { cookie, 'x-ratec': '1', 'content-type': 'application/json' },
    });
    assert.equal(response.status, 200, path);
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return response.json();
  }
  await start();
  const { city } = await request('verify/JP', 'POST', { source: 'photo', latitude: 35.012, longitude: 135.768 });
  const country = async () => (await request('countries')).countries.find(c => c.code === 'JP');
  const rating = { role: 'visitor', score: 4, comment: "J'aime Kyoto" };
  await request('ratings/JP', 'PUT', { ...rating, cities: [{ id: city.id, score: 5 }] });
  await new Promise(resolve => server.close(resolve));
  await start();
  assert.equal((await country()).myCityCount, 1);
  assert.equal((await country()).average, 4);
  assert.equal((await request('comments/JP')).items[0].comment, rating.comment);
  const cityPath = 'cities/JP/' + city.id;
  const mine = async () => (await request('cities/JP?q=Kyoto')).items[0].mine;
  assert.equal(await mine(), 5);
  await request(cityPath, 'PUT', { score: 3 });
  await request('ratings/JP', 'PUT', { ...rating, score: 2 });
  assert.equal((await country()).count, 1);
  assert.equal((await country()).mine.score, 2);
  assert.equal(await mine(), 3);
  await assert.rejects(postgresStore(pool).save(['test','FR','visitor',4,''], [[1,'FR','test',9]]), /check constraint/i);
  assert.equal((await db.query("SELECT id FROM ratings WHERE country='FR'")).rows.length, 0);
  const dir = await mkdtemp(join(tmpdir(), 'ratec-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'ratings.json');
  await backup(client, file);
  await assert.rejects(backup(client, file), /EEXIST/);
  await assert.rejects(restore(client, file), /empty/);
  await request('ratings/JP', 'DELETE');
  assert.equal((await country()).count, 0);
  assert.equal(await mine(), 3);
  await request(cityPath, 'DELETE');
  assert.equal((await country()).myCityCount, 0);
  await restore(client, file);
  assert.equal((await country()).mine.comment, rating.comment);
  assert.equal(await mine(), 3);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';

const tokyo = () => ({
  source: 'device',
  latitude: 35.67,
  longitude: 139.7,
  accuracy: 25,
  timestamp: Date.now(),
});
const rating = { role: 'visitor', score: 4 };
async function setup(t, demo = false, database) {
  const app = createApp({ demo, database }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    const closed = once(app, 'close');
    app.close();
    await closed;
  });
  const base = 'http://127.0.0.1:' + app.address().port + '/api/';
  return async () => {
    const response = await fetch(base + 'countries');
    assert.equal(response.headers.get('set-cookie'), null);
    let cookie = '';
    const initial = await response.json();
    async function request(url, method = 'GET', value) {
      const image = Buffer.isBuffer(value);
      const result = await fetch(base + url, {
        method,
        headers: { cookie, 'x-ratec': '1', 'content-type': image ? 'image/jpeg' : 'application/json' },
        body: image ? value : JSON.stringify(value),
      });
      if (result.headers.has('set-cookie')) cookie = result.headers.get('set-cookie').split(';')[0];
      return result;
    }
    return {
      initial,
      async country(code) {
        const { countries } = await (await request('countries')).json();
        return countries.find((c) => c.code === code);
      },
      verify: (code, value) => request('verify/' + code, 'POST', value),
      rate: (code, value) => request('ratings/' + code, 'PUT', value),
      comments: async (code) => (await request('comments/' + code)).json(),
      cities: async (code) => (await request('cities/' + code)).json(),
      cityScore: (code, city, score) => request('cities/' + code + '/' + city, 'PUT', { score }),
      removeCity: (code, city) => request('cities/' + code + '/' + city, 'DELETE'),
      remove: (code) => request('ratings/' + code, 'DELETE'),
    };
  };
}
test('health checks pass without creating a session or showing samples', async (t) => {
  const app = createApp().listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const base = 'http://127.0.0.1:' + app.address().port;
  for (const method of ['GET', 'HEAD']) {
    const response = await fetch(base + '/healthz', { method });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    if (method === 'GET') assert.deepEqual(await response.json(), { ok: true });
  }
  const catalog = await (await fetch(base + '/api/countries')).json();
  assert.equal(catalog.demo, false);
});
test('195 unique countries, no sample data in live mode', async (t) => {
  const session = await setup(t);
  const { initial } = await session();
  assert.equal(new Set(initial.countries.map((c) => c.code)).size, 195);
  assert(initial.countries.every((c) => !c.count && !c.sample && !c.mine));
  assert.equal(initial.demo, false);
});
test('demo scores never confer eligibility', async (t) => {
  const session = await setup(t, true),
    user = await session();
  assert((await user.country('JP')).count > 0);
  assert.equal((await user.rate('JP', rating)).status, 403);
});
test('evidence must be valid, recent, precise, and in the right country', async (t) => {
  const session = await setup(t),
    user = await session();
  assert.equal((await user.verify('XX', tokyo())).status, 404);
  assert.equal((await user.verify('FR', tokyo())).status, 403);
  for (const item of [
    {},
    { accuracy: 50000 },
    { timestamp: 1 },
    { longitude: 181 },
    { latitude: '35.67' },
  ]) {
    const coords = Object.keys(item).length ? { ...tokyo(), ...item } : item;
    assert.equal((await user.verify('JP', coords)).status, 422);
  }
  assert.equal((await user.rate('JP', rating)).status, 403);
});
test('proof is session- and country-bound, edits replace a score, deletion resets eligibility', async (t) => {
  const session = await setup(t),
    a = await session(),
    b = await session();
  assert.equal((await a.verify('JP', tokyo())).status, 200);
  assert.equal((await b.rate('JP', rating)).status, 403);
  assert.equal((await a.rate('FR', rating)).status, 403);
  for (const item of [{ score: 0 }, { score: 6 }, { score: 2.5 }, { role: 'other' }])
    assert.equal((await a.rate('JP', { ...rating, ...item })).status, 400);
  assert.equal((await a.rate('JP', rating)).status, 200);
  assert.equal((await b.country('JP')).mine, undefined);
  await a.rate('JP', { role: 'resident', score: 5 });
  const edited = await a.country('JP');
  assert.equal(edited.count, 1);
  assert.equal(edited.groups[1].average, 5);
  assert.equal(edited.groups[0].count, 0);
  await b.verify('JP', tokyo());
  await b.rate('JP', rating);
  assert.equal((await a.country('JP')).average, 4.5);
  await a.remove('JP');
  assert.equal((await b.country('JP')).count, 1);
  assert.equal((await a.rate('JP', rating)).status, 403);
});
test('photo files are refused, only the matching location qualifies', async (t) => {
  const session = await setup(t),
    user = await session();
  const photo = { source: 'photo', latitude: 35.667, longitude: 139.7 };
  assert.equal((await user.verify('JP', Buffer.from([255, 216, 255]))).status, 415);
  assert.equal((await user.verify('JP', { source: 'photo' })).status, 422);
  assert.equal((await user.verify('IT', photo)).status, 403);
  assert.equal((await user.verify('JP', photo)).status, 200);
  assert.equal((await user.rate('JP', rating)).status, 200);
});
test('only submitted ratings persist, with unrelated edit keys and no verification history', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ratec-'));
  const database = join(dir, 'test.sqlite');
  const legacy = new DatabaseSync(database);
  legacy.exec(`CREATE TABLE visitors(id TEXT PRIMARY KEY);
    CREATE TABLE eligibility(id TEXT,country TEXT,expires INTEGER);
    CREATE TABLE ratings(id TEXT,country TEXT,role TEXT,score INTEGER,PRIMARY KEY(id,country));
    INSERT INTO visitors VALUES('old');
    INSERT INTO eligibility VALUES('old','JP',1);
    INSERT INTO ratings VALUES('old','CH','visitor',5);`);
  legacy.close();
  const session = await setup(t, false, database);
  const db = new DatabaseSync(database, { readOnly: true });
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const a = await session();
  await a.verify('JP', tokyo());
  assert.deepEqual(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => row.name),
    ['ratings', 'city_ratings'],
  );
  const rows = () => db.prepare('SELECT * FROM ratings').all();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM city_ratings').get().n, 0);
  assert.deepEqual(
    db
      .prepare('PRAGMA table_info(city_ratings)')
      .all()
      .map((row) => row.name),
    ['city', 'country', 'id', 'score'],
  );
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].score, 5);
  assert.notEqual(rows()[0].id, 'old');
  await a.rate('JP', rating);
  await a.verify('FR', { source: 'photo', latitude: 48.857, longitude: 2.352 });
  await a.rate('FR', rating);
  assert.equal(new Set(rows().map((row) => row.id)).size, 3);
  assert.deepEqual(Object.keys(rows()[0]), ['id', 'country', 'role', 'score', 'comment']);
  assert.equal((await a.country('JP')).mine.score, 4);
  assert.equal((await a.country('FR')).mine.score, 4);
});
test('optional public comments stay with a verified rating and can be edited and removed', async (t) => {
  const session = await setup(t),
    a = await session(),
    b = await session();
  const comment = 'A beautiful place.';
  assert.equal((await a.rate('JP', { ...rating, comment })).status, 403);
  await a.verify('JP', tokyo());
  for (const invalid of ['x'.repeat(401), null, {}, 'a\0b'])
    assert.equal((await a.rate('JP', { ...rating, comment: invalid })).status, 400);
  await a.rate('JP', rating);
  assert.deepEqual((await b.comments('JP')).items, []);
  await a.rate('JP', { ...rating, comment: '  ' + comment + ' ' });
  assert.deepEqual((await b.comments('JP')).items, [{ ...rating, comment }]);
  assert.deepEqual((await b.comments('FR')).items, []);
  await a.rate('JP', { ...rating, comment: '  ' });
  assert.deepEqual((await b.comments('JP')).items, []);
  await a.rate('JP', { ...rating, comment });
  await a.remove('JP');
  assert.deepEqual((await b.comments('JP')).items, []);
});
const kyoto = { source: 'photo', latitude: 35.012, longitude: 135.768 };
const osaka = { source: 'photo', latitude: 34.694, longitude: 135.502 };
test('city coverage and aliases within a country', async (t) => {
  const session = await setup(t),
    a = await session();
  const { cityPage } = await import('../cities.js');
  const sizes = a.initial.countries.map(
    (c) => cityPage(c.code, new URLSearchParams('preview=1'), [], new Map(), false).total,
  );
  assert(sizes.every((size) => size > 0));
  assert.equal((await a.cities('CH?q=zurich')).items[0].name, 'Zürich');
  assert.equal((await a.cities('DE?q=München')).items[0].name, 'Munich');
  assert.equal((await a.cities('JP?q=Kyoto')).items[0].name, 'Kyoto');
  assert.equal((await a.cities('FR?q=Kyoto')).total, 0);
});
test('city checks are independent and an invalid city prevents a partial submission', async (t) => {
  const session = await setup(t),
    a = await session(),
    b = await session();
  const city = (await (await a.verify('JP', kyoto)).json()).city;
  assert.equal(city.name, 'Kyoto');
  const other = (await a.cities('JP?q=Osaka')).items[0];
  assert.equal((await a.verify('JP/' + other.id, kyoto)).status, 403);
  assert.equal((await a.cityScore('FR', city.id, 1)).status, 404);
  assert.equal((await a.cityScore('JP', other.id, 3)).status, 403);
  assert.equal((await b.cityScore('JP', city.id, 2)).status, 403);
  assert.equal((await a.cityScore('JP', city.id, 0)).status, 400);
  const cities = [
    { id: city.id, score: 5 },
    { id: other.id, score: 3 },
  ];
  assert.equal((await a.rate('JP', { ...rating, cities })).status, 403);
  assert.equal((await a.country('JP')).count, 0);
  assert.equal((await a.cities('JP?q=Kyoto')).items[0].count, 0);
  assert.equal((await a.verify('JP/' + other.id, osaka)).status, 200);
  assert.equal((await a.rate('JP', { ...rating, cities: [cities[0], cities[0]] })).status, 400);
  assert.equal(
    (await a.rate('JP', { ...rating, cities: [{ ...cities[0], comment: 'city comment' }] })).status,
    400,
  );
  assert.equal((await a.rate('JP', { ...rating, cities, comment: 'Country only' })).status, 200);
  const country = await a.country('JP');
  assert.equal(country.myCityCount, 2);
  assert.equal(country.count, 1);
  assert.equal(country.average, 4);
  assert.equal((await b.country('JP')).myCityCount, 0);
  const rows = (await b.cities('JP')).items;
  assert.equal(rows.find((c) => c.id === city.id).average, 5);
  assert.equal(rows.find((c) => c.id === other.id).average, 3);
  assert.equal(rows.find((c) => c.id === city.id).mine, undefined);
  await b.verify('JP', kyoto);
  await b.cityScore('JP', city.id, 1);
  assert.equal((await b.country('JP')).mine, undefined);
  assert.equal((await a.cities('JP?q=Kyoto')).items[0].average, 3);
  await a.cityScore('JP', city.id, 3);
  const result = (await a.cities('JP?q=Kyoto')).items[0];
  assert.equal(result.count, 2);
  assert.equal(result.average, 2);
  assert.equal(result.mine, 3);
  await a.removeCity('JP', city.id);
  assert.equal((await a.cityScore('JP', city.id, 5)).status, 403);
  assert.equal((await a.country('JP')).average, 4);
  assert.equal((await a.comments('JP')).items[0].comment, 'Country only');
  await a.remove('JP');
  assert.equal((await a.country('JP')).myCityCount, 1);
  assert.equal((await a.cities('JP?q=Osaka')).items[0].mine, 3);
});
test('a broad location match gives country eligibility only', async (t) => {
  const session = await setup(t),
    a = await session();
  const coords = { ...tokyo(), accuracy: 3000 };
  assert.equal((await (await a.verify('JP', coords)).json()).city, null);
  assert.equal((await a.rate('JP', rating)).status, 200);
  const tokyoCity = (await a.cities('JP?q=Tokyo')).items[0];
  assert.equal((await a.cityScore('JP', tokyoCity.id, 4)).status, 403);
});

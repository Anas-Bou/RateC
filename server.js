import { connectPostgres, postgresStore } from './postgres.js';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { iso1A2Code } from '@rapideditor/country-coder';
import * as icons from 'lucide';
import { countries, byCode } from './countries.js';
import { cityInfo, cityPage, lookupCity, matchCity } from './cities.js';

const assets = new Map([
  ['/', 'public/index.html'],
  ['/privacy', 'public/privacy.html'],
  ['/app.js', 'public/app.js'],
  ['/gps.js', 'node_modules/exifr/dist/lite.esm.js'],
  ['/style.css', 'public/style.css'],
  ['/logo.svg', 'public/logo.svg'],
  ['/landmarks.png', 'public/landmarks.png'],
  ['/sans.woff2', 'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'],
  ['/serif.woff2', 'node_modules/@fontsource-variable/lora/files/lora-latin-wght-italic.woff2'],
]);
for (const { code } of countries) {
  assets.set('/photos/' + code + '.webp', 'public/photos/' + code + '.webp');
  assets.set('/flags/' + code + '.svg', 'node_modules/country-flag-icons/3x2/' + code + '.svg');
}
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  webp: 'image/webp',
  png: 'image/png',
};

// Ship only the icons used in the interface.
const iconNames =
  'Plus Search Bookmark ArrowUpDown ChevronDown ChevronRight Globe Grid2X2 List Star X Check ArrowLeft MapPin Camera ShieldCheck ArrowRight Navigation Compass CircleHelp Trash2 CircleCheck LoaderCircle'.split(
    ' ',
  );
const sprite =
  '<svg xmlns="http://www.w3.org/2000/svg">' +
  iconNames
    .map((name) => {
      const nodes = icons[name][2]
        .map(
          ([tag, props]) =>
            '<' +
            tag +
            ' ' +
            Object.entries(props)
              .map(([k, v]) => k + '="' + v + '"')
              .join(' ') +
            '/>',
        )
        .join('');
      return '<symbol viewBox="0 0 24 24" id="' + name + '">' + nodes + '</symbol>';
    })
    .join('') +
  '</svg>';

// These illustrative counts never enter the database or the standard server.
const examples = {
  JP: [4.93, 2841],
  CH: [4.89, 1926],
  IT: [4.84, 3217],
  TH: [4.81, 2154],
  GR: [4.79, 1742],
  NZ: [4.77, 1256],
  PT: [4.76, 1837],
  CA: [4.73, 2091],
  FR: [4.68, 3104],
  ES: [4.65, 2581],
  NO: [4.63, 985],
  ID: [4.62, 1704],
  AU: [4.61, 1469],
  BR: [4.6, 1635],
  NL: [4.59, 1121],
  KE: [4.57, 671],
  VN: [4.56, 1502],
  GB: [4.55, 2340],
  KR: [4.54, 831],
  TR: [4.52, 1857],
  US: [4.5, 3704],
  MX: [4.49, 1263],
  EG: [4.47, 976],
  IN: [4.46, 1785],
  AE: [4.43, 740],
};
function requireThat(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
async function body(req, limit = 4096) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    requireThat(bytes <= limit, 413, 'This request is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function json(req) {
  requireThat(req.headers['content-type'] === 'application/json', 415, 'Expected JSON.');
  const raw = await body(req);
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    requireThat(false, 400, 'Invalid request.');
  }
}
async function verify(req, country) {
  const coords = await json(req);
  requireThat(['photo', 'device'].includes(coords.source), 422, 'Choose a location check.');
  if (coords.source === 'device') {
    requireThat(
      Number.isFinite(coords.accuracy) && coords.accuracy > 0 && coords.accuracy <= 5000,
      422,
      'The location is too imprecise. Enable precise location or use a photo.',
    );
    requireThat(
      Number.isFinite(coords.timestamp) && Math.abs(Date.now() - coords.timestamp) < 120000,
      422,
      'This location has expired. Please try again.',
    );
  }
  const { latitude, longitude } = coords;
  requireThat(
    Number.isFinite(latitude) &&
      Math.abs(latitude) <= 90 &&
      Number.isFinite(longitude) &&
      Math.abs(longitude) <= 180,
    422,
    'Location data is missing or invalid.',
  );
  requireThat(
    iso1A2Code([longitude, latitude]) === country.code,
    403,
    'That location does not match ' + country.name + '. Try a different photo or country.',
  );
  return matchCity(country.code, coords);
}
const hash = (s) => createHash('sha256').update(s).digest('hex');

const editKey = (id, code) => hash(id + ':' + code);
function sqliteStore(database) {
  const db = new DatabaseSync(database);
  const query = (sql) => db.prepare(sql);
  // Only an individual rating needs an edit key. A database export should
  // not link a browser's ratings across countries.

  db.exec(`
    PRAGMA secure_delete=ON;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS ratings (
      id TEXT NOT NULL, country TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('visitor','resident')),
      score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(id,country)
    );
  `);
  if (
    !query('PRAGMA table_info(ratings)')
      .all()
      .some((column) => column.name === 'comment')
  ) {
    db.exec("ALTER TABLE ratings ADD COLUMN comment TEXT NOT NULL DEFAULT ''");
    const migrate = query('UPDATE ratings SET id=? WHERE id=? AND country=?');
    for (const { id, country } of query('SELECT id,country FROM ratings').all()) {
      migrate.run(editKey(id, country), id, country);
    }
  }
  db.exec(`
    DROP TABLE IF EXISTS eligibility;
    DROP TABLE IF EXISTS visitors;
    CREATE INDEX IF NOT EXISTS comments_by_country ON ratings(country) WHERE comment <> '';
    CREATE TABLE IF NOT EXISTS city_ratings (
      city INTEGER NOT NULL,
      country TEXT NOT NULL,
      id TEXT NOT NULL,
      score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
      PRIMARY KEY(city,id)
    );
    CREATE INDEX IF NOT EXISTS city_by_country ON city_ratings(country,city);
    COMMIT;
  `);
  const writeCountry = query('INSERT OR REPLACE INTO ratings(id,country,role,score,comment) VALUES(?,?,?,?,?)');
  const writeCity = query('INSERT OR REPLACE INTO city_ratings(city,country,id,score) VALUES(?,?,?,?)');
  function save(country, cities) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (country) writeCountry.run(...country);
      for (const city of cities) writeCity.run(...city);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { query, save, close: () => db.close() };
}

export function createApp({ database = ':memory:', demo = false, pool } = {}) {
  const store = pool ? postgresStore(pool) : sqliteStore(database);
  const { query } = store;
  const cookieName = demo ? 'ratecDemo' : 'ratec';
  const cookiePattern = new RegExp('(?:^|; *)' + cookieName + '=([a-f0-9]{64})(?:;|$)');
  // Only keep a one-way, country-specific key and a deadline in process memory.
  const grants = new Map();
  const sweep = setInterval(() => {
    for (const [key, deadline] of grants) if (deadline <= Date.now()) grants.delete(key);
  }, 30000).unref();
  const myRatings = query(
    `SELECT country,role,score,comment FROM ratings WHERE id IN (${countries.map(() => '?').join(',')})`,
  );
  const cityKey = (id, city) => editKey(id, 'city:' + city);
  const ownCity = query('SELECT score FROM city_ratings WHERE city=? AND id=?');
  const cityTotals = query(
    'SELECT city,CAST(COUNT(*) AS INTEGER) n,CAST(SUM(score) AS INTEGER) points FROM city_ratings WHERE country=? GROUP BY city',
  );
  async function personalCities(id, rows) {
    const mine = new Map();
    if (!id) return mine;
    for (let i = 0; i < rows.length; i += 500) {
      const keys = rows.slice(i, i + 500).map(({ city }) => cityKey(id, city));
      const matches = await query(
        'SELECT city,score FROM city_ratings WHERE id IN (' + keys.map(() => '?').join(',') + ')',
      ).all(...keys);
      for (const row of matches) mine.set(row.city, row.score);
    }
    return mine;
  }
  async function cityResults(code, params, id) {
    const totals = await cityTotals.all(code);
    const mine = await personalCities(id, totals);
    const result = cityPage(code, params, totals, mine, demo);
    for (const item of result.items) {
      if (id && grants.get(cityKey(id, item.id)) > Date.now()) item.eligible = true;
    }
    return result;
  }
  async function validateCity(id, code, entry) {
    const city = lookupCity(code, entry?.id);
    requireThat(city, 400, 'Choose a city in this country.');
    requireThat(
      Number.isInteger(entry.score) &&
        entry.score >= 1 &&
        entry.score <= 5 &&
        Object.keys(entry).every((k) => k === 'id' || k === 'score'),
      400,
      'City ratings accept only 1 to 5 stars.',
    );
    const key = cityKey(id, city.id);
    requireThat(
      (await ownCity.get(city.id, key)) || grants.get(key) > Date.now(),
      403,
      'Confirm your visit to ' + city.name + ' before rating it.',
    );
    return { key, city: city.id, score: entry.score };
  }
  async function catalog(id) {
    const totals = await query(
      'SELECT country,role,CAST(SUM(score) AS INTEGER) AS points,CAST(COUNT(*) AS INTEGER) AS n FROM ratings GROUP BY country,role',
    ).all();
    const mine = id ? await myRatings.all(...countries.map((c) => editKey(id, c.code))) : [];
    const cityCounts = new Map();
    if (id) {
      const rows = await query('SELECT DISTINCT country,city FROM city_ratings').all();
      const own = await personalCities(id, rows);
      for (const { city, country } of rows) {
        if (own.has(city)) cityCounts.set(country, (cityCounts.get(country) || 0) + 1);
      }
    }
    return {
      demo,
      countries: countries.map((c) => {
        const [avg, count] = (demo && examples[c.code]) || [0, 0];
        const groups = ['visitor', 'resident'].map((role, i) => {
          const value = totals.find((t) => t.country === c.code && t.role === role);
          const sample = i ? Math.floor(count * 0.24) : Math.ceil(count * 0.76);
          const n = sample + (value?.n || 0);
          const points = Math.round(sample * (avg + (i ? -0.06 : 0.019))) + (value?.points || 0);
          return { count: n, points, average: n ? points / n : 0 };
        });
        const n = groups[0].count + groups[1].count;
        const rank = Object.keys(examples).indexOf(c.code);
        return {
          ...c,
          featured: rank === -1 ? countries.length : rank,
          count: n,
          average: n ? (groups[0].points + groups[1].points) / n : 0,
          groups,
          mine: mine.find((m) => m.country === c.code),
          myCityCount: cityCounts.get(c.code) || 0,
          eligible: !!id && grants.get(editKey(id, c.code)) > Date.now(),
          sample: !!count,
        };
      }),
    };
  }
  const server = createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      );
      const path = req.url.split('?')[0];
      if (path === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
        // Render probes must not prevent Neon from suspending idle compute.
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && (assets.has(path) || path === '/icons.svg')) {
        const file = assets.get(path);
        const data = file ? readFileSync(new URL(file, import.meta.url)) : sprite;
        const type = file ? file.split('.').pop() : 'svg';
        res.writeHead(200, {
          'Content-Type': mime[type],
          'Cache-Control': ['html', 'js', 'css'].includes(type) ? 'no-cache' : 'public, max-age=86400',
        });
        return res.end(data);
      }
      const token = req.headers.cookie?.match(cookiePattern)?.[1];
      let id = token && hash(token);
      if (path === '/api/countries' && req.method === 'GET') {
        return send(200, await catalog(id));
      }
      const match = path.match(/^\/api\/(verify|ratings|comments|cities)\/([A-Z]{2})(?:\/(\d+))?$/);
      requireThat(match && byCode.has(match[2]), 404, 'Country or page not found.');
      const [, action, code, target] = match;
      const city = target && lookupCity(code, Number(target));
      requireThat(
        !target || (city && ['cities', 'verify'].includes(action)),
        404,
        'City not found in this country.',
      );
      if (action === 'cities' && !target && req.method === 'GET') {
        return send(200, await cityResults(code, new URLSearchParams(req.url.split('?')[1]), id));
      }
      if (action === 'comments' && req.method === 'GET') {
        const offset = Number(new URLSearchParams(req.url.split('?')[1]).get('offset'));
        requireThat(Number.isSafeInteger(offset) && offset >= 0, 400, 'Invalid page.');
        const rows = await query(`SELECT role,score,comment FROM ratings
          WHERE country=? AND comment<>'' ORDER BY rowid DESC LIMIT 6 OFFSET ?`).all(code, offset);
        return send(200, { items: rows.slice(0, 5), more: rows.length > 5 });
      }
      requireThat(
        req.headers['x-ratec'] === '1' &&
          (!req.headers.origin ||
            ['https://', 'http://'].some((s) => req.headers.origin === s + req.headers.host)),
        403,
        'Unexpected request origin.',
      );
      if (action === 'verify' && req.method === 'POST') {
        const matched = await verify(req, byCode.get(code));
        if (city)
          requireThat(
            city.id === matched?.id,
            403,
            'We couldn’t match this location to ' +
              city.name +
              '. Try a more precise location or a different photo from the city.',
          );
        if (!id) {
          const key = randomBytes(32).toString('hex');
          id = hash(key);
          res.setHeader(
            'Set-Cookie',
            cookieName +
              '=' +
              key +
              '; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000' +
              (process.env.NODE_ENV === 'production' ? '; Secure' : ''),
          );
        }
        grants.set(editKey(id, code), Date.now() + 600000);
        if (matched) grants.set(cityKey(id, matched.id), Date.now() + 600000);
        return send(200, {
          verified: true,
          city: matched
            ? { ...cityInfo(matched), mine: (await ownCity.get(matched.id, cityKey(id, matched.id)))?.score }
            : null,
        });
      }
      requireThat(
        id,
        403,
        'Verify your visit before rating this country. Allow cookies to manage your ratings.',
      );
      const key = editKey(id, code);
      if (action === 'cities' && city) {
        const cityId = cityKey(id, city.id);
        if (req.method === 'DELETE') {
          await query('DELETE FROM city_ratings WHERE city=? AND id=?').run(city.id, cityId);
        } else {
          requireThat(req.method === 'PUT', 405, 'Method not allowed.');
          const value = await json(req);
          requireThat(
            Object.keys(value).length === 1,
            400,
            'Only a star score can be submitted for a city.',
          );
          const entry = await validateCity(id, code, { ...value, id: city.id });
          await store.save(null, [[city.id, code, entry.key, entry.score]]);
        }
        grants.delete(cityId);
        return send(200, await catalog(id));
      }
      if (action === 'ratings' && req.method === 'DELETE') {
        await query('DELETE FROM ratings WHERE id=? AND country=?').run(key, code);
        grants.delete(key);
        return send(200, await catalog(id));
      }
      requireThat(action === 'ratings' && req.method === 'PUT', 405, 'Method not allowed.');
      const { role, score, comment = '', cities = [] } = await json(req);
      requireThat(
        typeof comment === 'string' && comment.length <= 400 && !comment.includes('\0'),
        400,
        'Use up to 400 characters for your comment.',
      );
      requireThat(
        ['visitor', 'resident'].includes(role) && Number.isInteger(score) && score >= 1 && score <= 5,
        400,
        'Select visitor or resident and a rating from 1 to 5.',
      );
      const prior = await query('SELECT 1 FROM ratings WHERE id=? AND country=?').get(key, code);
      requireThat(
        prior || grants.get(key) > Date.now(),
        403,
        'Verify your visit before rating this country.',
      );
      requireThat(
        Array.isArray(cities) && new Set(cities.map((item) => item?.id)).size === cities.length,
        400,
        'Give each city one score.',
      );
      const cityScores = [];
      for (const item of cities) cityScores.push(await validateCity(id, code, item));
      await store.save(
        [key, code, role, score, comment.trim()],
        cityScores.map((entry) => [entry.city, code, entry.key, entry.score]),
      );
      for (const entry of cityScores) grants.delete(entry.key);
      grants.delete(key);
      send(200, await catalog(id));
    } catch (error) {
      if (!error.status) console.error(error.name);
      send(error.status || 500, {
        error: error.status ? error.message : 'Unable to complete your request. Please try again.',
      });
    }
  });
  server.on('close', () => {
    clearInterval(sweep);
    grants.clear();
    store.close();
  });
  return server;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const demo = process.argv.includes('--demo');
  const url = !demo && process.env.DATABASE_URL;
  let pool, database;
  if (url) {
    try {
      pool = await connectPostgres(url);
    } catch {
      console.error('PostgreSQL initialization failed. Check DATABASE_URL and database availability.');
      process.exit(1);
    }
  } else {
    if (process.env.RENDER || process.env.NODE_ENV === 'production') {
      console.error('DATABASE_URL is required. Refusing to store production ratings locally.');
      process.exit(1);
    }
    mkdirSync(new URL('data/', import.meta.url), { recursive: true });
    database = fileURLToPath(new URL(demo ? 'data/demo.sqlite' : 'data/ratings.sqlite', import.meta.url));
  }
  const port = Number(process.env.PORT || (demo ? 3000 : 3001));
  const host = process.env.HOST || '127.0.0.1';
  createApp({ demo, database, pool }).listen(port, host, () =>
    console.log('RateC ' + (demo ? 'demo ' : '') + 'listening on ' + host + ':' + port),
  );
}

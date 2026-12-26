import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { countries } from './countries.js';

// Local, read-only GeoNames city centers, separate from submitted ratings.
const source = JSON.parse(gunzipSync(readFileSync(new URL('./assets/cities.json.gz', import.meta.url))));
const byId = new Map();
const lists = new Map();
const normalize = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
for (const { code } of countries) {
  const list = source[code].map(([id, name, region, lat, lon, pop, aliases]) => {
    const city = {
      id,
      code,
      name,
      region,
      lat,
      lon,
      pop,
      search: normalize([name, ...aliases].join('|')),
    };
    byId.set(id, city);
    return city;
  });
  lists.set(code, list);
}
export function lookupCity(code, id) {
  const city = byId.get(id);
  return city?.code === code ? city : undefined;
}
export function cityInfo({ id, name, region }) {
  return { id, name, region };
}
const radians = Math.PI / 180;
function distanceKm(lat, lon, city) {
  const h =
    Math.sin(((city.lat - lat) * radians) / 2) ** 2 +
    Math.cos(lat * radians) *
      Math.cos(city.lat * radians) *
      Math.sin(((city.lon - lon) * radians) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Approximate proximity, not a municipal boundary. Rank by distance relative to
// a bounded city radius. Withhold a city if the uncertainty could change the winner.
export function matchCity(code, { latitude, longitude, source, accuracy }) {
  const uncertainty = (source === 'device' ? accuracy / 1000 : 0) + 0.08;
  if (uncertainty > 1) return null;
  let best = null,
    upper = Infinity,
    runnerUp = Infinity;
  for (const city of lists.get(code)) {
    if (Math.abs(latitude - city.lat) > 0.2) continue;
    const radius = Math.min(18, 1.8 + Math.sqrt(city.pop) / 110);
    const distance = distanceKm(latitude, longitude, city);
    if (distance - uncertainty > radius) continue;
    const low = Math.max(0, distance - uncertainty) / radius;
    const high = (distance + uncertainty) / radius;
    if (high < upper) {
      if (best) runnerUp = Math.min(runnerUp, best.low);
      upper = high;
      best = { city, low };
    } else runnerUp = Math.min(runnerUp, low);
  }
  return best && upper <= 1 && upper < runnerUp ? best.city : null;
}

// Sample data is confined to the same demo mode as the country scores.
const samples = new Map([
  [1850147, [4.8, 923]],
  [1857910, [4.9, 718]],
  [1853909, [4.7, 469]],
  [2988507, [4.6, 1123]],
  [2995469, [4.4, 416]],
  [2990440, [4.8, 578]],
  [2657896, [4.7, 540]],
  [2661552, [4.8, 310]],
  [3169070, [4.8, 1120]],
  [2643743, [4.7, 904]],
  [5128581, [4.6, 1250]],
]);
export function cityPage(code, params, totals, mine, demo) {
  const q = normalize((params.get('q') || '').slice(0, 100));
  const offset = Math.max(0, parseInt(params.get('offset')) || 0);
  const limit = params.get('preview') === '1' ? 3 : 30;
  const stats = new Map(totals.map((row) => [row.city, row]));
  const matches = [];
  for (const city of lists.get(code)) {
    const { id, pop, search } = city;
    if (q && !search.includes(q)) continue;
    const [avg, n] = (demo && samples.get(id)) || [0, 0];
    const row = stats.get(id);
    const count = n + (row?.n || 0);
    const average = count ? (Math.round(avg * n) + (row?.points || 0)) / count : 0;
    const rank = q ? (search.split('|').includes(q) ? 2 : search.startsWith(q) ? 1 : 0) : 0;
    matches.push({ ...cityInfo(city), count, average, mine: mine.get(id), sample: !!n, rank, pop });
  }
  matches.sort(
    (a, b) =>
      b.rank - a.rank ||
      Number(!!b.mine) - Number(!!a.mine) ||
      b.count - a.count ||
      b.pop - a.pop ||
      a.id - b.id,
  );
  return {
    items: matches.slice(offset, offset + limit).map(({ rank, pop, ...item }) => item),
    total: matches.length,
  };
}

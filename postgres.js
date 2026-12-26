import pg from 'pg';

export const schema = `
  CREATE TABLE IF NOT EXISTS ratings (
    rowid BIGSERIAL UNIQUE,
    id TEXT NOT NULL, country TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('visitor','resident')),
    score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(id,country)
  );
  CREATE INDEX IF NOT EXISTS comments_by_country ON ratings(country,rowid DESC) WHERE comment <> '';
  CREATE TABLE IF NOT EXISTS city_ratings (
    city INTEGER NOT NULL, country TEXT NOT NULL, id TEXT NOT NULL,
    score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
    PRIMARY KEY(city,id)
  );
  CREATE INDEX IF NOT EXISTS city_by_country ON city_ratings(country,city);
`;

export async function connectPostgres(url, initialize = true) {
  const connection = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) throw new Error('Invalid database URL');
  // Keep the Neon hostname and credentials, enforce verified TLS independently of URL options.
  connection.search = '';
  const pool = new pg.Pool({
    connectionString: connection.href, ssl: { rejectUnauthorized: true },
    enableChannelBinding: true, max: 4, connectionTimeoutMillis: 12000, idleTimeoutMillis: 15000,
  });
  pool.on('error', () => console.error('Idle PostgreSQL connection lost'));
  try {
    if (initialize) await pool.query(schema);
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

export function postgresStore(pool) {
  function query(sql) {
    let index = 0;
    const text = sql.replaceAll('?', () => '$' + ++index);
    const all = async (...values) => (await pool.query(text, values)).rows;
    return { all, get: async (...values) => (await all(...values))[0], run: all };
  }
  async function save(country, cities) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (country) await client.query(`
        INSERT INTO ratings(id,country,role,score,comment) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(id,country) DO UPDATE SET role=excluded.role,score=excluded.score,
          comment=excluded.comment,rowid=excluded.rowid`, country);
      for (const city of cities) await client.query(`
        INSERT INTO city_ratings(city,country,id,score) VALUES($1,$2,$3,$4)
        ON CONFLICT(city,id) DO UPDATE SET score=excluded.score`, city);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return { query, save, close: () => pool.end() };
}

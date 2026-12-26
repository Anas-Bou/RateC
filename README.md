# RateC

RateC lets people browse 195 countries, save bookmarks and rate places they have visited or live in. Each country shows an overall average and separate scores for visitors and residents. Its city scores are independent.

## Run locally

Use Node.js 22.13 or newer. Install dependencies with `npm ci`. On Windows PowerShell, `npm.cmd` works if script execution is disabled.

| Command | Address | Data |
| --- | --- | --- |
| `npm start` | [Local site](http://127.0.0.1:3001) | Real submissions only in `data/ratings.sqlite` |
| `npm run dev` | [Demo](http://127.0.0.1:3000) | Example scores plus test submissions in `data/demo.sqlite` |

Both servers listen on the loopback interface by default. Override with `HOST` and `PORT`. The two modes have separate cookies and bookmark keys. Browser identifiers are host-specific, so use the same address each time.

## Who can rate

1. Choose a country and declare visitor or resident status.
2. Share a current browser location or choose an original geotagged JPEG up to 15 MB. The browser reads photo GPS locally. Both methods round coordinates to three decimal places before sending them for a server-side country check. Live locations also include a timestamp and accuracy, which must be within two minutes and 5 km.
3. A successful check opens a ten-minute window for that browser and country. Choose 1 to 5 stars. Optionally add a public comment of up to 400 characters. All ratings carry equal weight.
4. If the check also matches a city, score it or leave its stars blank. Use **Add another city** for additional visits. The country and selected cities save together. Clearing a city from the form skips it without deleting a previous score.
5. Use **My ratings** to edit or delete your rating. Clearing the comment removes it from the public country view. Deleting the country rating removes the comment and leaves city scores in place. A new rating for a deleted place requires a fresh location check.

## City ratings

Open a country to see three cities, prioritizing your own scores, then rating count and population. **Find a city** searches the country’s local list by name and alternate spellings. Select a row to rate the city on its own, edit your stars or delete your city score. Cities have no comments or visitor and resident split. Each city average and count is visible from its first rating.

One location check can qualify the country and at most one city for ten minutes. Another city requires another matching check. City matching estimates proximity to a center using a radius that increases with population from 1.8 to 18 km. The match must stay within the radius and win against nearby candidates after allowing for reported accuracy and rounding. An imprecise or ambiguous match can still qualify the country. No city boundaries or external geocoding service are involved. A suburb may appear under its own name, and small places may be missing.

The bundled `assets/cities.json.gz` contains public reference data for 63,749 places across the 195 supported countries. To refresh it, run `python scripts/cities.py` with Python 3. The script reuses downloads in `previews/` if present. Review changed or removed GeoNames IDs before replacing the list on an active installation.

## Privacy

The browser never uploads a photo. The server checks rounded coordinates in memory and discards them. It keeps a short-lived permission in memory until submission or expiry. Restarting the process clears outstanding permissions. Browsing creates no database record. The first successful match sets a random HTTP-only browser cookie.

RateC stores only submitted ratings in PostgreSQL on Render or SQLite locally. Each country rating holds the country, role, score, optional public comment and a hashed edit key. A city rating holds the city ID, country, score and a separate city-specific hashed edit key. Public city results show aggregates without linking to a country comment. Bookmarks stay in local storage. Clearing cookies loses access to past submissions.

Location evidence is a basic check. Client-reported coordinates can be fabricated, JPEG metadata can be changed and photos can be borrowed. Role is self-declared. One rating per browser identity allows repeat voting across browsers. Border and coastal matches may be imprecise.

## Deployment considerations

### Render Free and Neon Free

Use a dedicated empty Neon Free database. The app creates its two tables and indexes on startup. It keeps ratings and country comments in PostgreSQL across Render restarts. Pending location checks expire on restart. SQLite remains available for local development without DATABASE_URL. Demo mode never writes to PostgreSQL. There is no automatic upload of local ratings.

1. Check [Neon pricing](https://neon.com/pricing) and [Render billing](https://dashboard.render.com/billing). Use only Neon Free and a Render Hobby workspace with no card, available quotas and the Free web compute plan. Stop at any payment prompt. Avoid keep-alive services.
2. Push this source to a private Git repository accessible to Render. Keep data, backups and secrets outside Git. Validate with `render blueprints validate render.yaml` if an authenticated CLI is available.
3. Choose New → Blueprint on Render. Provide the pooled Neon PostgreSQL URL as the secret `DATABASE_URL` during creation. Never paste the URL into source, logs or chat. For an existing service set it directly in Environment before deploying. Review the preview for one Free web service, no disk, no Render database and zero charges. Automatic service deploys are disabled.
4. Production requires PostgreSQL with verified TLS. If initialization fails the process exits. The service uses Render's PORT. Check the HTTPS site, `/healthz` for process health and `/api/countries` for database access. Health probes leave idle Neon compute alone. Verify a test vote after restarting and then delete it from the same browser.

### Manual backups

On a trusted local machine set DATABASE_URL securely to the direct connection for the source database. Use `node scripts/backup.js backup data/ratings-YYYY-MM-DD.json` with a fresh filename. Keep copies encrypted outside Render and Git. The command refuses to overwrite a file. Schedule regular copies separately. No scheduled jobs are provisioned.

To recover, initialize a separate empty database with RateC, stop the app and point DATABASE_URL at that destination. Run `node scripts/backup.js restore data/ratings-YYYY-MM-DD.json` with the chosen trusted backup. Restore requires empty tables and uses a transaction. Verify country and city results before switching traffic. Keep the same public hostname so existing edit cookies still work.

## Tests

- `npm test` exercises the server with temporary databases and synthetic GPS evidence.
- `npx playwright install chromium` installs the browser if needed.
- `npm run test:ui` checks the desktop and phone flows using a simulated location.

## Visual assets

The landmark illustration is original generated artwork. See [photo credits](PHOTOS.md) for country photography and [notices](NOTICES.md) for maps, icons and fonts. The map renderer in `scripts/maps.js` creates assets for countries without photos. Run `node scripts/maps.js` to recreate missing maps.

import { chromium } from 'playwright';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
import sharp from 'sharp';
const server = createApp({ demo: true }).listen(0, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch();
const errors = [];
try {
  const context = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { latitude: 35.67, longitude: 139.7, accuracy: 15 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const nav = (name) => page.getByRole('link', { name, exact: true }).click();
  const wait = (text) => page.getByText(text, { exact: true }).first().waitFor();
  await page.goto('http://127.0.0.1:' + server.address().port);
  await wait('Japan');
  await click('Europe');
  assert.equal(await page.locator('article').first().locator('strong').innerText(), 'Switzerland');
  await click('All countries');
  await click('Save Japan');
  await nav('Saved');
  await page.reload();
  await wait('Japan');
  assert.equal(await page.locator('article').count(), 1);
  await click('Unsave Japan');
  await wait('No saved countries');
  await nav('Explore');
  await page.locator('#search').fill('Japan');
  await page.locator('.card').click();
  await click('Rate Japan');
  assert(await page.getByText('Use current location').isDisabled());
  await click('I’ve visited');
  await click('Use current location');
  await page.getByRole('group', { name: 'Your rating', exact: true }).waitFor();
  assert(await page.locator('#comment').isHidden());
  await click('5 stars');
  assert(await page.locator('#comment').isVisible());
  await click('Submit rating');
  await wait('Rating saved for Japan');
  await nav('My ratings');
  await page.reload();
  await wait('Japan');
  await page.locator('.card').click();
  await click('Edit my rating');
  await click('I live here');
  await click('4 stars');
  const comment = 'The mountain trails were my favorite. <b>Bring water!</b>';
  await page.locator('#comment').fill(comment);
  await click('Update rating');
  await wait('4.0');
  await page.locator('.card').click();
  await wait(comment);
  assert.equal(await page.locator('.entry b').count(), 0);
  await click('Edit my rating');
  assert.equal(await page.locator('#comment').inputValue(), comment);
  await page.locator('#comment').fill('');
  await click('Update rating');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await page.locator('.card').click();
  await click('Delete my rating');
  await click('Delete rating');
  await wait('No ratings yet');
  await nav('Explore');
  await page.setViewportSize({ width: 390, height: 844 });
  await wait('Japan');
  await click('Rate a country');
  await page.locator('#find').fill('Switzerland');
  await page.locator('.choices button').click();
  await click('I live here');
  await click('Use current location');
  await page.getByText(/does not match Switzerland/).waitFor();
  await click('Close');
  const requests = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/verify/'))
      requests.push({ type: req.headers()['content-type'], body: req.postData() });
  });
  await click('Rate a country');
  await page.locator('#find').fill('Japan');
  await page.locator('.choices button').click();
  await click('I’ve visited');
  const picture = sharp({ create: { width: 20, height: 20, channels: 3, background: 'white' } });
  const file = {
    name: 'private-name.jpg',
    mimeType: 'image/jpeg',
    buffer: await picture.clone().jpeg().toBuffer(),
  };
  await page.locator('#file').setInputFiles(file);
  await page.getByText(/No GPS information found/).waitFor();
  assert.equal(requests.length, 0);
  file.buffer = await picture
    .withExif({
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '35/1 40/1 0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '139/1 42/1 0/1',
      },
    })
    .jpeg()
    .toBuffer();
  await page.locator('#file').setInputFiles(file);
  await click('5 stars');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].type, 'application/json');
  assert.deepEqual(JSON.parse(requests[0].body), {
    source: 'photo',
    latitude: 35.667,
    longitude: 139.7,
  });
  await page.locator('#comment').fill('I loved the train ride through the mountains.');
  await click('Submit rating');
  await wait('Rating saved for Japan');
  await page.locator('.card[data-code=JP]').click();
  await wait('I loved the train ride through the mountains.');
  await click('Close');
  await page.selectOption('#sort', 'name');
  await wait('Afghanistan');
  await page.locator('#search').fill('nonsense');
  await wait('No matches');
  await click('Reset filters');
  await click('Show more countries');
  assert.equal(await page.locator('article').count(), 24);
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  // A city-only vote is visible in My ratings and can be edited independently.
  const second = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { latitude: 35.012, longitude: 135.768, accuracy: 25 },
    viewport: { width: 390, height: 844 },
  });
  const cityTab = await second.newPage();
  cityTab.setDefaultTimeout(5000);
  cityTab.on('pageerror', (e) => errors.push(e.message));
  const hit = (name) => cityTab.getByRole('button', { name, exact: true }).click();
  const openJapan = () => cityTab.locator('.card[data-code=JP]').click();
  const snap = async (label) => {
    if (process.env.PREVIEW) await cityTab.screenshot({ path: 'previews/' + label + '.png' });
  };
  const cityRow = (name) => cityTab.locator('.city-row').filter({ hasText: name }).first();
  await cityTab.goto('http://127.0.0.1:' + server.address().port);
  await openJapan();
  await cityRow('Kyoto').waitFor();
  await snap('city-detail');
  await hit('Find a city');
  await cityTab.locator('#find').fill('Kyoto');
  await cityRow('Kyoto').waitFor();
  await snap('city-search');
  await cityRow('Kyoto').click();
  await hit('Use current location');
  await hit('Kyoto 5 stars');
  await snap('city-stars');
  await hit('Submit city rating');
  await cityTab.getByText('Kyoto rating saved').waitFor();
  await hit('Close');
  await cityTab.getByRole('link', { name: 'My ratings' }).click();
  await cityTab.reload();
  await cityTab
    .getByText(/1 city/)
    .first()
    .waitFor();
  await openJapan();
  await cityRow('Kyoto').click();
  await hit('Kyoto 4 stars');
  await hit('Update city rating');
  await cityTab.getByText('Kyoto rating saved').waitFor();
  await cityRow('Kyoto').click();
  await hit('Delete city rating');
  await hit('Delete rating');
  await cityTab.getByText('Kyoto rating deleted').waitFor();
  await hit('Close');
  await cityTab.getByRole('link', { name: 'Explore' }).click();
  await openJapan();
  await hit('Rate Japan');
  await hit('I’ve visited');
  await hit('4 stars');
  await cityTab.locator('#comment').fill('Japan overall');
  await hit('Add a city (optional)');
  await cityTab.locator('#find').fill('Kyoto');
  await cityRow('Kyoto').click();
  await hit('Use current location');
  await hit('Kyoto 5 stars');
  await hit('Add to rating');
  await hit('Add another city');
  await cityTab.locator('#find').fill('Osaka');
  await cityRow('Osaka').click();
  await hit('Use current location');
  await cityTab.getByText(/couldn’t match this location to Osaka/).waitFor();
  await second.setGeolocation({ latitude: 34.694, longitude: 135.502, accuracy: 20 });
  await hit('Use current location');
  await hit('Osaka 3 stars');
  await hit('Add to rating');
  assert.equal(await cityTab.locator('#comment').inputValue(), 'Japan overall');
  await snap('city-multi');
  await cityTab.setViewportSize({ width: 1280, height: 940 });
  await snap('city-multi-desktop');
  await hit('Submit rating');
  await cityTab.getByText('Rating saved for Japan').waitFor();
  await openJapan();
  await cityTab.getByText('Japan overall').waitFor();
  await cityTab.getByText('You gave 4 out of 5 as a visitor.').waitFor();
  assert.match(await cityRow('Kyoto').innerText(), /You gave 5/);
  assert.match(await cityRow('Osaka').innerText(), /You gave 3/);
  await snap('city-saved');
  assert.deepEqual(errors, []);
  console.log('Desktop and mobile flows passed.');
} finally {
  await browser.close();
  server.close();
}

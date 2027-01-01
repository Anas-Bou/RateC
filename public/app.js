const $ = (selector) => document.querySelector(selector);
const icon = (name, cls = '') =>
  `<svg aria-hidden="true" class="icon ${cls}"><use href="/icons.svg#${name}"/></svg>`;
const flag = (c) => `<img class="flag" alt="" src="/flags/${c.code}.svg">`;
const photo = (c) => `<img class="photo" alt="" src="/photos/${c.code}.webp">`;
const format = (count) => count.toLocaleString('en-US') + (count === 1 ? ' rating' : ' ratings');
const rating = (c) =>
  c.count ? `<span class="score">${icon('Star')}${c.average.toFixed(1)}</span>` : '';
const regions = [
  'All countries',
  'Europe',
  'Asia',
  'Africa',
  'North America',
  'South America',
  'Oceania',
];
const search = $('#search'),
  modal = $('dialog');
let countries = [],
  page,
  region = regions[0],
  limit = 12,
  active,
  role,
  score,
  draft = '',
  checked,
  demo;
const saved = new Set();
const pendingCities = new Map();
const escapeText = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const bookmarkKey = () => (demo ? 'demoBookmarks' : 'bookmarks');
let timer;
function toast(message) {
  clearTimeout(timer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  timer = setTimeout(() => ($('#toast').hidden = true), 2600);
}

async function api(url, method = 'GET', value) {
  const response = await fetch('/api/' + url, {
    method,
    headers: { 'X-RateC': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
const normalize = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
const aliases = {
  US: 'usa united states of america',
  GB: 'uk britain england',
  TR: 'turkey',
  AE: 'uae',
  KR: 'republic of korea',
  CZ: 'czech republic',
  CI: 'ivory coast',
};
function matches(c, query) {
  const q = normalize(query);
  return normalize(c.name).includes(q) || c.code.toLowerCase() === q || !!aliases[c.code]?.includes(q);
}
function bookmark(c) {
  const marked = saved.has(c.code);
  return `<button class="round save" data-action="save" data-code="${c.code}" aria-pressed="${marked}"
      aria-label="${marked ? 'Unsave' : 'Save'} ${c.name}">${icon('Bookmark')}</button>`;
}
function card(c) {
  const myScores = [
    c.mine && 'You rated as a ' + c.mine.role,
    c.myCityCount && c.myCityCount + ' ' + (c.myCityCount === 1 ? 'city' : 'cities'),
  ]
    .filter(Boolean)
    .join(' · ');
  return `<article>
    <button class="card" data-action="detail" data-code="${c.code}">
      ${photo(c)}
      <span class="info">
        <span class="row"><strong>${flag(c)}${c.name}</strong>${page === 'ratings' ? rating({ count: !!c.mine, average: c.mine?.score }) : rating(c)}</span>
        <span class="meta">${c.region}<span class="dot">·</span>${page === 'ratings' ? myScores : c.count ? format(c.count) : 'No ratings yet'}</span>
      </span>
    </button>${bookmark(c)}
  </article>`;
}
function filters() {
  $('#regions').innerHTML = regions
    .map(
      (r) =>
        `<button data-action="filter" aria-pressed="${region === r}">${r === regions[0] ? icon('Globe') : ''}${r}</button>`,
    )
    .join('');
}
function render() {
  const list = countries.filter((c) =>
    page === 'saved' ? saved.has(c.code) : page === 'ratings' ? c.mine || c.myCityCount : true,
  );
  const items = list.filter(
    (c) => matches(c, search.value) && (region === regions[0] || c.region === region),
  );
  const order = $('#sort').value;
  const byName = (a, b) => a.name.localeCompare(b.name);
  const value = (c) => (page === 'ratings' ? c.mine?.score || 0 : c.average);
  items.sort((a, b) => {
    if (order === 'name') return byName(a, b);
    if (order === 'most') return b.count - a.count || byName(a, b);
    return (
      Number(!value(a)) - Number(!value(b)) ||
      (value(b) - value(a)) * (order === 'low' ? -1 : 1) ||
      a.featured - b.featured ||
      byName(a, b)
    );
  });
  $('#status').textContent = items.length + ' countries found';
  $('.toolbar').hidden = !list.length;
  $('.search').hidden = !list.length;
  let content = items.slice(0, limit).map(card).join('');
  if (!items.length) {
    const [title, detail, action, label] = list.length
      ? ['No matches', 'Try another country or reset your filters.', 'clear', 'Reset filters']
      : page === 'ratings'
        ? [
            'No ratings yet',
            'Share your experience of a country you’ve visited or lived in.',
            'pick',
            'Rate a country',
          ]
        : [
            'No saved countries',
            'Tap the bookmark on a country to keep it here.',
            'home',
            'Explore countries',
          ];
    content = `<div class="empty">${icon(list.length ? 'Search' : page === 'ratings' ? 'Star' : 'Bookmark')}<h2>${title}</h2><p>${detail}</p><button class="primary" data-action="${action}">${label}</button></div>`;
  }
  $('#grid').innerHTML = content;
  $('.more').innerHTML =
    items.length > limit
      ? `<button class="outline" data-action="more">Show more countries ${icon('ChevronDown')}</button>`
      : '';
}
function reset() {
  search.value = '';
  region = regions[0];
  limit = 12;
  filters();
  render();
  $('#regions').scrollLeft = 0;
}
function navigate() {
  page = ['saved', 'ratings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'explore';
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('h1').innerHTML =
    page === 'explore'
      ? 'Rate the <em>world.</em>'
      : page === 'saved'
        ? 'Saved <em>countries.</em>'
        : 'My <em>ratings.</em>';
  $('#subtitle').textContent =
    page === 'explore'
      ? 'Country ratings from visitors and residents.'
      : page === 'saved'
        ? 'Your bookmarks on this device.'
        : 'Ratings submitted from this browser.';
  $('.hero').classList.toggle('compact', page !== 'explore');
  $('#sort').value = page === 'ratings' ? 'name' : 'top';
  $('#sortName').textContent = $('#sort').selectedOptions[0].textContent;
  modal.close();
  reset();
  window.scrollTo(0, 0);
}

const closeBtn = `<button class="round close" aria-label="Close" data-action="close">${icon('X')}</button>`;
function show(content) {
  modal.innerHTML = closeBtn + content;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  const focus = modal.querySelector('input[type=search],h2');
  focus?.setAttribute('tabindex', focus.tagName === 'INPUT' ? '0' : '-1');
  focus?.focus({ preventScroll: true });
}
function picker() {
  show(`<div class="body">
    <h2 id="modalTitle">Rate a country</h2>
    <p>Choose a country you’ve visited or live in.</p>
    <label class="search">${icon('Search')}<input id="find" type="search" aria-label="Find a country" placeholder="Search countries..." autocomplete="off"></label>
    <div class="choices"></div>
  </div>`);
  function options() {
    const choices = countries
      .filter((c) => matches(c, $('#find').value))
      .sort((a, b) => a.name.localeCompare(b.name));
    $('.choices').innerHTML =
      choices
        .map(
          (c) =>
            `<button data-code="${c.code}" data-action="rate">${flag(c)}${c.name}${c.mine ? icon('Check') : icon('ChevronRight')}</button>`,
        )
        .join('') || '<p>No matching countries</p>';
    $('.choices').scrollTop = 0;
  }
  $('#find').oninput = options;
  $('#find').onkeydown = (e) => {
    if (e.key === 'Enter') $('.choices button')?.click();
  };
  options();
}
function cityList(list, staging, preview = false) {
  const country = active;
  let version = 0;
  async function load(query = '', offset = 0) {
    const sequence = ++version;
    if (!offset) list.replaceChildren();
    const status = document.createElement('button');
    status.className = 'text';
    status.textContent = 'Loading cities…';
    status.disabled = true;
    list.append(status);
    try {
      const params = new URLSearchParams({ q: query, offset, preview: preview ? '1' : '0' });
      const { items, total } = await api('cities/' + country.code + '?' + params);
      if (sequence !== version || !list.isConnected) return;
      status.remove();
      for (const city of items) {
        const row = document.createElement('button');
        const staged = staging && pendingCities.get(city.id)?.score;
        const own = staged || city.mine;
        row.className = 'city-row';
        const region = city.region && city.region !== city.name ? city.region : '';
        const subtitle = [
          !preview && region,
          own ? (staged ? 'Selected ' : 'You gave ') + own + '/5' : '',
          city.count ? format(city.count) : '',
        ]
          .filter(Boolean)
          .join(' · ');
        row.innerHTML = `${icon('MapPin')}<span class="place"><strong>${escapeText(city.name)}</strong>
          ${subtitle ? '<small>' + escapeText(subtitle) + '</small>' : ''}</span>
          ${rating(city) || '<span class="rate-hint">Rate</span>'}${icon('ChevronRight')}`;
        row.onclick = () => cityForm(city, staging, !!(city.mine || city.eligible || staged), preview);
        list.append(row);
      }
      if (!total) {
        list.innerHTML =
          '<p class="fine">No matching cities. Try a different spelling or rate the country on its own.</p>';
      } else if (!preview && offset + items.length < total) {
        status.textContent = 'Show more cities';
        status.disabled = false;
        status.onclick = () => {
          status.remove();
          load(query, offset + items.length);
        };
        list.append(status);
      }
    } catch {
      status.disabled = false;
      status.textContent = 'Retry loading cities';
      status.onclick = () => {
        status.remove();
        load(query, offset);
      };
    }
  }
  return load;
}
function browseCities(staging) {
  show(`<div class="body">
    <button class="city-link back">${icon('ArrowLeft')}${staging ? 'Back to rating' : active.name}</button>
    <h2 id="modalTitle">Cities in ${active.name}</h2>
    <label class="search">${icon('Search')}<input type="search" id="find" aria-label="Search cities" placeholder="Search cities..." autocomplete="off"></label>
    <div class="city-list city-results" aria-live="polite"></div>
  </div>`);
  $('.back').onclick = () => (staging ? form() : detail(active));
  const load = cityList($('.city-results'), staging);
  $('#find').oninput = (e) => load(e.target.value);
  $('#find').onkeydown = (e) => {
    if (e.key === 'Enter') $('.city-row')?.click();
  };
  load();
}
function starControl(city, initial, onChange) {
  const stars = document.createElement('div');
  stars.className = 'stars city-stars';
  stars.setAttribute('role', 'group');
  stars.setAttribute('aria-label', 'Rate ' + city.name);
  function paint(value) {
    for (const button of stars.children) {
      button.classList.toggle('lit', Number(button.value) <= value);
      button.setAttribute('aria-pressed', String(Number(button.value) === value));
    }
  }
  for (let n = 1; n <= 5; n++) {
    const button = document.createElement('button');
    button.value = n;
    button.setAttribute('aria-label', city.name + ' ' + n + (n === 1 ? ' star' : ' stars'));
    button.innerHTML = icon('Star');
    button.onclick = () => {
      paint(n);
      onChange(n);
    };
    stars.append(button);
  }
  paint(initial);
  return stars;
}
function paintDrafts() {
  const target = $('#cityDrafts');
  target.replaceChildren();
  for (const city of pendingCities.values()) {
    const row = document.createElement('div');
    row.className = 'draft-city';
    row.innerHTML = `<span>${icon('MapPin')}<span>${escapeText(city.name)}<small>Optional city score</small></span></span>
      <button class="discard" aria-label="Remove ${escapeText(city.name)} from form">${icon('X')}</button>`;
    row.querySelector('button').onclick = () => {
      pendingCities.delete(city.id);
      paintDrafts();
      $('.feedback').textContent = '';
    };
    row.insertBefore(
      starControl(city, city.score, (value) => (city.score = value)),
      row.lastElementChild,
    );
    target.append(row);
  }
  $('#addCity span').textContent = pendingCities.size ? 'Add another city' : 'Add a city (optional)';
}
function cityForm(city, staging, verified, preview) {
  let value = (staging && pendingCities.get(city.id)?.score) || city.mine || 0;
  const back = () => (preview ? detail(active) : browseCities(staging));
  show(`<div class="body city-form">
    <button class="city-link back">${icon('ArrowLeft')}${preview ? active.name : 'All cities'}</button>
    <h2 id="modalTitle">${flag(active)}${escapeText(city.name)}</h2>
    <p class="city-region">${escapeText([city.region !== city.name && city.region, active.name].filter(Boolean).join(', '))}</p>
    ${city.count ? `<div class="summary">${rating(city)}${format(city.count)}${city.sample ? ' · Includes sample ratings' : ''}</div>` : ''}
    ${
      verified
        ? `<p class="verified">${icon('ShieldCheck')} Location matched</p>
      <h3 class="rate-question">Your city rating</h3>
      <div id="cityStars"></div>
      <p class="fine">This score only counts toward ${escapeText(city.name)}.</p>
      <button class="primary full" id="submitCity">${staging ? 'Add to rating' : city.mine ? 'Update city rating' : 'Submit city rating'}</button>
      ${city.mine && !staging ? '<button class="text danger" id="removeCity">Delete city rating</button>' : ''}`
        : `<h3>Confirm your visit</h3><p>Use your location or a photo taken near the center of ${escapeText(city.name)}.</p>${locationMethods()}`
    }
    <div class="feedback" role="status"></div>
  </div>`);
  $('.back').onclick = back;
  if (!verified) {
    wireLocation(city, () => cityForm(city, staging, true, preview));
    return;
  }
  const submit = $('#submitCity');
  submit.disabled = !value;
  $('#cityStars').append(
    starControl(city, value, (n) => {
      value = n;
      submit.disabled = false;
    }),
  );
  submit.onclick = () => {
    if (!staging) return saveCity(city, value);
    pendingCities.set(city.id, { ...city, score: value });
    form();
    $('#addCity').focus();
  };
  if ($('#removeCity'))
    $('#removeCity').onclick = () => {
      show(`<div class="body"><h2 id="modalTitle">Delete city rating?</h2>
      <p>Remove your score for ${escapeText(city.name)}? Your other ratings will stay the same.</p>
      <button id="confirmCity" class="primary full delete">Delete rating</button>
      <button id="cancelCity" class="text">Cancel</button><div class="feedback" role="alert"></div></div>`);
      $('#confirmCity').onclick = () => saveCity(city, null);
      $('#cancelCity').onclick = () => cityForm(city, false, true, preview);
    };
}
async function saveCity(city, value) {
  const code = active.code,
    feedback = $('.feedback');
  const controls = modal.querySelectorAll('.body button');
  for (const b of controls) b.disabled = true;
  try {
    const result = await api(
      'cities/' + code + '/' + city.id,
      value ? 'PUT' : 'DELETE',
      value ? { score: value } : undefined,
    );
    countries = result.countries;
    render();
    if (feedback.isConnected && modal.open) {
      detail(countries.find((c) => c.code === code));
      const message = document.createElement('p');
      message.className = 'verified';
      message.setAttribute('role', 'status');
      message.textContent = city.name + (value ? ' rating saved' : ' rating deleted');
      $('.city-title').after(message);
      $('.cities').scrollIntoView({ block: 'nearest' });
    }
  } catch (error) {
    if (!feedback.isConnected) return;
    for (const b of controls) b.disabled = false;
    if (error.status === 403) cityForm(city, false, false, true);
    $('.feedback').textContent = error.message;
  }
}
function detail(c) {
  active = c;
  show(`<div class="cover">${photo(c)}${bookmark(c)}</div>
  <div class="body">
    <h2 id="modalTitle">${flag(c)}${c.name}</h2>
    <div class="summary">${rating(c)}${c.count ? format(c.count) : 'No ratings yet'} · ${c.region}</div>
    <div class="groups">${c.groups.map((g, i) => `<div><strong>${i ? 'Residents' : 'Visitors'}</strong>${rating(g) || '<span class="score missing">—</span>'}<small>${g.count ? format(g.count) : 'No ratings yet'}</small></div>`).join('')}</div>
    ${c.sample ? '<p class="fine">This preview includes sample ratings.</p>' : ''}
    ${c.mine ? `<p>You gave ${c.mine.score} out of 5 as a ${c.mine.role}.</p>` : ''}
    <button class="primary full" data-action="rate" data-code="${c.code}">${icon('Star')}${c.mine ? 'Edit my rating' : 'Rate ' + c.name}</button>
    ${c.mine ? '<button class="text danger" data-action="remove">Delete my rating</button>' : '<button class="text" data-action="help">How do I qualify?</button>'}
    <section class="cities" aria-label="City ratings">
      <div class="city-title"><h3>Cities</h3><button class="city-link" id="browseCities">${icon('Search')} Find a city</button></div>
      <div id="previewCities" class="city-list"></div>
    </section>
    <section class="comments" aria-label="Public comments" hidden>
      <h3>Comments</h3>
      <div class="entries"></div>
      <button class="text" data-action="more-comments">More comments</button>
    </section>
  </div>`);
  $('#browseCities').onclick = () => browseCities(false);
  cityList($('#previewCities'), false, true)();
  if (c.count) loadComments(c);
}
async function loadComments(c) {
  const section = $('.comments'),
    entries = section.querySelector('.entries');
  const more = section.querySelector('button');
  more.disabled = true;
  try {
    const result = await api('comments/' + c.code + '?offset=' + entries.childElementCount);
    if (!section.isConnected || !modal.open) return;
    for (const item of result.items) {
      const entry = document.createElement('div');
      entry.className = 'entry';
      entry.innerHTML = `<div class="byline">${icon(item.role === 'visitor' ? 'Compass' : 'MapPin')}
        ${item.role === 'visitor' ? 'Visitor' : 'Resident'} ${rating({ count: 1, average: item.score })}</div><p dir="auto"></p>`;
      entry.querySelector('p').textContent = item.comment;
      entries.append(entry);
    }
    more.hidden = !result.more;
    more.textContent = 'More comments';
    section.hidden = !entries.childElementCount;
  } catch {
    section.hidden = false;
    more.textContent = 'Retry loading comments';
  } finally {
    more.disabled = false;
  }
}
function start(c) {
  active = c;
  role = c.mine?.role;
  score = c.mine?.score || 0;
  draft = c.mine?.comment || '';
  pendingCities.clear();
  checked = !!c.mine || c.eligible;
  form();
}
function form() {
  show(`<div class="body">
    <h2 id="modalTitle">${flag(active)}${active.name}</h2>
    <h3>What’s your connection?</h3>
    <div class="roles">${['visitor', 'resident'].map((r, i) => `<button data-action="role" data-value="${r}" aria-pressed="${role === r}">${icon(i ? 'MapPin' : 'Compass')}${i ? 'I live here' : 'I’ve visited'}</button>`).join('')}</div>
    ${
      checked
        ? `<p class="verified">${icon('ShieldCheck')} Location matched</p>
      <h3 class="rate-question">How would you rate ${active.name}?</h3>
      <div class="stars" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map((i) => `<button aria-label="${i} ${i === 1 ? 'star' : 'stars'}" data-action="score" data-value="${i}">${icon('Star')}</button>`).join('')}</div>
      <div id="cityExtras" hidden>
        <div id="cityDrafts"></div>
        <button id="addCity" class="city-link">${icon('Plus')} <span></span></button>
      </div>
      <div class="note" hidden>
        <div class="note-label"><label for="comment">Comment <span>(optional)</span></label>
          <span id="counter"></span></div>
        <textarea id="comment" rows="3" maxlength="400" dir="auto" autocomplete="off"
          aria-describedby="visibility counter" placeholder="What stood out about ${active.name}?"></textarea>
        <p id="visibility">${icon('Globe')} Public with your rating. Leave out personal details.</p>
      </div>
      <button class="primary full" data-action="submit">${active.mine ? 'Update rating' : 'Submit rating'}</button>`
        : `<h3>Confirm your visit</h3>
      <p>Match your current location or a photo you took in ${active.name}.</p>
      ${locationMethods()}`
    }
    <div class="feedback" role="status"></div>
  </div>`);
  if (checked) {
    const field = $('#comment');
    field.value = draft;
    field.oninput = () => {
      draft = field.value;
      $('#counter').textContent = draft.length + ' / 400';
    };
    field.oninput();
    $('#addCity').onclick = () => browseCities(true);
    paintDrafts();
  } else
    wireLocation(null, ({ city }) => {
      checked = true;
      if (city && !city.mine && !pendingCities.has(city.id))
        pendingCities.set(city.id, { ...city, score: 0 });
      form();
    });
  syncForm();
}
function syncForm() {
  if (checked) {
    $('.note').hidden = !score;
    $('#cityExtras').hidden = !score;
  }
  for (const b of modal.querySelectorAll('.roles button'))
    b.setAttribute('aria-pressed', String(b.dataset.value === role));
  for (const b of modal.querySelectorAll('[data-action=score]')) {
    b.classList.toggle('lit', Number(b.dataset.value) <= score);
    b.setAttribute('aria-pressed', String(Number(b.dataset.value) === score));
  }
  for (const b of modal.querySelectorAll('.methods button,[data-action=submit]'))
    b.disabled = !role || (checked && !score);
}
function locationData() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation)
      return reject(Error('Location is unavailable. Use a geotagged photo instead.'));
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        const { latitude, longitude, accuracy } = coords;
        resolve({ source: 'device', latitude, longitude, accuracy, timestamp });
      },
      () =>
        reject(Error('Couldn’t get your location. Allow location access or choose a geotagged photo.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
async function photoData(file) {
  if (file.size > 15 * 1024 * 1024) throw Error('Choose a JPEG under 15 MB.');
  const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (signature[0] !== 255 || signature[1] !== 216 || signature[2] !== 255)
    throw Error('Choose an original JPEG photo.');
  const { gps } = await import('/gps.js');
  let point;
  try {
    point = await gps(file);
  } catch {}
  if (!Number.isFinite(point?.latitude) || !Number.isFinite(point?.longitude))
    throw Error('No GPS information found. Try an original geotagged JPEG from your camera.');
  return { source: 'photo', latitude: point.latitude, longitude: point.longitude };
}
function locationMethods() {
  return `<div class="methods">
    <button class="outline" id="locate">${icon('Navigation')} Use current location</button>
    <button class="outline" id="upload">${icon('Camera')} Choose a geotagged photo</button>
    <input hidden type="file" id="file" accept=".jpeg,.jpg,image/jpeg">
    </div>
    <p class="fine">Original JPEG up to 15 MB. Photos stay on your device. We check rounded coordinates without saving them. <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a></p>`;
}
function wireLocation(city, done) {
  $('#locate').onclick = () => verify(null, city, done);
  $('#upload').onclick = () => $('#file').click();
  $('#file').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) verify(file, city, done);
  };
}
async function verify(file, city, done) {
  const feedback = $('.feedback'),
    c = active;
  try {
    for (const b of modal.querySelectorAll('.methods button,.roles button')) b.disabled = true;
    feedback.textContent = 'Checking location…';
    const evidence = await (file ? photoData(file) : locationData());
    evidence.latitude = Number(evidence.latitude.toFixed(3));
    evidence.longitude = Number(evidence.longitude.toFixed(3));
    if (!feedback.isConnected || !modal.open) return;
    const result = await api('verify/' + c.code + (city ? '/' + city.id : ''), 'POST', evidence);
    if (!feedback.isConnected || !modal.open) return;
    done(result);
  } catch (e) {
    if (!feedback.isConnected) return;
    feedback.textContent = e.message;
    for (const b of modal.querySelectorAll('.roles button,.methods button')) b.disabled = false;
    if (!city) syncForm();
  }
}
async function submit(button, remove = false) {
  const c = active;
  button.disabled = true;
  try {
    const result = await api(
      'ratings/' + c.code,
      remove ? 'DELETE' : 'PUT',
      remove
        ? undefined
        : {
            role,
            score,
            comment: draft.trim(),
            cities: [...pendingCities.values()]
              .filter((item) => item.score)
              .map(({ id, score }) => ({ id, score })),
          },
    );
    countries = result.countries;
    if (button.isConnected) modal.close();
    render();
    toast(remove ? 'Rating deleted' : 'Rating saved for ' + c.name);
  } catch (e) {
    if (!button.isConnected) return;
    if (e.status === 403 && e.message.startsWith('Confirm your visit to ')) {
      $('.feedback').textContent = e.message + ' Remove the city and add it again to refresh the check.';
      button.disabled = false;
      return;
    }
    if (e.status === 403 && !remove) {
      checked = false;
      form();
    }
    $('.feedback').textContent = e.message;
    button.disabled = false;
  }
}
function help() {
  show(`<div class="body">
    <h2 id="modalTitle">How ratings work</h2>
    <h3>Firsthand experiences</h3>
    <p>Only rate places you’ve visited or live in. We check that your current location or a photo’s GPS data matches the country. Visitor and resident labels are self-reported.</p>
    <h3>Optional city ratings</h3>
    <p>Each city has its own score. A location near a city center can qualify both the city and its country. If the match is uncertain, you can still rate the country. Comments stay with the country.</p>
    <h3>One vote per place per browser</h3>
    <p>Every score counts equally. A cookie lets you edit or delete your ratings on this browser. Clearing cookies removes your access to them.</p>
    <h3>Privacy</h3>
    <p>Photos stay on your device. We check rounded coordinates in memory without saving your location or a history of checks.</p>
    <p>We save the place, score and a separate edit key per rating. Only country ratings include a visitor or resident label and an optional public comment. Bookmarks stay on your device.</p>
    <p class="fine">City data adapted from <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.</p>
    ${demo ? '<p class="fine">Demo mode includes example scores and counts alongside your ratings.</p>' : ''}
    <button data-action="pick" class="primary full">Rate a country</button>
  </div>`);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = countries.find((c) => c.code === b.dataset.code);
  switch (b.dataset.action) {
    case 'pick':
      picker();
      break;
    case 'close':
      modal.close();
      break;
    case 'help':
      help();
      break;
    case 'home':
      location.hash = 'explore';
      break;
    case 'clear':
      reset();
      break;
    case 'filter':
      region = b.textContent.trim();
      limit = 12;
      for (const item of $('#regions').children) item.setAttribute('aria-pressed', String(b === item));
      render();
      break;
    case 'more':
      limit += 12;
      render();
      break;
    case 'save': {
      const add = !saved.has(c.code);
      if (add) saved.add(c.code);
      else saved.delete(c.code);
      try {
        localStorage.setItem(bookmarkKey(), JSON.stringify([...saved]));
      } catch {
        toast('Bookmarks will only last until you reload.');
      }
      render();
      if (modal.open) $('.cover .save').outerHTML = bookmark(c);
      else toast(add ? c.name + ' saved' : c.name + ' removed from saved');
      break;
    }
    case 'detail':
      detail(c);
      break;
    case 'more-comments':
      loadComments(active);
      break;
    case 'rate':
      start(c);
      break;
    case 'role':
      role = b.dataset.value;
      syncForm();
      break;
    case 'score':
      score = Number(b.dataset.value);
      syncForm();
      break;
    case 'submit':
      submit(b);
      break;
    case 'remove':
      show(`<div class="body"><h2 id="modalTitle">Delete your rating?</h2>
        <p>Your rating${active.mine.comment ? ' and comment' : ''} for ${active.name} will be removed. City scores stay separate. You’ll need to verify again to rate the country.</p>
        <button class="primary full delete" data-action="confirm">Delete rating</button>
        <button class="text" data-action="detail" data-code="${active.code}">Cancel</button>
        <div class="feedback" role="alert"></div></div>`);
      break;
    case 'confirm':
      submit(b, true);
      break;
  }
});
modal.addEventListener('close', () => {
  if (!modal.open) {
    draft = '';
    pendingCities.clear();
    modal.replaceChildren();
  }
});
modal.addEventListener('click', (e) => {
  const box = modal.getBoundingClientRect();
  if (
    e.target === modal &&
    (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
  )
    modal.close();
});
search.oninput = () => {
  limit = 12;
  render();
};
search.onkeydown = (e) => {
  if (e.key === 'Enter') $('.card')?.click();
};
$('#sort').onchange = (e) => {
  $('#sortName').textContent = e.target.selectedOptions[0].textContent;
  limit = 12;
  render();
};
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !modal.open && !e.ctrlKey && !e.metaKey && document.activeElement !== search) {
    e.preventDefault();
    search.focus();
  }
});
window.addEventListener('hashchange', navigate);
try {
  ({ countries, demo } = await api('countries'));
  try {
    for (const code of JSON.parse(localStorage.getItem(bookmarkKey()) || '[]')) saved.add(code);
  } catch {}
  if (demo) {
    $('#demo').textContent = '· Demo with sample ratings';
    $('.badge').hidden = false;
  }
  $('#grid').removeAttribute('aria-busy');
  navigate();
} catch {
  $('#grid').removeAttribute('aria-busy');
  $('#grid').innerHTML = '<p>Unable to load ratings right now. <a href="/">Try again</a></p>';
}

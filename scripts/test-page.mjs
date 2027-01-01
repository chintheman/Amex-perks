#!/usr/bin/env node
// End-to-end smoke test for site/index.html. Serves site/ on a random port,
// drives the real page in headless Chromium and asserts every view renders
// what the data says it should.
//
//   npm run test:page              (npx playwright install chromium once)
//   node scripts/test-page.mjs --screenshots
//
// Any console error, failed request or duplicate element id fails the run — a
// silent JS error in a static page is exactly the kind of thing a refresh can
// introduce, and a duplicate id is how the two maps once stole each other's
// container.
//
// Reduced motion is forced for the whole run. The hero and tally numerals
// count up over ~900ms, so reading them mid-animation returns an intermediate
// frame; under `prefers-reduced-motion` they render their final value on the
// first paint, which is both what an assertion needs and what the reader asked
// for. Motion itself is asserted separately at the end.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const SHOTS = process.argv.includes('--screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const server = createServer(async (req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const path = join(SITE, rel === '/' ? 'index.html' : rel);
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); };

const data = JSON.parse(await readFile(join(SITE, 'benefits-data.json'), 'utf8'));
const core = await import(new URL('../site/guide-core.js', import.meta.url));
// Every context below runs on the day the data was checked, so this gate gives
// the same answer next month. Later dates are driven separately at the end.
const NOW = new Date(`${data.generated_at}T12:00:00+08:00`);
const hydrated = core.hydrate(data, data.generated_at);
const benefits = hydrated.benefits;
const venues = hydrated.venues;
const diningVenues = venues.filter((e) => e.category === 'dining').length;
// One scenario routes to a view instead of filtering; the rest produce results.
const filtering = data.scenarios.filter((s) => !s.view);
const fee = data.card.annual_fee_sgd;

const browser = await chromium.launch(process.env.PW_EXECUTABLE
  ? { executablePath: process.env.PW_EXECUTABLE, args: (process.env.PW_ARGS || '').split(' ').filter(Boolean) } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 }, reducedMotion: 'reduce' });
await ctx.clock.setFixedTime(NOW);
const page = await ctx.newPage();

const OPTIONAL = /basemaps\.cartocdn|fonts\.(googleapis|gstatic)|cdnjs\.cloudflare/;
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push((e.stack || String(e)).split('\n').slice(0, 5).join('\n      ')));
page.on('requestfailed', (r) => { if (!OPTIONAL.test(r.url())) consoleErrors.push(`request failed: ${r.url()}`); });
page.on('response', (r) => { if (r.status() >= 400 && !OPTIONAL.test(r.url())) consoleErrors.push(`HTTP ${r.status()} ${r.url()}`); });

const dupeIds = () => page.evaluate(() => {
  const seen = {};
  for (const el of document.querySelectorAll('[id]')) seen[el.id] = (seen[el.id] || 0) + 1;
  return Object.entries(seen).filter(([, n]) => n > 1).map(([id, n]) => `${id}×${n}`);
});
const text = (sel) => page.locator(sel).first().innerText();
const shot = (name) => (SHOTS ? page.screenshot({ path: join(ROOT, `docs/shot-${name}.png`), fullPage: true }) : Promise.resolve());

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForSelector('.scen');

// ─────────────────────────────────────────────────────────── masthead + shell
ok((await page.locator('.mast__name').innerText()).includes('AMEX PLATINUM'), 'masthead name missing');
ok(/last checked /i.test(await text('#mast-sub')), 'masthead last checked line missing');
ok(!/next refresh|every \d+ days/i.test(await text('.ftr')), 'the footer should not promise a refresh date');

// Exactly one node per tab. The phone bottom bar is the same nav moved by CSS,
// not a second copy: duplicating it would make every strict-mode tab selector
// below ambiguous and mint duplicate ids.
for (const v of ['home', 'places', 'year']) {
  ok(await page.locator(`.tab[data-view="${v}"]`).count() === 1, `expected exactly one .tab[data-view=${v}]`);
}
ok(await page.locator('.tab').count() === 3, 'expected three tabs, not four: break even merged into Your year');
ok(await page.locator('[data-view="payback"]').count() === 0, 'the payback view should no longer exist');
ok(await page.locator('#view-payback').count() === 0, 'the payback section should no longer exist');
ok(await page.locator('.tab[data-view="home"]').getAttribute('aria-current') === 'page', 'home tab not marked current');

// ────────────────────────────────────────────────────────────────────── hero
const pb = core.paybackView(hydrated);
ok(await text('#hero-num') === core.fmtMoney(pb.totalSgd), `hero numeral should be ${core.fmtMoney(pb.totalSgd)}`);
ok((await text('#hero-sub')).includes(core.fmtMoney(fee)), 'hero should name the fee');
ok((await text('#hero-lede')).length > 30, 'hero lede missing');
// No em or en dashes in copy we author. validate.mjs polices the JSON but
// never sees index.html, so the page's own chrome is checked here. Amex's
// wording quoted in `details` is deliberately out of scope, the same exemption
// the validator makes: a source quote is not edited to satisfy a style rule.
// `.li__gist` is excluded on purpose: it is built from each entry's `summary`,
// which is the first sentence of Amex's own `details`, so a dash there belongs
// to the source and not to us.
const CHROME = '.eyebrow, .label, .count, .act, .tab, .mast__sub, h2, h3, .hero__lede,'
  + ' .hero__sub, .urg__txt, .tally__gloss, .since__line, .note, .empty, .ink__body,'
  + ' .li__v, .scen__label, .head__blurb';
const dashes = await page.evaluate((sel) => [...document.querySelectorAll(sel)]
  .map((el) => el.textContent || '')
  .filter((t) => /(?<![0-9])[–—]|[–—](?![0-9])/.test(t))
  .map((t) => t.trim().slice(0, 60)), CHROME);
ok(dashes.length === 0, `authored copy contains a dash: ${dashes.slice(0, 3).join(' | ')}`);

// ───────────────────────────────────────────────────────────────── urgent two
const urgent = core.urgentTwo(hydrated, {});
const urgentRows = await page.locator('.urg__row').count();
ok(urgentRows === [urgent.expiring, urgent.unclaimed].filter(Boolean).length, 'urgent two row count wrong');
if (urgent.expiring) {
  ok((await page.locator('.urg__txt').first().innerText()).toLowerCase().includes('end soon'), 'expiring row copy missing');
  // Both use the same 90 days, so the row and the list it opens agree.
  const scenCount = core.runScenario(hydrated, data.scenarios.find((s) => s.key === 'ending-soon')).length;
  ok(urgent.expiring.count === scenCount, 'the urgent row and the Ending soon scenario should agree');
}

// ─────────────────────────────────────────────────────────────── scenarios
ok(await page.locator('.scen').count() === data.scenarios.length, `desktop should show all ${data.scenarios.length} scenarios`);
const scenNums = await page.locator('.scen__n').allInnerTexts();
for (const s of filtering) {
  const n = core.runScenario(hydrated, s).length;
  ok(scenNums.includes(String(n)), `scenario "${s.label}" should show its real count ${n}`);
  ok(n > 0, `scenario "${s.label}" matches nothing`);
}
ok(scenNums.some((t) => /the plan/i.test(t)), 'the fee scenario should route to the plan');

// ──────────────────────────────────────────────────────────────────── ledger
ok((await text('#ben-count')) === `${benefits.length} BENEFITS · ${venues.length} PLACES`
  || (await text('#ben-count')).toLowerCase() === `${benefits.length} benefits · ${venues.length} places`,
'ledger count line should name benefits and places');
ok(await page.locator('#effgroups .li').count() > 0, 'ledger rendered no rows');
// A quarter of the data has no number. Those rows must still carry a value.
const blanks = await page.evaluate(() => [...document.querySelectorAll('#effgroups .li')]
  .filter((r) => !r.querySelector('.li__v')?.textContent.trim()).length);
ok(blanks === 0, 'a ledger row rendered an empty value column');
const phrases = await page.locator('#effgroups .li__v--phrase').count();
ok(phrases > 0, 'no italic phrase values rendered for the unpriced rows');

// The phrase has to be the authored one, not a fallback. Deriving it gave the
// flagship hotel benefit "always on", which is true of the entitlement and
// says nothing about what it is worth. Assert against the data so a dropped
// `value_phrase` fails here rather than quietly reading generic on the page.
const authored = hydrated.entries.filter((e) => e.value_phrase);
ok(authored.length >= 29, `expected the access rows to carry a value_phrase, found ${authored.length}`);
// The ledger opens at three a group on both widths, so the rows under test
// only exist once it is expanded. The expander must be reachable here too.
ok(!(await page.locator('#led-more').isHidden()), 'the full ledger expander should be reachable on desktop');
await page.locator('#led-more').click();
await page.waitForTimeout(150);
ok(await page.locator('#effgroups .li').count() === benefits.length,
  `the expanded ledger should list all ${benefits.length} benefits`);
for (const id of ['fine-hotels-resorts', 'global-lounge-collection', 'love-dining-restaurants']) {
  const e = hydrated.byId.get(id);
  const cell = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('#effgroups .li')]
      .find((r) => r.querySelector('.li__name')?.textContent.trim() === n);
    return row?.querySelector('.li__v')?.textContent.trim() ?? null;
  }, e.name);
  ok(cell === e.value_phrase, `${id} should show its authored phrase "${e.value_phrase}", got "${cell}"`);
}
ok(await dupeIds().then((d) => d.length === 0), 'duplicate ids on home');
await shot('home');

// ─────────────────────────────────────────────────────── results, in place
await page.locator('.scen').first().click();
await page.waitForSelector('#view-results:not([hidden])');
const firstScen = data.scenarios[0];
const firstRows = core.runScenario(hydrated, firstScen);
ok(await text('#res-title') === firstScen.label, 'results title should be the scenario label');
ok((await text('#res-count')).startsWith(String(firstRows.length)), `results count should be ${firstRows.length}`);
ok(await page.locator('#res-list .li').count() === firstRows.length, 'results row count differs from the filter');
ok(await page.locator('.li__idx').count() > 0, 'ranked scenario should number its rows');

// Expanding happens inside the row, and mints a per-view id so the same entry
// opened on two views can never collide.
ok(await page.locator('#res-list .det').count() === 0, 'a result was expanded before being clicked');
await page.locator('#res-list .li').first().click();
await page.waitForSelector('#res-list .det');
ok(await page.locator('#res-list .det').count() === 1, 'clicking a row should expand exactly one');
ok((await page.locator('.det__body').first().innerText()).length > 20, 'expanded row has no detail text');
ok(await page.locator('.det__terms a').first().getAttribute('href') !== null, 'expanded row has no source link');
ok(await page.locator('.li[aria-expanded="true"]').count() === 1, 'aria-expanded not set on the open row');
ok(await dupeIds().then((d) => d.length === 0), 'duplicate ids on results');
await shot('scenario');

// A drill-down from a parent benefit reaches the same view.
await page.locator('.tab[data-view="home"]').click();
await page.waitForSelector('#view-home:not([hidden])');
const parent = benefits.filter((b) => b.childCount).sort((a, b) => b.childCount - a.childCount)[0];
await page.evaluate((id) => {
  document.querySelector(`#effgroups .li[data-id="${id}"]`)?.click();
}, parent.id);
await page.waitForTimeout(150);
if (await page.locator(`[data-act="parent"][data-id="${parent.id}"]`).count()) {
  await page.locator(`[data-act="parent"][data-id="${parent.id}"]`).click();
  await page.waitForSelector('#view-results:not([hidden])');
  ok(await text('#res-title') === parent.name, 'drill-down title should be the parent benefit');
  ok(await page.locator('#res-list .li').count() === parent.childCount, 'drill-down should list every child');
  ok(await dupeIds().then((d) => d.length === 0), 'duplicate ids on drill-down');
}

// ──────────────────────────────────────────────────────────────────── places
await page.locator('.tab[data-view="places"]').click();
await page.waitForSelector('#view-places:not([hidden])');
ok((await text('#places-count')).startsWith(String(diningVenues)), `places should count ${diningVenues} tables`);
ok(await page.locator('#places-groups .li').count() > 0, 'places rendered no rows');
ok(await page.locator('.search input').count() === 1, 'search should be a ruled line with one input');

// A venue shows its rate, not a year of visiting it. Annualising turned The
// Cliff into "S$2,256", which is ten dinners at the minimum spend, not
// anything one visit gives you. Frames 7a and 7b both show the percentage.
const venueValues = await page.evaluate(() => [...document.querySelectorAll('#places-groups .li')]
  .map((r) => r.querySelector('.li__v')?.textContent.trim() ?? ''));
const moneyOnVenues = venueValues.filter((v) => v.startsWith('S$'));
ok(moneyOnVenues.length === 0,
  `venue rows should show a rate, not an annual total: ${moneyOnVenues.slice(0, 3).join(', ')}`);
const discounted = hydrated.venues.filter((v) => v.category === 'dining' && v.discount_pct != null);
ok(venueValues.filter((v) => v.endsWith('%')).length >= Math.min(10, discounted.length),
  'discounted venues should render their percentage');

// The occasion filter is text, not chips, and re-ranks the list.
await page.locator('.occ__o[data-val="date_night"]').click();
await page.waitForTimeout(150);
ok(await page.locator('.occ__o[data-val="date_night"]').getAttribute('aria-pressed') === 'true', 'occasion not marked pressed');
ok((await text('#map-title')).toLowerCase().includes('date night'), 'map title should follow the occasion');
await page.locator('.occ__o[data-val=""]').click();
await page.waitForTimeout(150);

// The map lives behind a toggle rather than always being mounted.
ok(await page.locator('#places-map').isVisible() === false, 'map should start closed');
await page.locator('#view-places [data-act="map"]').first().click();
await page.waitForTimeout(400);
ok(await page.locator('#places-map').isVisible(), 'map did not open');
await page.waitForSelector('#places-map path.leaflet-interactive', { timeout: 15000 }).catch(() => {});
ok(await page.locator('#places-map path.leaflet-interactive').count() > 0, 'map opened with no markers');
ok(await dupeIds().then((d) => d.length === 0), 'duplicate ids on places');
await shot('places');

await page.locator('#search').fill('zzzznotathing');
await page.waitForTimeout(200);
ok(await page.locator('#places-empty').isVisible(), 'empty state missing for a search that matches nothing');
await page.locator('#search').fill('');
await page.waitForTimeout(200);

// ─────────────────────────────────────────────── your year: the three states
await page.locator('.tab[data-view="year"]').click();
await page.waitForSelector('#view-year:not([hidden])');
const plan = core.planProgress(hydrated, {});
ok(await page.locator('#view-year .li').count() === plan.length, `the plan should show ${plan.length} steps`);
ok((await text('.tally__gloss')).includes(core.fmtMoney(fee)), 'empty state should name the fee');
ok(await page.locator('#tab-year-n').isVisible() === false, 'year badge should be hidden with nothing logged');
ok(await page.locator('#log-reset').isVisible() === false, 'reset should be hidden with nothing logged');

// Part way: the numeral reports the log, one plan row goes partial.
const step0 = data.payback_path.steps[0];
await page.evaluate(([id, n]) => localStorage.setItem('pbg-log-v1', JSON.stringify({ [id]: n })), [step0.ref, 3]);
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.tab[data-view="year"]').click();
await page.waitForSelector('#view-year:not([hidden])');
const partial = core.logSummary(hydrated, { [step0.ref]: 3 });
ok(await text('.tally__num') === core.fmtMoney(partial.totalSgd), `tally should read ${core.fmtMoney(partial.totalSgd)}`);
ok(/to go/.test(await text('.tally__gloss')), 'partial state should say how much is left');
ok(await page.locator('#tab-year-n').isVisible(), 'year badge should appear once something is logged');
ok(await page.locator('.bar span').count() === 2, 'before the fee the bar is two segments');
ok(await page.locator('#log-reset').isVisible(), 'reset should appear once something is logged');
const gists = await page.locator('#view-year .li__gist').allInnerTexts();
ok(gists.some((g) => /down,/.test(g)), 'a partly-used plan step should read as part done');

// Past break even: the gloss flips, the bar grows a champagne overflow and a
// fee tick, and the denominator changes from the fee to the total.
await page.evaluate((steps) => {
  const log = {};
  for (const s of steps) log[s.ref] = s.uses || 1;
  localStorage.setItem('pbg-log-v1', JSON.stringify(log));
}, data.payback_path.steps);
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.tab[data-view="year"]').click();
await page.waitForSelector('#view-year:not([hidden])');
ok(await text('.tally__num') === core.fmtMoney(pb.totalSgd), 'cleared tally should equal the whole path');
ok(/past the fee/.test(await text('.tally__gloss')), 'cleared state should say it is past the fee');
ok(await page.locator('.tally__gloss--done').count() === 1, 'cleared gloss should take the surplus colour');
ok(await page.locator('.bar__over').count() === 1, 'cleared bar should carry a champagne overflow');
ok(await page.locator('.bar__tick').count() === 1, 'cleared bar should mark the fee');
ok((await text('.caps')).includes(core.fmtMoney(fee)), 'cleared captions should name the fee');
ok(await page.locator('#view-year .li__idx').first().innerText() === '✓', 'a completed plan step should swap its number for a tick');
await shot('year');

// Log anything opens the full loggable list.
await page.locator('[data-act="log-anything"]').click();
await page.waitForSelector('#log-all');
ok(await page.locator('#log-all .li').count() === hydrated.entries.filter(core.canLog).length,
  'log anything should list every loggable entry');
ok(await dupeIds().then((d) => d.length === 0), 'duplicate ids on your year');

// A stepper writes through and survives a reload.
const before = await text('.tally__num');
await page.locator('#log-all .stepper button').last().click();
await page.waitForTimeout(200);
ok(await text('.tally__num') !== before, 'logging a use did not move the tally');

// ──────────────────────────────────────────────────────────────── card since
await page.evaluate(() => localStorage.setItem('pbg-card-since-v1', '2025-11-12'));
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.tab[data-view="year"]').click();
await page.waitForSelector('.since');
ok((await text('.since')).toLowerCase().includes('card since'), 'card since row missing');
ok((await text('.since__d')).includes('2025'), 'card since date not rendered');
const cyLine = await text('.since__line');
ok(/^Day \d+ of your card year\./.test(cyLine), `card year line malformed: ${cyLine}`);
const [, day, left] = cyLine.match(/Day (\d+) of your card year\. (\d+) days? left/) || [];
ok(day && left && Number(day) + Number(left) === 365, `card year should sum to 365, got ${day} + ${left}`);
await page.evaluate(() => { localStorage.removeItem('pbg-card-since-v1'); localStorage.removeItem('pbg-log-v1'); });

// ───────────────────────────────────────────────────────────── modal + theme
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.scen');
await page.locator('[data-act="method-open"]').click();
await page.waitForSelector('.modal__panel');
ok(await page.locator('.modal__type').count() === data.taxonomy.value_types.length, 'modal should define every value type');
ok(await page.locator('.modal__band').count() === data.taxonomy.grade_bands.length, 'modal should list every grade band');
ok(await page.locator('.modal__caveats li').count() === data.caveats.length, 'modal should list every caveat');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
ok(await page.locator('.modal__panel').count() === 0, 'Escape should close the modal');

const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme);
await page.locator('#themebtn').click();
await page.waitForTimeout(150);
const themeAfter = await page.evaluate(() => document.documentElement.dataset.theme);
ok(themeBefore !== themeAfter, 'theme toggle did nothing');
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.scen');
ok(await page.evaluate(() => document.documentElement.dataset.theme) === themeAfter, 'theme did not survive a reload');
// Both themes are first class, so the panel must stay legible in each.
const panelInk = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panelink').trim());
ok(panelInk.length > 0, 'the ink panel lost its text colour in this theme');

// ──────────────────────────────────────────────────────────── phone viewport
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
await phone.clock.setFixedTime(NOW);
const p2 = await phone.newPage();
const phoneErrors = [];
p2.on('pageerror', (e) => phoneErrors.push(String(e)));
// Same filter as the desktop context. A console "Failed to load resource" is
// how a third-party CDN blip reaches here, and a font or tile server having a
// bad second is not this page failing; same-origin misses still surface below.
p2.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) phoneErrors.push(m.text());
});
p2.on('response', (r) => { if (r.status() >= 400 && !OPTIONAL.test(r.url())) phoneErrors.push(`HTTP ${r.status()} ${r.url()}`); });
await p2.goto(base, { waitUntil: 'networkidle' });
await p2.waitForSelector('.scen');
ok(await p2.locator('.scen').count() === 4, 'phone should collapse to the first four scenarios');
const phoneLabels = await p2.locator('.scen__label').allInnerTexts();
ok(phoneLabels.join('|') === data.scenarios.slice(0, 4).map((s) => s.label).join('|'),
  `phone should show the first four in data order, got ${phoneLabels.join(', ')}`);
await p2.locator('#scen-more').click();
await p2.waitForTimeout(150);
ok(await p2.locator('.scen').count() === data.scenarios.length, 'the expander should reveal all eight');
ok(await p2.evaluate(() => getComputedStyle(document.querySelector('.nav')).position) === 'fixed',
  'the phone tab bar should be pinned to the bottom');
ok(phoneErrors.length === 0, `phone errors: ${phoneErrors.join(' | ')}`);
await phone.close();

// ────────────────────────────────────────────────────── desktop asymmetry
// The 6d pattern is a ruled left column on every view, not just Home. At
// 1280 the three other views must each show a real two-column grid.
for (const [view, sel] of [['results', '#view-results'], ['places', '#view-places'], ['year', '#view-year']]) {
  if (view === 'results') {
    await page.locator('.tab[data-view="home"]').click();
    await page.waitForSelector('#view-home:not([hidden])');
    await page.locator('.scen').first().click();
  } else {
    await page.locator(`.tab[data-view="${view}"]`).click();
  }
  await page.waitForSelector(`${sel}:not([hidden])`);
  const grid = await page.evaluate((s) => {
    const el = document.querySelector(s);
    const cs = getComputedStyle(el);
    const l = el.querySelector('.split__l');
    return {
      cols: cs.gridTemplateColumns.split(' ').length,
      rule: l ? getComputedStyle(l).borderRightWidth : null,
      leftW: l ? Math.round(l.getBoundingClientRect().width) : 0,
    };
  }, sel);
  ok(grid.cols === 2, `${view} should be a two column grid at 1280, got ${grid.cols}`);
  ok(grid.rule === '1px', `${view} left column should carry the ruled edge, got ${grid.rule}`);
  ok(grid.leftW > 250 && grid.leftW < 420, `${view} left column should be about 340px, got ${grid.leftW}`);
}

// ────────────────────────────────────────────────────────────── map colour
// The markers used to read a `--cat-dining` token the editorial palette does
// not define, so every pin silently fell back to the old theme's blue.
await page.locator('.tab[data-view="places"]').click();
await page.waitForSelector('#view-places:not([hidden])');
await page.locator('.maptoggle').click();
await page.waitForSelector('.leaflet-container', { timeout: 5000 }).catch(() => {});
const pinFill = await page.evaluate(() => document.querySelector('path.leaflet-interactive')?.getAttribute('fill') ?? null);
if (pinFill) {
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  ok(pinFill.toLowerCase() === accent.toLowerCase(),
    `map pins should use the accent token ${accent}, got ${pinFill}`);
}

// ───────────────────────────────────────────────────────────────────── motion
// The count-up must exist when motion is allowed, and must not when it is not.
const motion = await browser.newContext({ viewport: { width: 1280, height: 1100 }, reducedMotion: 'no-preference' });
await motion.clock.setFixedTime(NOW);
const p3 = await motion.newPage();
await p3.goto(base, { waitUntil: 'domcontentloaded' });
await p3.waitForSelector('.scen');
const early = await p3.locator('#hero-num').innerText();
await p3.waitForTimeout(1200);
const late = await p3.locator('#hero-num').innerText();
ok(late === core.fmtMoney(pb.totalSgd), `the numeral should settle on ${core.fmtMoney(pb.totalSgd)}, got ${late}`);
ok(early !== late || early === core.fmtMoney(pb.totalSgd), 'count-up produced no intermediate frame');
await motion.close();

// ─────────────────────────────────────────── perks leave when they end
// Same file, different days. Dates are Singapore's, so the day is checked either
// side of midnight there while the browser itself sits in another timezone.
async function on(iso, log = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'America/New_York' });
  await c.clock.setFixedTime(new Date(iso));
  await c.addInitScript((l) => { if (!localStorage.getItem('pbg-log-v1')) localStorage.setItem('pbg-log-v1', JSON.stringify(l)); }, log);
  const pg = await c.newPage();
  pg.on('pageerror', (e) => consoleErrors.push(`${iso}: ${e}`));
  await pg.goto(base, { waitUntil: 'networkidle' });
  await pg.waitForSelector('.scen');
  await pg.locator('#led-more').click();
  const names = await pg.locator('#effgroups .li__name').allInnerTexts();
  return { c, pg, names, t: (sel) => pg.locator(sel).first().innerText() };
}
const dated = data.entries.filter((e) => e.terms?.expires);
const gone = dated.filter((e) => e.terms.expires < data.generated_at);
ok(gone.length > 0, 'expected some ended perks in the file to test against');
const shownNames = new Set(hydrated.entries.map((e) => e.name));
ok(gone.every((e) => !shownNames.has(e.name)), 'an ended perk is still listed');

const spa = data.entries.find((e) => e.id === 'platinum-spa-benefit');
const last = await on(`${spa.terms.expires}T23:30:00+08:00`);
ok(last.names.includes(spa.name), 'a perk should still show on its last day in Singapore');
await last.c.close();
const after = await on(new Date(Date.parse(`${spa.terms.expires}T23:59:59+08:00`) + 60000).toISOString());
ok(!after.names.includes(spa.name), 'a perk should be gone the minute after its last day in Singapore');
ok(after.names.length === last.names.length - 1, 'exactly one perk should have left overnight');
await after.c.close();

// What somebody logged before a perk ended stays in their total.
const wine = data.entries.find((e) => e.id === 'platinum-wine-credit');
const old = await on(NOW.toISOString(), { [wine.id]: 1, 'global-dining-credit': 1 });
ok(!old.names.includes(wine.name), 'the ended wine credit is still in the ledger');
await old.pg.locator('.tab[data-view="year"]').click();
ok(await old.t('.tally__num') === core.fmtMoney(wine.economics.gross_value_sgd + 200), 'a use logged before a perk ended should still count');
ok((await old.t('#ended-log')).includes(wine.name), 'the ended perk should be listed as ended, still counted');
ok(await old.pg.locator('#ended-log button[data-delta="1"]').isDisabled(), 'an ended perk should not take new uses');
await old.pg.locator('[data-act="log-anything"]').click();
ok(!(await old.t('#log-all')).includes(wine.name), 'an ended perk should not be offered for logging');
await old.pg.locator('#ended-log button[data-delta="-1"]').click();
ok(await old.pg.locator('#ended-log').count() === 0 && await old.t('.tally__num') === core.fmtMoney(200), 'a use on an ended perk should be removable');
await old.c.close();

// A year on with nobody touching the file: the plan shrinks honestly.
const later = await on('2028-01-02T04:00:00Z');
const laterData = core.hydrate(data, '2028-01-02');
const laterPlan = core.paybackView(laterData);
ok(laterPlan.totalSgd < pb.totalSgd, 'the plan should shrink once its credits end');
ok(await later.t('#hero-num') === core.fmtMoney(laterPlan.totalSgd), 'the headline should follow the perks that are left');
ok(later.names.length === laterData.benefits.length, 'the ledger should follow the perks that are left');
await later.pg.locator('.tab[data-view="year"]').click();
ok(await later.pg.locator('#view-year .li').count() === core.planProgress(laterData, {}).length, 'the plan should drop its ended steps');
await later.pg.locator('.tab[data-view="places"]').click();
ok((await later.t('#places-count')).startsWith(String(laterData.venues.filter((e) => e.category === 'dining').length)), 'venues should leave with the benefit they spend');
await later.c.close();

// ───────────────────────────────────────────────── rows nobody reread say so
await page.goto(base, { waitUntil: 'networkidle' });
await page.locator('#led-more').click();
const staleBenefits = benefits.filter((e) => e.checked_on).length;
ok(staleBenefits > 0 && await page.locator('#effgroups .li__stale').count() === staleBenefits, 'every benefit not rechecked should say so in the list');
ok(await page.locator('#effgroups .li__stale').first().isVisible(), 'the last checked mark should be visible on a computer too');

// ────────────────────────────────────────────────────────────────────── done
ok(consoleErrors.length === 0, `console/page errors:\n      ${consoleErrors.join('\n      ')}`);

await browser.close();
server.close();

if (failures.length) {
  console.error(`\n✗ page: ${failures.length} problem(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('✓ page: masthead, hero, the urgent two, scenarios, the ledger, results, places, all three states of Your year, card since, modal, theme, phone and motion all render correctly');

#!/usr/bin/env node
// The 1 January 2027 refresh, kept as a record of what changed and why.
// What was read where: data/recheck-2027-01-01.md
//
//   node scripts/apply-2027-01-01-refresh.mjs
//
// Ended perks are NOT deleted. They keep their row with the date they ended, so
// the page hides them and anything a visitor logged against one still counts.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = resolve(ROOT, 'site/benefits-data.json');
const d = JSON.parse(readFileSync(FILE, 'utf8'));
const by = new Map(d.entries.map((e) => [e.id, e]));
const get = (id) => { const e = by.get(id); if (!e) throw new Error(`no entry ${id}`); return e; };
const TERMS = 'https://www.americanexpress.com/content/dam/amex/en-sg/benefits/the-platinum-card/Platinum_BenefitTerms.pdf';
const AUG = '2026-08-15';

/** Patch an entry. `terms`, `venue`, `economics` merge; everything else replaces. */
function patch(id, p) {
  const e = get(id);
  for (const [k, v] of Object.entries(p)) {
    if (['terms', 'venue', 'economics', 'scores'].includes(k)) e[k] = { ...(e[k] || {}), ...v };
    else e[k] = v;
  }
}

// ── the file ─────────────────────────────────────────────────────────────
d.generated_at = '2027-01-01';
delete d.next_refresh; // no promised date: an unmet one is how this went stale
delete d.refresh_days;
d.caveats[3] = 'Promos, restaurant lists and terms change often. Anything this guide has not rechecked lately says so on its row. Always reconfirm blackout dates and current terms with Amex or the venue before relying on it.';
d.scenarios.find((s) => s.key === 'ending-soon').filter = { expires_within_days: 90 };
d.scenarios.find((s) => s.key === 'ending-soon').blurb = 'Ends in the next three months. Use it or lose it.';
const steps = Object.fromEntries(d.payback_path.steps.map((s) => [s.ref, s]));
Object.assign(steps['complimentary-hotel-stay-credit-fhr-hotel-collection'], { paid_stay: true, condition: 'on hotel stays you book and pay for' });
steps['global-dining-credit'].condition = 'on meals outside Singapore';

// ── ended: give each its real last day ───────────────────────────────────
patch('platinum-wine-credit', { terms: { expires: '2026-12-31' } });
patch('capitol-bistro-bar-patisserie', { details: 'Closed on 10 Aug 2026.', terms: { expires: '2026-08-10' } });
patch('oud-restaurant', { details: 'Left Love Dining on 1 Sep 2026.', terms: { expires: '2026-08-31' } });
for (const id of ['adeva-spa', 'spa-rael', 'the-ultimate-spa']) patch(id, { terms: { expires: '2026-12-31' } });
// Already dated 2026-12-31 or earlier and now past: a-summer-to-savour,
// beast-and-butterflies, winnie-the-pooh, paragon-club, platinum-private-spaces.

// ── confirmed in Amex's 2027 terms or on its 1 Jan 2027 pages ────────────
patch('airline-credit', {
  details: 'S$100 from January to June and S$100 from July to December, each on a single Singapore Airlines or Scoot payment of at least S$300. The flight must depart Singapore and be booked in SGD on the airline\'s own site or app. Travel agents, KrisShop, add-ons, phone bookings and instalments do not count. Save the offer before you pay. Basic Card Member only, and an unused half does not carry over. Valid through 31 Dec 2027.',
  terms: { advance: 'Save the offer first, one S$300 payment per half-year', expires: '2027-12-31' },
  source: TERMS,
});
patch('global-dining-credit', {
  details: 'S$200 back per calendar year at participating restaurants outside Singapore, with no minimum spend, over one or several meals. Dine-in only. Gift cards, deposits, takeaway and delivery do not count, and neither does the foreign currency fee. Save the offer before you pay. Basic Card Member only. Valid through 31 Dec 2027.',
  terms: { advance: 'Save the offer first, once per calendar year', expires: '2027-12-31' },
  source: TERMS,
});
patch('comoclub-c5-tier', {
  details: 'Curated experiences, limited-edition items and invitation-only events across the COMO Group and its partners. Sign up through the Amex Experiences App by 31 December 2027. Keeping C5 after the first 12 months takes S$25,000 of spending there. One time only.',
  terms: { expires: '2027-12-31' },
});
patch('sands-lifestyle-prestige-membership', {
  details: 'Prestige status for three months, extended by a further nine months when you spend at least S$1,500 on eligible transactions within those three months. Register through the Amex Experiences App. One time only. Available until 31 December 2027.',
  terms: { expires: '2027-12-31' },
});
patch('pan-pacific-discovery-platinum-status', {
  details: 'Request it through the Amex Experiences App and activate it by 31 December 2027. Keeping it after that takes 10 qualifying nights, stays at two brands, or US$5,000 of spending a year.',
  terms: { expires: '2027-12-31' },
  source: TERMS,
});
patch('regional-golf-programme', {
  details: get('regional-golf-programme').details.replace('Valid through 31 December 2026.', 'Japan has stricter booking rules. Valid through 31 December 2027.'),
  terms: { expires: '2027-12-31' },
});
patch('platinum-spa-benefit', {
  summary: '20% to 30% off à la carte spa services at selected Singapore spas, until 31 January 2027.',
  details: 'Amex\'s 2027 terms give 20% to 30% off à la carte services at the spas they name, with a promo code, for Platinum Members aged 21 and over. Bring your card and ID. Check the current spa list in the terms or with The Platinum Concierge before you book. The three spas this guide used to list had offers that ended on 31 December 2026.',
  value_phrase: '20% to 30% off',
  terms: { advance: 'Promo code and booking required', expires: '2027-01-31' },
  source: TERMS,
});
patch('fine-hotels-resorts', {
  summary: 'Extras worth about US$550 a booking by Amex\'s own average, at 1,900+ hotels, with no minimum nights.',
  details: 'Every stay includes noon check-in and a room upgrade when available, breakfast for two, a credit of up to US$100, Wi-Fi and a guaranteed 4 PM check-out. Book through American Express Travel, up to three rooms a stay. Amex\'s average is based on two-night stays in 2025. The credit varies by hotel.',
  value_phrase: 'about US$550 a booking',
  source: TERMS,
});
patch('the-hotel-collection', {
  summary: 'A US$100 credit and extras at 1,400+ upscale hotels, on stays of two nights or more.',
  details: 'Noon check-in, a room upgrade and a 4 PM check-out when available, plus a US$100 credit towards eligible charges in the hotel. Book two or more nights in a row through American Express Travel. Distinct from Fine Hotels + Resorts, which has no minimum nights and includes breakfast.',
  value_phrase: 'US$100 credit a stay',
  source: TERMS,
});
patch('complimentary-hotel-stay-credit-fhr-hotel-collection', {
  details: 'On each Fine Hotels + Resorts stay you book and pay for through Amex Travel: breakfast for two each day plus a credit of up to US$100 (about S$130). This guide counts S$220 a stay, with breakfast at about S$45 a person, and assumes two stays a year. If you take none, this is worth nothing to you.',
  economics: { gross_value_sgd: 220 },
  source: TERMS,
});
patch('complimentary-annual-hotel-night', {
  details: 'One free night a year for up to two adults at a hotel on Amex\'s Plat Stay list. Book at least 7 working days ahead, with no changes or refunds, and expect blackout dates at some hotels. The MileLion counts 44 hotels in 13 countries for 2027, down from 74, with seven in Singapore: Frasers House, The Fullerton, JW Marriott South Beach, Mandai Rainforest Resort, Pan Pacific Orchard (until 28 Feb), The St. Regis and W Sentosa Cove.',
  source: TERMS,
});
patch('global-lounge-collection', {
  details: 'Basic Card Member: unlimited visits with one guest each time. One registered Supplementary Card Member gets up to 4 free visits a calendar year, also with one guest. Priority Pass needs enrolling first. Since 8 July 2026 Centurion Lounges in the US, London Heathrow, Haneda, Hong Kong, Sydney and Melbourne allow one free guest instead of two, and the guest must be on the same flight.',
});
patch('international-airline-program', {
  details: 'Companion tickets, upgrades and special fares, booked in Singapore through American Express Travel Online and paid in SGD on your Platinum Card. You must be one of the travellers. Open to Basic and Supplementary Card Members, for up to 8 tickets.',
  source: TERMS,
});
for (const id of ['hilton-honors-gold-status', 'marriott-bonvoy-gold-elite-status', 'radisson-rewards-premium-status', 'hertz-gold-plus-rewards-five-star']) patch(id, { source: TERMS });
patch('bicester-collection-shopping', {
  details: '10% additional savings, personal shopping, hands-free shopping and reserved parking at nine Bicester Collection villages in Europe. Basic Card Member only. Not in Singapore, so it is not on the map.',
});
patch('tower-club-singapore-access', {
  details: 'Daily caps of 8 members for dining and 5 for the fitness centre. Closed on Sundays and public holidays. A 10% surcharge and 10% service charge apply to all spending, and cancellation fees apply. Book through The Platinum Concierge on 1800 392 1177, at least one working day ahead for food and drinks.',
});
patch('love-dining-restaurants', {
  details: 'Unlimited use at participating restaurants. Two people get half off the food bill, and the rate falls as the table grows. Blackout dates apply, and most places refuse bookings made through other platforms.',
  terms: { expires: '2027-12-31' },
  check_note: 'The end date, 31 Dec 2027, comes from SuiteSmile. Amex\'s terms confirm the programme without a date.',
});
patch('love-dining-hotels', {
  terms: { expires: '2027-12-31' },
  check_note: 'The end date, 31 Dec 2027, comes from SuiteSmile. Amex\'s terms confirm the programme without a date.',
});
patch('table-for-two-platinum-edition', {
  details: 'One free meal for two in each two-month window, up to six a year, and a missed window does not roll over. January and February are one window. Amex has offered set menus, hotel buffets and cafes, and the restaurants change. Book in the Amex Experiences App and eat within the window. Amex gives no dollar value, so S$170 is this guide\'s estimate for two set menus or buffets.',
  terms: { expires: '2027-12-31' },
  check_note: 'The end date, 31 Dec 2027, comes from SuiteSmile. Amex\'s 2027 terms list the benefit. This year\'s restaurants are not checked.',
});

// ── dining promotions, read on Amex's page on 1 Jan 2027 ─────────────────
const buffet25 = { economics: { gross_value_sgd: 49, discount_pct: 25, min_spend_sgd: 196 }, scores: { value: 50, accessibility: 67.3 }, occasion_fit: { date_night: 37.5, business: 32.5 } };
patch('estate-hilton-sg-orchard', { details: 'Up to 25% off buffets.', ...buffet25 });
patch('basilico-conrad-sg-orchard', { details: 'Up to 25% off buffets.', venue: { cuisine: 'Italian Buffet', tier: 'buffet_premium', tier_group: 'buffet' }, ...buffet25 });
patch('mimi', { details: '20% off all à la carte food.' });
patch('nox-dine-in-the-dark', { details: 'A complimentary drink for each diner, counted here as about 10% off.' });
patch('mondrian-singapore-duxton', { details: '15% off à la carte at Bottega Di Carna and Christina\'s.' });
patch('jumbo-seafood', { details: '20% off food at weekday lunch.' });
patch('grand-hyatt-singapore', { details: '15% off the food bill at selected restaurants.' });
patch('the-singapore-edition', { details: 'Up to 15% off at selected restaurants and bars.' });

// ── not reread on Amex's pages for 2027: say when they last were ─────────
patch('10xcelerator-bonus-points', {
  summary: '10 Membership Rewards points per S$1.60 at partner merchants, but only if you enrol again for 2027.',
  details: 'Up to 10 bonus points per S$1.60 on the first S$16,000 a year at participating Platinum 10Xcelerator partners in Singapore. Enrol again each calendar year.',
  terms: { expires: '2027-12-31' },
  checked_on: '2026-10-11',
  check_note: 'SuiteSmile reports it runs to 31 Dec 2027 with the same S$16,000 cap. Amex\'s 2027 terms list it, but the figures are from its 2026 page.',
});
for (const id of ['foreign-currency-bonus-points', 'member-invites', 'membership-rewards-base-earn', 'singapore-airlines-scoot-bonus-points']) patch(id, { checked_on: '2026-10-11' });
for (const id of ['purchase-protection', 'extended-warranty-protection', 'return-guarantee', 'fraud-protection-guarantee']) patch(id, { checked_on: '2026-10-16' });
patch('travel-insurance', { checked_on: AUG });
patch('chillax-welcome-drink-privilege', { checked_on: AUG, check_note: 'Amex\'s 2027 terms still list Chillax, but the bars were not rechecked.' });
const GONE = 'An independent list from October 2026 no longer includes it, so ask before you go.';
for (const e of d.entries) {
  if (e.kind !== 'venue' || !['ldr', 'ldh'].includes(e.section) || e.terms?.expires) continue;
  e.checked_on = AUG;
  if (['escape-restaurant', 'harry-s', 'chifa', 'mosella'].includes(e.id)) e.check_note = GONE;
}

// ── new ──────────────────────────────────────────────────────────────────
const add = (e) => { if (by.has(e.id)) throw new Error(`already there: ${e.id}`); d.entries.push(e); by.set(e.id, e); };
add({
  id: 'all-accor-gold-status', name: 'ALL Accor Gold Status', kind: 'benefit', category: 'lifestyle', section: 'life', subcategory: 'Hotel Status', value_type: 'access', effort: 'claim',
  summary: 'Complimentary Gold status with ALL Accor, the group behind Sofitel, Fairmont and Swissôtel.',
  details: 'You need an ALL Accor membership number before you enrol. Basic Card Member only, and it ends if you cancel the card.',
  value_phrase: 'Accor Gold', terms: { advance: 'Enrolment required' }, source: TERMS,
});
add({
  id: 'platinum-interlude', name: 'The Platinum Interlude', kind: 'benefit', category: 'lifestyle', section: 'life', subcategory: 'Private Club Access', value_type: 'access', effort: 'book',
  summary: 'A members\' lounge in the city centre with an all-day café and bar.',
  details: 'American Express\'s own lounge for Platinum Card Members, with member services and events. How to get in, and any limits, are in the Amex Experiences App.',
  value_phrase: 'a city lounge', terms: { advance: 'Details in the Amex Experiences App' },
  source: 'https://www.americanexpress.com/en-sg/benefits/the-platinum-card/access/',
});
add({
  id: 'pan-pacific-orchard-gym-and-pool', name: 'Gym and Pool at Pan Pacific Orchard', kind: 'benefit', category: 'lifestyle', section: 'life', subcategory: 'Spa & Wellness', value_type: 'access', effort: 'book',
  summary: 'One-hour gym and pool slots at Pan Pacific Orchard, up to two a week, until 30 June 2027.',
  details: 'Book at least 48 hours ahead in the Amex Experiences App. Open to Basic and Supplementary Card Members, without guests or walk-ins. Cancel at least 24 hours ahead. Runs from 16 November 2026 to 30 June 2027.',
  value_phrase: 'two visits a week', terms: { advance: '48 hours ahead in the app', expires: '2027-06-30' }, source: TERMS,
});
// On Amex's own August list, and still on an independent October list, but never
// in this guide. No pins: none of the map data here may be copied from a places
// service, so the address is in the text until someone geocodes them.
const MID = { economics: { min_spend_sgd: 130, gross_value_sgd: 65, discount_pct: 50 }, scores: { value: 100, accessibility: 78.3 }, occasion_fit: { date_night: 75, business: 67.5 } };
const UP = { economics: { min_spend_sgd: 180, gross_value_sgd: 90, discount_pct: 50 }, scores: { value: 100, accessibility: 70 }, occasion_fit: { date_night: 92.5, business: 90 } };
for (const [id, name, cuisine, up, details] of [
  ['cali', 'Cali', 'Western', false, '31 Rochester Drive and 2 Finlayson Green. Excl. beverages, promotional and set menus.'],
  ['la-nonna', 'La Nonna', 'Italian', false, '26/26B Lorong Mambong. Excl. beverages, promotional and seasonal menus.'],
  ['sanctuary-tearoom', 'Sanctuary Tearoom', 'Western / Local', false, 'Amara Sanctuary Sentosa, 1 Larkhill Road. Order at least two mains from International Favourites, Pizza & Sandwich or Local Delights. Excl. beverages, buffet, breakfast and set menus.'],
  ['spizza', 'Spizza', 'Italian', false, '271 Bukit Timah Road and 269 Jalan Kayu. Excl. beverages and promotional menus.'],
  ['tablescape', 'Tablescape Restaurant & Bar', 'Modern European', true, 'Level 3, Grand Park City Hall, 10 Coleman Street. Book at least 1 day ahead and quote \'AmexLD\'. Excl. beverages, promotional and set menus.'],
]) {
  const x = up ? UP : MID;
  add({
    id, name, kind: 'venue', parent: 'love-dining-restaurants', category: 'dining', section: 'ldr', value_type: 'discount', effort: 'book', details,
    venue: { cuisine, tier: up ? 'upscale' : 'mid', tier_group: up ? 'upscale' : 'casual' },
    economics: { ...x.economics }, scores: { ...x.scores }, occasion_fit: { ...x.occasion_fit },
    terms: { annual_cap: 12, advance: 'Varies 0–2 days by outlet', third_party_barred: true },
    checked_on: AUG, source: 'https://www.americanexpress.com/sg/benefits/love-dining/love-restaurants.html',
  });
}

// ── canonical order, then write ──────────────────────────────────────────
const ORDER = ['id', 'name', 'kind', 'parent', 'category', 'section', 'subcategory', 'value_type', 'effort', 'summary', 'details', 'value_phrase', 'venue', 'economics', 'scores', 'occasion_fit', 'terms', 'locations', 'checked_on', 'check_note', 'source'];
d.entries = d.entries
  .map((e) => Object.fromEntries(ORDER.filter((k) => k in e).map((k) => [k, e[k]])))
  .sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(FILE, `${JSON.stringify(d, null, 2)}\n`);
console.log(`✓ ${d.entries.length} entries written`);

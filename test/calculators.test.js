// Automated tests for the landlord rent & deposit calculators.
// Run with: npm test   (uses the Node.js built-in test runner, no dependencies)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  DAY_MS,
  MAX_RANGE_DAYS,
  STATE_INFO,
  STATE_CODES,
  STATE_DATA,
  DATA_META,
  DATASET,
  REVIEWED_DATE,
  parseISODate,
  isoFromMs,
  fmtMoney,
  fmtDateLong,
  fmtDateShort,
  fmtMonthYear,
  computeProration,
  prorationCopyText,
  computeLateFee,
  lateFeeCopyText,
  computeDepositDeadline,
  depositCopyText,
  findStateByQuery,
  listStates,
  addAzDays,
  stateSlug,
  statePagePath,
  STATE_BY_SLUG,
  STATE_PAGE_PREFIX
} from '../src/calculators.js';

const EXPECTED_STATES = [
  'AK', 'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DC', 'DE', 'FL', 'GA', 'HI', 'IA', 'ID', 'IL', 'IN', 'KS',
  'KY', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MO', 'MS', 'MT', 'NC', 'ND', 'NE', 'NH', 'NJ', 'NM', 'NV',
  'NY', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY'
];
const NO_FIXED_STATES = ['KY', 'TN'];
const CALENDAR_STATES = EXPECTED_STATES.filter((c) => c !== 'AZ' && !NO_FIXED_STATES.includes(c));

/** Strip vm-realm prototypes so deepStrictEqual compares plain data. */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Load the inline engine that ships inside the standalone page. */
function loadInlineEngine() {
  const htmlPath = fileURLToPath(new URL('../index.html', import.meta.url));
  const html = fs.readFileSync(htmlPath, 'utf8');
  const m = html.match(/<script>\s*\(function \(\) \{[\s\S]*?<\/script>/);
  assert.ok(m, 'index.html contains the inline calculator script');
  const code = m[0].replace(/^<script>/, '').replace(/<\/script>[\s\S]*$/, '');
  const sandbox = { module: { exports: {} }, exports: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const api = sandbox.module.exports;
  assert.ok(api && api.computeProration, 'inline engine exposes its API');
  return { api, html };
}

/* ================================================================== *
 * Dataset: data/security-deposit-deadlines.json
 * ================================================================== */

test('dataset metadata is complete', () => {
  assert.equal(typeof DATA_META.title, 'string');
  assert.ok(DATA_META.title.length > 10);
  assert.match(DATA_META.last_reviewed, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(parseISODate(DATA_META.last_reviewed) !== null, true);
  assert.equal(DATA_META.license, 'MIT');
  assert.ok(DATA_META.disclaimer.includes('not legal advice'));
  assert.equal(DATA_META.last_reviewed, REVIEWED_DATE);
  assert.equal(DATASET.states.length, 51);
});

test('dataset contains exactly the 51 jurisdictions (50 states + DC), sorted by code, with no duplicates', () => {
  const codes = STATE_DATA.map((s) => s.code);
  assert.equal(codes.length, 51);
  assert.equal(new Set(codes).size, 51);
  assert.deepEqual([...codes].sort(), EXPECTED_STATES.slice().sort());
  assert.deepEqual([...STATE_CODES], codes);
  assert.equal(Object.isFrozen(STATE_CODES), true);
  assert.equal(Object.isFrozen(STATE_INFO), true);
  assert.deepEqual(Object.keys(STATE_INFO).sort(), EXPECTED_STATES.slice().sort());
  assert.ok(codes.includes('DC'), 'District of Columbia is present');

  const slugs = STATE_DATA.map((s) => s.slug);
  assert.equal(new Set(slugs).size, 51, 'slugs are unique');
  for (const s of STATE_DATA) {
    assert.equal(s.slug, stateSlug(s.state), `${s.code} slug derived from state name`);
    assert.match(s.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${s.code} slug format`);
  }
  assert.equal(STATE_BY_SLUG['district-of-columbia'], 'DC');
  assert.equal(STATE_BY_SLUG['new-hampshire'], 'NH');
  assert.equal(Object.keys(STATE_BY_SLUG).length, 51);
  assert.equal(STATE_PAGE_PREFIX, '/deposit/');
  assert.equal(statePagePath('CA'), '/deposit/california');
  assert.equal(statePagePath('dc'), '/deposit/district-of-columbia');
  assert.equal(statePagePath('ZZ'), null);
});

test('every state record passes the JSON schema', () => {
  const allowedCounting = new Set(['calendar_days', 'eligible_weekdays', 'no_fixed_deadline']);
  const allowedVerifiedLevels = new Set(['official_statute_text', 'justia_statute_text_corroborated']);
  for (const s of STATE_DATA) {
    assert.match(s.code, /^[A-Z]{2}$/, `${s.code} code format`);
    assert.equal(typeof s.state, 'string');
    assert.ok(s.state.length >= 4, `${s.code} state name`);
    assert.ok(allowedCounting.has(s.counting), `${s.code} counting method`);
    if (s.counting === 'no_fixed_deadline') {
      assert.equal(s.days, null, `${s.code} has no fixed day count`);
      assert.equal(s.additional_deadlines.length, 0, `${s.code} has no additional deadlines`);
    } else {
      assert.equal(Number.isInteger(s.days), true, `${s.code} days is an integer`);
      assert.ok(s.days >= 1 && s.days <= 90, `${s.code} days in range`);
    }
    assert.equal(typeof s.deadline_text, 'string');
    assert.ok(s.deadline_text.length > 5, `${s.code} deadline_text`);
    assert.equal(typeof s.summary, 'string');
    assert.ok(s.summary.length > 10 && s.summary.length <= 160, `${s.code} summary length`);
    assert.equal(typeof s.citation, 'string');
    assert.ok(s.citation.length > 5, `${s.code} citation`);
    assert.match(s.citation, /§|Stat\.|Code|RCW|MCL|ILCS|C\.R\.S\.|N\.J\.S\.A\./, `${s.code} citation looks like a statute reference`);
    assert.equal(typeof s.source_url, 'string');
    const url = new URL(s.source_url);
    assert.equal(url.protocol, 'https:', `${s.code} source_url is https`);
    assert.ok(!/\s/.test(s.source_url), `${s.code} source_url has no whitespace`);
    assert.equal(s.verified_date, REVIEWED_DATE, `${s.code} verified_date`);
    assert.ok(allowedVerifiedLevels.has(s.verified_level), `${s.code} verified_level`);
    assert.ok(Array.isArray(s.notes) && s.notes.length >= 1, `${s.code} notes array`);
    for (const note of s.notes) {
      assert.equal(typeof note, 'string');
      assert.ok(note.length >= 30, `${s.code} note is substantive`);
    }
    assert.ok(Array.isArray(s.additional_deadlines), `${s.code} additional_deadlines is an array`);
    for (const ex of s.additional_deadlines) {
      assert.equal(Number.isInteger(ex.days), true, `${s.code} extra days is an integer`);
      assert.ok(ex.days > s.days, `${s.code} extra deadline is later than the primary one`);
      assert.ok(allowedCounting.has(ex.counting), `${s.code} extra counting method`);
      assert.equal(typeof ex.label, 'string');
      assert.ok(ex.label.length > 10, `${s.code} extra label`);
    }
  }
  const noFixed = STATE_DATA.filter((s) => s.counting === 'no_fixed_deadline').map((s) => s.code).sort();
  assert.deepEqual(noFixed, NO_FIXED_STATES);
});

test('source URLs are unique and point to known legal sources', () => {
  const urls = STATE_DATA.map((s) => s.source_url);
  assert.equal(new Set(urls).size, urls.length, 'no two states share a source URL');
  const hosts = STATE_DATA.map((s) => new URL(s.source_url).hostname);
  const govCount = hosts.filter((h) => h.endsWith('.gov') || h.endsWith('.us')).length;
  assert.ok(govCount >= 10, `at least 10 official state sites, got ${govCount}`);
  for (const h of hosts) {
    assert.ok(
      h.endsWith('.gov') || h.endsWith('.us') || h === 'law.justia.com',
      `unexpected source host ${h}`
    );
  }
});

test('STATE_INFO mirrors the JSON dataset field for field', () => {
  for (const s of STATE_DATA) {
    const info = STATE_INFO[s.code];
    assert.ok(info, `${s.code} present in STATE_INFO`);
    assert.equal(info.name, s.state);
    assert.equal(info.slug, s.slug);
    assert.equal(info.days, s.days);
    const expectedKind = s.counting === 'eligible_weekdays' ? 'az-workdays' : s.counting === 'no_fixed_deadline' ? 'no-fixed' : 'calendar';
    assert.equal(info.kind, expectedKind);
    assert.equal(info.deadlineText, s.deadline_text);
    assert.equal(info.short, s.summary);
    assert.equal(info.cite, s.citation);
    assert.equal(info.url, s.source_url);
    assert.equal(info.verifiedDate, s.verified_date);
    assert.equal(info.verifiedLevel, s.verified_level);
    assert.deepEqual([...info.conditions], s.notes);
    assert.equal(info.extras.length, s.additional_deadlines.length);
    assert.equal(Object.isFrozen(info), true);
    assert.equal(Object.isFrozen(info.conditions), true);
  }
});

test('listStates returns the 51 jurisdictions in dataset order as fresh copies', () => {
  const rows = listStates();
  assert.equal(rows.length, 51);
  assert.deepEqual(rows.map((r) => r.code), EXPECTED_STATES);
  const ca = rows.find((r) => r.code === 'CA');
  assert.equal(ca.slug, 'california');
  assert.equal(ca.counting, 'calendar_days');
  assert.equal(ca.citation, STATE_INFO.CA.cite);
  assert.equal(ca.source_url, STATE_INFO.CA.url);
  rows[0].state = 'Changed';
  assert.equal(STATE_INFO.AK.name, 'Alaska');
});

/* ================================================================== *
 * Helpers: dates and money
 * ================================================================== */

test('parseISODate validates strict YYYY-MM-DD dates', () => {
  assert.equal(parseISODate('2026-12-25'), Date.UTC(2026, 11, 25));
  assert.equal(parseISODate('2028-02-29') !== null, true, 'leap day valid in 2028');
  assert.equal(parseISODate('2026-02-29'), null, 'Feb 29 invalid in 2026');
  assert.equal(parseISODate('2026-02-30'), null);
  assert.equal(parseISODate('2026-13-01'), null);
  assert.equal(parseISODate('2026-00-10'), null);
  assert.equal(parseISODate('2026-1-1'), null);
  assert.equal(parseISODate('2026-12-25T00:00:00Z'), null);
  assert.equal(parseISODate(''), null);
  assert.equal(parseISODate(null), null);
  assert.equal(parseISODate(20261225), null);
});

test('isoFromMs round-trips UTC dates', () => {
  for (const iso of ['2026-01-01', '2026-12-31', '2027-01-05', '2028-02-29', '2036-06-15']) {
    assert.equal(isoFromMs(parseISODate(iso)), iso);
  }
});

test('fmtMoney formats cents as US dollars', () => {
  assert.equal(fmtMoney(0), '$0.00');
  assert.equal(fmtMoney(5), '$0.05');
  assert.equal(fmtMoney(99), '$0.99');
  assert.equal(fmtMoney(100), '$1.00');
  assert.equal(fmtMoney(109677), '$1,096.77');
  assert.equal(fmtMoney(200000), '$2,000.00');
  assert.equal(fmtMoney(100000000), '$1,000,000.00');
  assert.equal(fmtMoney(-1234), '-$12.34');
});

test('date formatting helpers produce readable labels', () => {
  assert.equal(fmtDateLong(Date.UTC(2027, 0, 5)), 'Tuesday, January 5, 2027');
  assert.equal(fmtDateShort(Date.UTC(2027, 0, 5)), 'Jan 5, 2027');
  assert.equal(fmtMonthYear(2026, 0), 'January 2026');
  assert.equal(fmtMonthYear(2026, 11), 'December 2026');
});

/* ================================================================== *
 * 1. Prorated rent
 * ================================================================== */

test('proration: actual-day basis, single partial month', () => {
  const r = computeProration(200000, '2026-01-15', '2026-02-01', 'actual');
  assert.equal(r.ok, true);
  assert.equal(r.basis, 'actual');
  assert.equal(r.basisName, 'Actual days in the month');
  assert.equal(r.totalDays, 17);
  assert.equal(r.totalCents, 109677);
  assert.equal(r.totalText, '$1,096.77');
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].days, 17);
  assert.equal(r.lines[0].daysInMonth, 31);
  assert.equal(r.lines[0].amountCents, 109677);
  assert.equal(r.lines[0].monthLabel, 'January 2026');
  assert.equal(r.lines[0].rangeLabel, 'Jan 15, 2026 – Jan 31, 2026');
  assert.equal(r.lines[0].fullMonth, false);
  assert.equal(r.lines[0].dailyText, '$64.5161/day');
  assert.ok(r.lines[0].formula.includes('÷ 31'));
  assert.equal(r.lines[0].formula, '17 days × ($2,000.00 ÷ 31 = $64.5161/day) = $1,096.77');
  assert.equal(r.effectiveDailyText, '$64.5159/day');
});

test('proration: 30-day basis, single partial month', () => {
  const r = computeProration(200000, '2026-01-15', '2026-02-01', '30');
  assert.equal(r.ok, true);
  assert.equal(r.basisName, '30-day month');
  assert.equal(r.totalCents, 113333);
  assert.equal(r.totalText, '$1,133.33');
  assert.ok(r.lines[0].formula.includes('÷ 30'));
  assert.equal(r.lines[0].dailyText, '$66.6667/day');
});

test('proration: 365-day basis, single partial month', () => {
  const r = computeProration(200000, '2026-01-15', '2026-02-01', '365');
  assert.equal(r.ok, true);
  assert.equal(r.basisName, 'Annualized 365-day');
  assert.equal(r.totalCents, 111781);
  assert.equal(r.totalText, '$1,117.81');
  assert.ok(r.lines[0].formula.includes('× 12 ÷ 365'));
  assert.equal(r.lines[0].dailyText, '$65.7534/day');
});

test('proration: multi-month actual-day basis (Jan 15 – Mar 10, 2026)', () => {
  const r = computeProration(200000, '2026-01-15', '2026-03-10', 'actual');
  assert.equal(r.ok, true);
  assert.equal(r.lines.length, 3);
  assert.equal(r.lines[0].amountCents, 109677, 'Jan');
  assert.equal(r.lines[1].amountCents, 200000, 'Feb full month');
  assert.equal(r.lines[1].fullMonth, true);
  assert.equal(r.lines[1].days, 28);
  assert.equal(r.lines[1].daysInMonth, 28);
  assert.equal(r.lines[2].amountCents, 58065, 'Mar 9 days');
  assert.equal(r.lines[2].days, 9);
  assert.equal(r.lines[2].daysInMonth, 31);
  assert.equal(r.totalCents, 367742);
  assert.equal(r.totalDays, 54);
  assert.equal(r.lines[0].monthLabel, 'January 2026');
  assert.equal(r.lines[1].monthLabel, 'February 2026');
  assert.equal(r.lines[2].monthLabel, 'March 2026');
  assert.equal(r.lines[0].rangeLabel, 'Jan 15, 2026 – Jan 31, 2026');
  assert.equal(r.lines[2].rangeLabel, 'Mar 1, 2026 – Mar 9, 2026');
});

test('proration: multi-month 30-day basis charges complete months at flat rent', () => {
  const r = computeProration(200000, '2026-01-15', '2026-03-10', '30');
  assert.equal(r.ok, true);
  assert.equal(r.lines.length, 3);
  assert.equal(r.lines[0].amountCents, 113333, 'Jan');
  assert.equal(r.lines[1].amountCents, 200000, 'Feb full at flat rent');
  assert.equal(r.lines[1].formula, 'Full month — flat monthly rent = $2,000.00');
  assert.equal(r.lines[2].amountCents, 60000, 'Mar');
  assert.equal(r.totalCents, 373333);
});

test('proration: multi-month 365-day basis charges complete months at flat rent', () => {
  const r = computeProration(200000, '2026-01-15', '2026-03-10', '365');
  assert.equal(r.ok, true);
  assert.equal(r.lines[1].amountCents, 200000, 'Feb full at flat rent');
  assert.equal(r.lines[0].amountCents, Math.round((200000 * 12 * 17) / 365 + 1e-9), 'Jan');
  assert.equal(r.lines[2].amountCents, Math.round((200000 * 12 * 9) / 365 + 1e-9), 'Mar');
  assert.equal(r.totalCents, 111781 + 200000 + 59178);
  assert.equal(r.totalDays, 54);
});

test('proration: leap-year February uses 29 days', () => {
  let r = computeProration(200000, '2028-02-01', '2028-03-01', 'actual');
  assert.equal(r.ok, true);
  assert.equal(r.totalCents, 200000);
  assert.equal(r.lines[0].daysInMonth, 29);
  assert.equal(r.lines[0].days, 29);
  assert.equal(r.lines[0].fullMonth, true);

  r = computeProration(200000, '2028-02-14', '2028-03-01', 'actual');
  assert.equal(r.lines[0].days, 16);
  assert.equal(r.lines[0].daysInMonth, 29);
  assert.equal(r.totalCents, Math.round((200000 * 16) / 29 + 1e-9));
  assert.equal(r.totalCents, 110345);

  // 2027 is not a leap year: Feb 14 – Mar 1 is 15 days out of 28.
  r = computeProration(200000, '2027-02-14', '2027-03-01', 'actual');
  assert.equal(r.lines[0].days, 15);
  assert.equal(r.lines[0].daysInMonth, 28);
  assert.equal(r.totalCents, Math.round((200000 * 15) / 28 + 1e-9));
});

test('proration: month-end boundaries charge the correct month', () => {
  let r = computeProration(200000, '2026-01-31', '2026-02-01', 'actual');
  assert.equal(r.totalDays, 1);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].monthLabel, 'January 2026');
  assert.equal(r.lines[0].daysInMonth, 31);
  assert.equal(r.totalCents, 6452); // 200000 / 31 = 6451.61

  r = computeProration(200000, '2026-01-31', '2026-02-01', '30');
  assert.equal(r.totalCents, 6667);

  r = computeProration(200000, '2026-01-31', '2026-02-01', '365');
  assert.equal(r.totalCents, 6575);

  r = computeProration(200000, '2026-02-28', '2026-03-01', 'actual');
  assert.equal(r.lines[0].daysInMonth, 28);
  assert.equal(r.totalCents, 7143); // 200000 / 28 = 7142.86

  r = computeProration(200000, '2028-02-29', '2028-03-01', 'actual');
  assert.equal(r.lines[0].daysInMonth, 29);
  assert.equal(r.totalCents, 6897); // 200000 / 29 = 6896.55
});

test('proration: Dec 31 → Jan 1 spans two months and the year boundary', () => {
  const r = computeProration(150000, '2026-12-31', '2027-01-01', 'actual');
  assert.equal(r.ok, true);
  assert.equal(r.totalDays, 1);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].monthLabel, 'December 2026');
  assert.equal(r.totalCents, Math.round(150000 / 31 + 1e-9));

  const two = computeProration(150000, '2026-12-30', '2027-01-02', 'actual');
  assert.equal(two.lines.length, 2);
  assert.equal(two.lines[0].monthLabel, 'December 2026');
  assert.equal(two.lines[0].days, 2);
  assert.equal(two.lines[1].monthLabel, 'January 2027');
  assert.equal(two.lines[1].days, 1);
  assert.equal(two.totalDays, 3);
});

test('proration: a full year equals 12 months of rent on every basis', () => {
  for (const basis of ['actual', '30', '365']) {
    const r = computeProration(200000, '2026-01-01', '2027-01-01', basis);
    assert.equal(r.ok, true, basis);
    assert.equal(r.lines.length, 12, basis);
    assert.equal(r.totalDays, 365, basis);
    assert.equal(r.totalCents, 2400000, `${basis} full year total`);
    assert.equal(r.totalText, '$24,000.00');
  }
  // Leap year has 366 days and still totals 12 months of rent.
  const leap = computeProration(200000, '2028-01-01', '2029-01-01', 'actual');
  assert.equal(leap.totalDays, 366);
  assert.equal(leap.totalCents, 2400000);
  assert.equal(leap.lines[1].days, 29);
});

test('proration: default basis is actual and an unknown basis falls back to actual', () => {
  const a = computeProration(200000, '2026-01-15', '2026-02-01');
  assert.equal(a.ok, true);
  assert.equal(a.basis, 'actual');
  assert.equal(a.totalCents, 109677);

  const b = computeProration(200000, '2026-01-15', '2026-02-01', 'weekly');
  assert.equal(b.ok, true);
  assert.equal(b.basis, 'actual');
  assert.equal(b.totalCents, 109677);
});

test('proration: rejects invalid inputs', () => {
  assert.equal(computeProration(200000, '2026-01-15', '2026-01-15', 'actual').ok, false, 'same day');
  assert.equal(computeProration(200000, '2026-02-10', '2026-02-01', 'actual').ok, false, 'reversed');
  assert.equal(computeProration(200000, '2026-02-30', '2026-03-05', 'actual').ok, false, 'invalid date');
  assert.equal(computeProration(200000, '2026-01-15', 'not-a-date', 'actual').ok, false, 'bad end date');
  assert.equal(computeProration(0, '2026-01-15', '2026-02-01', 'actual').ok, false, 'zero rent');
  assert.equal(computeProration(-5000, '2026-01-15', '2026-02-01', 'actual').ok, false, 'negative rent');
  assert.equal(computeProration(NaN, '2026-01-15', '2026-02-01', 'actual').ok, false, 'NaN rent');
  assert.equal(computeProration(Infinity, '2026-01-15', '2026-02-01', 'actual').ok, false, 'infinite rent');
  assert.equal(computeProration('2000', '2026-01-15', '2026-02-01', 'actual').ok, false, 'string rent');
  const same = computeProration(200000, '2026-01-15', '2026-01-15', 'actual');
  assert.equal(same.error, 'The move-out date must be after the move-in date.');
  const bad = computeProration(200000, '2026-02-30', '2026-03-05', 'actual');
  assert.equal(bad.error, 'Enter valid move-in and move-out dates.');
});

test('proration: rejects ranges longer than 10 years (3660 days allowed, 3661 rejected)', () => {
  const start = parseISODate('2026-01-01');
  const okEnd = isoFromMs(start + MAX_RANGE_DAYS * DAY_MS);
  const badEnd = isoFromMs(start + (MAX_RANGE_DAYS + 1) * DAY_MS);
  assert.equal(computeProration(200000, '2026-01-01', okEnd, '30').ok, true);
  const tooLong = computeProration(200000, '2026-01-01', badEnd, '30');
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.error, 'Please choose a range of 10 years or less.');
});

test('proration: rounds fractional cents consistently', () => {
  const r = computeProration(1, '2026-01-01', '2026-01-02', 'actual');
  assert.equal(r.totalCents, 0); // 1/31 = 0.032 → 0
  const s = computeProration(100, '2026-01-01', '2026-01-02', 'actual');
  assert.equal(s.totalCents, 3); // 100/31 = 3.23 → 3
  const t = computeProration(999, '2026-01-01', '2026-01-02', '30');
  assert.equal(t.totalCents, 33); // 999/30 = 33.3 → 33
  const u = computeProration(10000, '2026-01-01', '2026-01-03', '30');
  assert.equal(u.totalCents, 667); // 666.67 → 667
});

test('proration copy text is complete and readable', () => {
  const r = computeProration(200000, '2026-01-15', '2026-02-01', 'actual');
  const txt = prorationCopyText(r);
  assert.ok(txt.includes('Prorated rent — Actual days in the month'));
  assert.ok(txt.includes('Monthly rent: $2,000.00'));
  assert.ok(txt.includes('Occupancy: Jan 15, 2026 → Feb 1, 2026 (move-out date not charged) = 17 days'));
  assert.ok(txt.includes('• January 2026 (Jan 15, 2026 – Jan 31, 2026): 17 days × ($2,000.00 ÷ 31 = $64.5161/day) = $1,096.77'));
  assert.ok(txt.includes('Total prorated rent: $1,096.77'));
  assert.ok(txt.includes('Effective daily cost: $64.5159/day'));
  const multi = prorationCopyText(computeProration(200000, '2026-01-15', '2026-03-10', 'actual'));
  assert.equal(multi.split('• ').length, 4, 'three bullet lines');
});

/* ================================================================== *
 * 2. Late fee estimator
 * ================================================================== */

test('late fee: percentage rule with a grace period', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000);
  assert.equal(f.ok, true);
  assert.equal(f.status, 'charged');
  assert.equal(f.rule, 'percent');
  assert.equal(f.ruleName, 'Percentage of monthly rent');
  assert.equal(f.daysLate, 7);
  assert.equal(f.chargeableDays, 4);
  assert.equal(f.graceDays, 3);
  assert.equal(f.feeCents, 10000);
  assert.equal(f.feeText, '$100.00');
  assert.equal(f.totalCents, 210000);
  assert.equal(f.totalText, '$2,100.00');
  assert.equal(f.capCents, null);
  assert.equal(f.capped, false);
  assert.equal(f.dueText, 'Mar 1, 2026');
  assert.equal(f.paidText, 'Mar 8, 2026');
  assert.ok(f.lines.includes('Days late: 7 (payment received Mar 8, 2026; due Mar 1, 2026)'));
  assert.ok(f.lines.includes('Grace period: 3 days → chargeable days = 7 − 3 = 4'));
  assert.ok(f.lines.includes('Fee: 5% × $2,000.00 = $100.00'));
  assert.ok(f.lines.includes('Total due: $2,000.00 rent + $100.00 late fee = $2,100.00'));
});

test('late fee: fixed, daily and percent rules agree with hand calculations', () => {
  const fixed = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'fixed', 5000, 5, 1000);
  assert.equal(fixed.feeCents, 5000);
  assert.equal(fixed.totalCents, 205000);
  assert.equal(fixed.ruleName, 'Fixed flat fee');

  const daily = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'daily', 5000, 5, 1000);
  assert.equal(daily.feeCents, 8000, '$50 first day + $10 × 3 more days');
  assert.equal(daily.totalCents, 208000);
  assert.equal(daily.ruleName, 'First day + daily increase');
  assert.ok(daily.lines.some((l) => l.includes('$50.00 (first chargeable day) + $10.00 × 3 additional days = $80.00')));

  const percent = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000);
  assert.equal(percent.feeCents, 10000);
});

test('late fee: daily rule without grace charges every extra day', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-03-08', 0, 'daily', 5000, 5, 1000);
  assert.equal(f.daysLate, 7);
  assert.equal(f.chargeableDays, 7);
  assert.equal(f.feeCents, 11000, '$50 + $10 × 6');
  assert.equal(f.totalCents, 211000);
});

test('late fee: one chargeable day on the daily rule charges only the first-day fee', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-03-02', 0, 'daily', 5000, 0, 1000);
  assert.equal(f.chargeableDays, 1);
  assert.equal(f.feeCents, 5000);
  assert.ok(f.lines.some((l) => l.includes('× 0 additional days')));
});

test('late fee: payment on the due date is on time and fee-free', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-03-01', 3, 'percent', 5000, 5, 1000);
  assert.equal(f.ok, true);
  assert.equal(f.status, 'on-time');
  assert.equal(f.daysLate, 0);
  assert.equal(f.chargeableDays, 0);
  assert.equal(f.feeCents, 0);
  assert.equal(f.totalCents, 200000);
  assert.equal(f.lines.length, 2);
  assert.ok(f.lines[0].includes('on or before the due date'));
});

test('late fee: payment before the due date is on time', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-02-25', 0, 'fixed', 5000, 5, 1000);
  assert.equal(f.status, 'on-time');
  assert.equal(f.daysLate, 0);
  assert.equal(f.feeCents, 0);
});

test('late fee: payment within the grace period is not charged', () => {
  const f = computeLateFee(200000, '2026-03-01', '2026-03-04', 3, 'percent', 5000, 5, 1000);
  assert.equal(f.ok, true);
  assert.equal(f.status, 'in-grace');
  assert.equal(f.daysLate, 3);
  assert.equal(f.chargeableDays, 0);
  assert.equal(f.feeCents, 0);
  assert.equal(f.totalCents, 200000);
  assert.ok(f.lines.includes('Within the grace period — no late fee.'));

  // One day past the grace period is charged.
  const g = computeLateFee(200000, '2026-03-01', '2026-03-05', 3, 'percent', 5000, 5, 1000);
  assert.equal(g.status, 'charged');
  assert.equal(g.chargeableDays, 1);
  assert.equal(g.feeCents, 10000);
});

test('late fee: whole-month lateness and month boundaries count calendar days', () => {
  const a = computeLateFee(200000, '2026-03-01', '2026-04-01', 0, 'percent', 5000, 5, 1000);
  assert.equal(a.daysLate, 31);
  assert.equal(a.chargeableDays, 31);
  assert.equal(a.feeCents, 10000, 'percentage fee is charged once regardless of days');

  const b = computeLateFee(200000, '2026-01-31', '2026-03-01', 0, 'percent', 5000, 5, 1000);
  assert.equal(b.daysLate, 29);
  assert.equal(b.paidText, 'Mar 1, 2026');

  const c = computeLateFee(200000, '2028-02-28', '2028-03-01', 0, 'percent', 5000, 5, 1000);
  assert.equal(c.daysLate, 2, 'leap day 2028-02-29 counts');
});

test('late fee: grace period normalization (negative, fractional, missing)', () => {
  const neg = computeLateFee(200000, '2026-03-01', '2026-03-04', -5, 'percent', 5000, 5, 1000);
  assert.equal(neg.graceDays, 0);
  assert.equal(neg.chargeableDays, 3);
  assert.equal(neg.status, 'charged');

  const frac = computeLateFee(200000, '2026-03-01', '2026-03-04', 2.9, 'percent', 5000, 5, 1000);
  assert.equal(frac.graceDays, 2);
  assert.equal(frac.chargeableDays, 1);

  const missing = computeLateFee(200000, '2026-03-01', '2026-03-04', NaN, 'percent', 5000, 5, 1000);
  assert.equal(missing.graceDays, 0);
  assert.equal(missing.status, 'charged');

  const one = computeLateFee(200000, '2026-03-01', '2026-03-04', 1, 'percent', 5000, 5, 1000);
  assert.ok(one.lines.includes('Grace period: 1 day → chargeable days = 3 − 1 = 2'), 'singular "day"');
});

test('late fee: optional cap limits the fee (percent, fixed and daily)', () => {
  const p = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, 5000);
  assert.equal(p.feeCents, 5000);
  assert.equal(p.capCents, 5000);
  assert.equal(p.capped, true);
  assert.equal(p.totalCents, 205000);
  assert.ok(p.lines.some((l) => l.includes('Capped at $50.00 (calculated fee was $100.00).')));

  const f = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'fixed', 5000, 5, 1000, 2500);
  assert.equal(f.feeCents, 2500);
  assert.equal(f.capped, true);

  const d = computeLateFee(200000, '2026-03-01', '2026-03-08', 0, 'daily', 5000, 5, 1000, 8000);
  assert.equal(d.feeCents, 8000, '$110 raw fee capped at $80');
  assert.equal(d.capped, true);

  const under = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, 20000);
  assert.equal(under.feeCents, 10000);
  assert.equal(under.capped, false);
  assert.equal(under.capCents, 20000);

  const zero = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'fixed', 5000, 5, 1000, 0);
  assert.equal(zero.feeCents, 0);
  assert.equal(zero.capped, true);
  assert.equal(zero.status, 'charged');
  assert.equal(zero.totalCents, 200000);

  const fracCap = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, 5050.9);
  assert.equal(fracCap.capCents, 5050);
  assert.equal(fracCap.feeCents, 5050);
});

test('late fee: a cap never applies to an on-time or in-grace payment', () => {
  const onTime = computeLateFee(200000, '2026-03-01', '2026-03-01', 3, 'percent', 5000, 5, 1000, 0);
  assert.equal(onTime.status, 'on-time');
  assert.equal(onTime.capped, false);
  assert.equal(onTime.feeCents, 0);
  const inGrace = computeLateFee(200000, '2026-03-01', '2026-03-03', 3, 'percent', 5000, 5, 1000, 0);
  assert.equal(inGrace.status, 'in-grace');
  assert.equal(inGrace.capped, false);
});

test('late fee: invalid cap values are ignored (uncapped)', () => {
  for (const bad of [null, undefined, NaN, Infinity, -1, '100']) {
    const f = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, bad);
    assert.equal(f.capCents, null, String(bad));
    assert.equal(f.capped, false, String(bad));
    assert.equal(f.feeCents, 10000, String(bad));
  }
});

test('late fee: unknown rules fall back to fixed; negative inputs become zero', () => {
  const unknown = computeLateFee(200000, '2026-03-01', '2026-03-08', 0, 'flat', 5000, 5, 1000);
  assert.equal(unknown.rule, 'fixed');
  assert.equal(unknown.feeCents, 5000);

  const negatives = computeLateFee(200000, '2026-03-01', '2026-03-08', 0, 'daily', -100, -5, -1);
  assert.equal(negatives.feeCents, 0);
  assert.equal(negatives.totalCents, 200000);

  const negPct = computeLateFee(200000, '2026-03-01', '2026-03-08', 0, 'percent', 5000, -5, 1000);
  assert.equal(negPct.feeCents, 0);
});

test('late fee: percent rounding is to the nearest cent', () => {
  const f = computeLateFee(199999, '2026-03-01', '2026-03-08', 0, 'percent', 0, 5, 0);
  assert.equal(f.feeCents, 10000); // 9999.95 → 10000
  const g = computeLateFee(123456, '2026-03-01', '2026-03-02', 0, 'percent', 0, 4.5, 0);
  assert.equal(g.feeCents, 5556); // 5555.52 → 5556
});

test('late fee: rejects invalid inputs', () => {
  assert.equal(computeLateFee(NaN, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000).ok, false);
  assert.equal(computeLateFee(0, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000).ok, false);
  assert.equal(computeLateFee(200000, 'bad', '2026-03-08', 3, 'percent', 5000, 5, 1000).ok, false);
  assert.equal(computeLateFee(200000, '2026-03-01', '2026-02-30', 3, 'percent', 5000, 5, 1000).ok, false);
  assert.equal(computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000).ok, true);
});

test('late fee copy text lists the rule, fee and total', () => {
  const res = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000);
  const txt = lateFeeCopyText(res);
  assert.ok(txt.includes('Late fee estimate — Percentage of monthly rent'));
  assert.ok(txt.includes('Monthly rent: $2,000.00'));
  assert.ok(txt.includes('Due date: Mar 1, 2026 · Payment received: Mar 8, 2026'));
  assert.ok(txt.includes('Late fee: $100.00'));
  assert.ok(txt.includes('Total due (rent + fee): $2,100.00'));
  assert.ok(txt.includes('not legal advice'));
  const capped = lateFeeCopyText(computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, 5000));
  assert.ok(capped.includes('Capped at $50.00'));
});

/* ================================================================== *
 * 3. Security deposit return deadlines
 * ================================================================== */

test('deposit deadlines: calendar-day states count from the move-out date', () => {
  const start = '2026-12-15';
  const startMs = parseISODate(start);
  const sample = {
    AL: '2027-02-13', CT: '2027-01-05', DC: '2027-01-29', DE: '2027-01-04', HI: '2026-12-29',
    MT: '2026-12-25', OR: '2027-01-15', RI: '2027-01-04', VA: '2027-01-29', WV: '2027-02-13',
    CA: '2027-01-05', TX: '2027-01-14', NY: '2026-12-29', FL: '2026-12-30'
  };
  for (const code of CALENDAR_STATES) {
    const info = STATE_INFO[code];
    const d = computeDepositDeadline(code, start);
    assert.equal(d.ok, true, code);
    assert.equal(d.kind, 'calendar', `${code} kind`);
    assert.equal(d.days, info.days, `${code} days`);
    assert.equal(d.primaryISO, isoFromMs(startMs + info.days * DAY_MS), `${code} primary deadline`);
    assert.equal(d.primaryShort, fmtDateShort(d.primaryMs), `${code} primaryShort`);
    assert.equal(d.primaryLong, fmtDateLong(d.primaryMs), `${code} primaryLong`);
    assert.equal(d.startShort, 'Dec 15, 2026');
    assert.equal(d.code, code);
    assert.equal(d.cite, STATE_INFO[code].cite);
    assert.equal(d.url, STATE_INFO[code].url);
    assert.equal(d.spanDays, info.days);
    assert.equal(d.skippedDays, 0);
    assert.ok(d.primaryMs > d.startMs);
    if (sample[code]) assert.equal(d.primaryISO, sample[code], `${code} sample date`);
  }
});

test('deposit deadlines: additional deadlines (2026 amendments included)', () => {
  const start = '2026-12-15';
  const expectExtra = (code, days, iso) => {
    const d = computeDepositDeadline(code, start);
    assert.equal(d.extras.length, 1, `${code} extras length`);
    assert.equal(d.extras[0].days, days, `${code} extra days`);
    assert.equal(d.extras[0].dateISO, iso, `${code} extra date`);
    assert.ok(d.extras[0].label.length > 10, `${code} extra label`);
    assert.ok(d.extras[0].dateMs > d.primaryMs, `${code} extra after primary`);
  };
  expectExtra('AK', 30, '2027-01-14');
  expectExtra('CO', 60, '2027-02-13');
  expectExtra('DC', 75, '2027-02-28');
  expectExtra('FL', 30, '2027-01-14');
  expectExtra('ID', 30, '2027-01-14');
  expectExtra('IL', 45, '2027-01-29');
  expectExtra('LA', 45, '2027-01-29');
  expectExtra('MI', 45, '2027-01-29');
  expectExtra('MT', 30, '2027-01-14');
  expectExtra('NC', 60, '2027-02-13');
  expectExtra('SD', 45, '2027-01-29');
  expectExtra('VT', 60, '2027-02-13');
  expectExtra('WV', 75, '2027-02-28');
  expectExtra('WY', 60, '2027-02-13');

  const withExtras = STATE_DATA.filter((s) => s.additional_deadlines.length > 0).map((s) => s.code).sort();
  assert.deepEqual(withExtras, ['AK', 'CO', 'DC', 'FL', 'ID', 'IL', 'LA', 'MI', 'MT', 'NC', 'SD', 'VT', 'WV', 'WY']);
  for (const s of STATE_DATA) {
    if (s.additional_deadlines.length === 0) {
      assert.equal(computeDepositDeadline(s.code, start).extras.length, 0, `${s.code} has no extra deadlines`);
    }
  }
  // Florida's 30-day notice-of-intent label still carries its wording.
  assert.ok(computeDepositDeadline('FL', start).extras[0].label.includes('notice of intent'));
});

test('deposit deadlines: Kentucky and Tennessee report no fixed statutory deadline', () => {
  for (const code of NO_FIXED_STATES) {
    const info = STATE_INFO[code];
    assert.equal(info.kind, 'no-fixed', `${code} kind`);
    assert.equal(info.days, null, `${code} days null`);
    const d = computeDepositDeadline(code, '2026-12-15');
    assert.equal(d.ok, true, code);
    assert.equal(d.kind, 'no-fixed', `${code} result kind`);
    assert.equal(d.days, null, `${code} result days`);
    assert.equal(d.primaryMs, null, `${code} primaryMs`);
    assert.equal(d.primaryISO, null, `${code} primaryISO`);
    assert.equal(d.primaryShort, null, `${code} primaryShort`);
    assert.equal(d.primaryLong, 'No fixed statutory deadline');
    assert.equal(d.spanDays, null);
    assert.equal(d.skippedDays, 0);
    assert.deepEqual(d.extras, []);
    assert.equal(d.startISO === undefined, true);
    assert.equal(d.startShort, 'Dec 15, 2026');
    assert.equal(d.deadlineText, info.deadlineText);
    assert.equal(d.cite, info.cite);
    assert.equal(d.url, info.url);
    assert.equal(d.conditions, info.conditions);
    const txt = depositCopyText(d);
    assert.ok(txt.includes('no fixed statutory deadline'), `${code} copy text`);
    assert.ok(txt.includes(info.cite), `${code} copy citation`);
  }
});

test('deposit deadlines: every state matches its dataset entry and produces valid extras', () => {
  for (const code of EXPECTED_STATES) {
    const d = computeDepositDeadline(code, '2026-12-15');
    const info = STATE_INFO[code];
    assert.equal(d.ok, true, code);
    assert.equal(d.name, info.name);
    assert.equal(d.deadlineText, info.deadlineText);
    assert.equal(d.cite, info.cite);
    assert.equal(d.url, info.url);
    assert.deepEqual(d.conditions, info.conditions);
    if (info.kind === 'no-fixed') {
      assert.equal(d.primaryISO, null, `${code} no fixed deadline`);
      continue;
    }
    assert.match(d.primaryISO, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(d.primaryShort, /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    assert.match(d.primaryLong, /^[A-Z][a-z]+day, [A-Z][a-z]+ \d{1,2}, \d{4}$/);
    assert.equal(d.spanDays, Math.round((d.primaryMs - d.startMs) / DAY_MS));
    assert.equal(d.primaryISO, isoFromMs(d.primaryMs));
    assert.equal(d.primaryShort, fmtDateShort(d.primaryMs));
    assert.equal(d.primaryLong, fmtDateLong(d.primaryMs));
    for (const ex of d.extras) {
      assert.match(ex.dateISO, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(ex.dateMs > d.startMs, `${code} extra in the future`);
      assert.ok(ex.dateMs > d.primaryMs, `${code} extra later than primary`);
      assert.equal(ex.dateISO, isoFromMs(ex.dateMs));
      assert.ok(ex.label.length > 10);
    }
  }
});

test('deposit deadlines: Arizona counts 14 eligible weekdays, skipping weekends and holidays', () => {
  // 2026-12-15 is a Tuesday. Count 14 eligible weekdays from Dec 16:
  // Dec 16-18 (3), 21-24 (7), Dec 25 Christmas skipped, 28-31 (11),
  // Jan 1 skipped, Jan 4 (12), Jan 5 (13), Jan 6 (14) → 2027-01-06.
  // Skipped days: Dec 19, 20, 25, 26, 27, Jan 1, 2, 3 = 8.
  let d = computeDepositDeadline('AZ', '2026-12-15');
  assert.equal(d.ok, true);
  assert.equal(d.primaryISO, '2027-01-06');
  assert.equal(d.skippedDays, 8);
  assert.equal(d.spanDays, 22);
  assert.equal(d.spanDays, d.days + d.skippedDays);
  assert.equal(d.kind, 'az-workdays');
  assert.notEqual(new Date(d.primaryMs).getUTCDay(), 0);
  assert.notEqual(new Date(d.primaryMs).getUTCDay(), 6);

  // 2026-06-01 (Mon) + 14 eligible weekdays: Jun 2-5 (4), 8-12 (9), 15-18 (13),
  // Juneteenth (Jun 19, Fri) skipped, Jun 22 (14) → 2026-06-22.
  d = computeDepositDeadline('AZ', '2026-06-01');
  assert.equal(d.primaryISO, '2026-06-22');
  assert.equal(d.skippedDays, 7, 'Jun 6,7,13,14,19,20,21');

  // Independence Day 2027 falls on Sunday, observed Monday July 5.
  d = computeDepositDeadline('AZ', '2027-07-01');
  assert.equal(d.primaryISO, '2027-07-22');
  assert.equal(d.skippedDays, 7);
  assert.equal(d.spanDays, 21);

  // Starting on a weekend skips that weekend before counting day 1.
  d = computeDepositDeadline('AZ', '2026-12-19');
  assert.equal(d.ok, true);
  assert.equal(d.spanDays, d.days + d.skippedDays);
  assert.ok(d.skippedDays >= 8);
});

test('deposit deadlines: Arizona holiday set covers observed fixed and moving holidays', () => {
  // New Year's Day 2028 is a Saturday, observed Friday 2027-12-31.
  const start = parseISODate('2027-12-27');
  const az = addAzDays(start, 5);
  // Eligible: Dec 28, 29, 30 (3), Dec 31 observed New Year's (skip), Jan 3 (4), Jan 4 (5)
  assert.equal(isoFromMs(az.dateMs), '2028-01-04');
  assert.equal(az.skipped, 3); // Dec 31 holiday, Jan 1 Sat, Jan 2 Sun

  // A plain mid-week start without holidays nearby: 5 eligible weekdays.
  const plain = addAzDays(parseISODate('2026-03-02'), 5); // Monday
  assert.equal(isoFromMs(plain.dateMs), '2026-03-09');
  assert.equal(plain.skipped, 2, 'Mar 7-8 weekend');
});

test('deposit deadlines: leap year and year-end boundary dates', () => {
  let d = computeDepositDeadline('CA', '2028-02-10');
  assert.equal(d.primaryISO, '2028-03-02', '21 days across Feb 29, 2028');
  d = computeDepositDeadline('NY', '2026-12-25');
  assert.equal(d.primaryISO, '2027-01-08', '14 days across the year boundary');
  d = computeDepositDeadline('CA', '2027-01-01');
  assert.equal(d.primaryISO, '2027-01-22');
  d = computeDepositDeadline('TX', '2028-02-01');
  assert.equal(d.primaryISO, '2028-03-02', '30 days from Feb 1 in a leap year');
  d = computeDepositDeadline('FL', '2027-02-01');
  assert.equal(d.primaryISO, '2027-02-16', '15 days in a 28-day February');
});

test('deposit deadlines: every state computes valid future dates across sample dates', () => {
  for (const code of STATE_CODES) {
    for (const iso of ['2026-01-01', '2026-02-28', '2026-12-15', '2027-07-03', '2027-12-31', '2028-02-29']) {
      const d = computeDepositDeadline(code, iso);
      assert.equal(d.ok, true, `${code} ${iso}`);
      if (d.kind === 'no-fixed') {
        assert.equal(d.primaryISO, null, `${code} ${iso} no fixed deadline`);
        continue;
      }
      assert.match(d.primaryISO, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(d.primaryMs > d.startMs, `${code} ${iso} deadline is in the future`);
      assert.ok(d.spanDays >= d.days, `${code} ${iso} span covers the required days`);
    }
  }
});

test('deposit deadlines: state codes are accepted case-insensitively', () => {
  assert.equal(computeDepositDeadline('ca', '2026-12-15').primaryISO, '2027-01-05');
  assert.equal(computeDepositDeadline(' ca ', '2026-12-15').code, 'CA');
  assert.equal(computeDepositDeadline('az', '2026-12-15').primaryISO, '2027-01-06');
});

test('deposit deadlines: unknown state or invalid date is rejected', () => {
  assert.equal(computeDepositDeadline('ZZ', '2026-12-15').ok, false);
  assert.equal(computeDepositDeadline('California', '2026-12-15').ok, false);
  assert.equal(computeDepositDeadline('', '2026-12-15').ok, false);
  assert.equal(computeDepositDeadline('CA', '2026-13-01').ok, false);
  assert.equal(computeDepositDeadline('CA', '2026-02-30').ok, false);
  assert.equal(computeDepositDeadline('CA', 'bad').ok, false);
  assert.equal(computeDepositDeadline('CA', '2026-13-01').error, 'Enter a valid move-out date.');
  assert.equal(computeDepositDeadline('ZZ', '2026-12-15').error, 'Choose a state from the list.');
});

test('deposit copy text includes dates, statute, source link and review date', () => {
  const d = computeDepositDeadline('CA', '2026-12-15');
  const txt = depositCopyText(d);
  assert.ok(txt.includes('California security deposit return deadline'));
  assert.ok(txt.includes('Keys returned / move-out date: Dec 15, 2026'));
  assert.ok(txt.includes('Deadline: Tuesday, January 5, 2027 (21 calendar days)'));
  assert.ok(txt.includes('Statute: Cal. Civ. Code § 1950.5 — https://leginfo.legislature.ca.gov/'));
  assert.ok(txt.includes('Reviewed 2026-12-25.'));
  assert.ok(txt.includes('General information, not legal advice.'));

  const fl = depositCopyText(computeDepositDeadline('FL', '2026-12-15'));
  assert.ok(fl.includes('Deadline to send notice of intent to impose a claim (if withholding): Thursday, January 14, 2027'));

  const az = depositCopyText(computeDepositDeadline('AZ', '2026-12-15'));
  assert.ok(az.includes('Calendar span: 22 days (8 weekend/holiday days skipped)'));
});

test('findStateByQuery resolves codes, names and combined queries', () => {
  assert.equal(findStateByQuery('CA'), 'CA');
  assert.equal(findStateByQuery('ca'), 'CA');
  assert.equal(findStateByQuery('  ca  '), 'CA');
  assert.equal(findStateByQuery('california'), 'CA');
  assert.equal(findStateByQuery('California'), 'CA');
  assert.equal(findStateByQuery('california ca'), 'CA');
  assert.equal(findStateByQuery('New York'), 'NY');
  assert.equal(findStateByQuery('new york ny'), 'NY');
  assert.equal(findStateByQuery('North Carolina'), 'NC');
  assert.equal(findStateByQuery('district-of-columbia'), 'DC');
  assert.equal(findStateByQuery('district of columbia'), 'DC');
  assert.equal(findStateByQuery('District of Columbia DC'), 'DC');
  assert.equal(findStateByQuery('new-hampshire'), 'NH');
  assert.equal(findStateByQuery('Kentucky'), 'KY');
  assert.equal(findStateByQuery('tennessee'), 'TN');
  assert.equal(findStateByQuery('ZZ'), null);
  assert.equal(findStateByQuery(''), null);
  assert.equal(findStateByQuery(null), null);
  assert.equal(findStateByQuery(undefined), null);
});

/* ================================================================== *
 * The standalone page (index.html) stays in sync with this module
 * ================================================================== */

test('index.html inline engine exposes the same functions', () => {
  const { api } = loadInlineEngine();
  for (const fn of [
    'parseISODate',
    'isoFromMs',
    'fmtMoney',
    'computeProration',
    'prorationCopyText',
    'computeLateFee',
    'lateFeeCopyText',
    'computeDepositDeadline',
    'depositCopyText',
    'findStateByQuery',
    'addAzDays'
  ]) {
    assert.equal(typeof api[fn], 'function', fn);
  }
  assert.equal(typeof api.STATE_INFO, 'object');
});

test('index.html state data matches the JSON dataset exactly', () => {
  const { api } = loadInlineEngine();
  assert.deepEqual(Object.keys(api.STATE_INFO).sort(), EXPECTED_STATES.slice().sort());
  for (const code of EXPECTED_STATES) {
    const inline = api.STATE_INFO[code];
    const ours = STATE_INFO[code];
    assert.equal(inline.name, ours.name, `${code} name`);
    assert.equal(inline.slug, ours.slug, `${code} slug`);
    assert.equal(inline.days, ours.days, `${code} days`);
    assert.equal(inline.kind, ours.kind, `${code} kind`);
    assert.equal(inline.deadlineText, ours.deadlineText, `${code} deadlineText`);
    assert.equal(inline.short, ours.short, `${code} short`);
    assert.equal(inline.cite, ours.cite, `${code} cite`);
    assert.equal(inline.url, ours.url, `${code} url`);
    assert.deepEqual(plain(inline.conditions), [...ours.conditions], `${code} conditions`);
    assert.deepEqual(
      plain(inline.extras.map((e) => ({ days: e.days, kind: e.kind, label: e.label }))),
      ours.extras.map((e) => ({ days: e.days, kind: e.kind, label: e.label })),
      `${code} extras`
    );
  }
});

test('index.html inline engine gives identical results to src/calculators.js', () => {
  const { api } = loadInlineEngine();

  const prorationCases = [
    [200000, '2026-01-15', '2026-02-01'],
    [200000, '2028-02-14', '2028-03-01'],
    [250000, '2026-04-10', '2026-06-03'],
    [99999, '2026-12-31', '2027-01-02'],
    [123456, '2027-01-31', '2027-02-01'],
    [300000, '2026-01-01', '2027-01-01']
  ];
  for (const [rent, start, end] of prorationCases) {
    for (const basis of ['actual', '30', '365']) {
      const a = api.computeProration(rent, start, end, basis);
      const b = computeProration(rent, start, end, basis);
      assert.deepEqual(plain(a), b, `proration ${rent} ${start} ${end} ${basis}`);
    }
  }

  const lateCases = [
    [200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000],
    [200000, '2026-03-01', '2026-03-08', 3, 'fixed', 5000, 5, 1000],
    [200000, '2026-03-01', '2026-03-08', 0, 'daily', 5000, 5, 1000],
    [200000, '2026-03-01', '2026-03-01', 3, 'percent', 5000, 5, 1000],
    [200000, '2026-03-01', '2026-03-04', 3, 'percent', 5000, 5, 1000],
    [200000, '2026-01-31', '2026-03-01', 0, 'percent', 5000, 5, 1000],
    [0, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000],
    [200000, 'bad', '2026-03-08', 3, 'percent', 5000, 5, 1000]
  ];
  for (const args of lateCases) {
    const a = api.computeLateFee(...args);
    const b = computeLateFee(...args);
    if (a.ok && b.ok) {
      for (const key of ['feeCents', 'totalCents', 'daysLate', 'chargeableDays', 'status', 'rule', 'ruleName', 'lines', 'feeText', 'totalText', 'dueText', 'paidText', 'graceDays']) {
        assert.deepEqual(b[key], plain(a[key]), `late fee ${args.join(',')} ${key}`);
      }
      assert.equal(b.capCents, null);
      assert.equal(b.capped, false);
    } else {
      assert.equal(b.ok, a.ok);
      assert.equal(b.error, a.error);
    }
  }

  for (const code of EXPECTED_STATES) {
    for (const iso of ['2026-06-01', '2026-12-15', '2028-02-29', '2027-07-01']) {
      const a = api.computeDepositDeadline(code, iso);
      const b = computeDepositDeadline(code, iso);
      assert.deepEqual(b, plain(a), `deposit ${code} ${iso}`);
    }
  }
  assert.deepEqual(computeDepositDeadline('zz', '2026-12-15'), { ok: false, error: 'Choose a state from the list.' });
});

test('index.html summary table matches the JSON dataset (51 rows, state page links, citations and source links)', () => {
  const htmlPath = fileURLToPath(new URL('../index.html', import.meta.url));
  const html = fs.readFileSync(htmlPath, 'utf8');
  const rowRe = /<tr><th scope="row"><a href="([^"]+)">([^<]+)<\/a><\/th><td class="days-cell">([^<]+)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g;
  const rows = [...html.matchAll(rowRe)];
  assert.equal(rows.length, 51, 'table has 51 state rows');

  const decode = (s) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"');

  const seen = new Set();
  rows.forEach((m, i) => {
    const href = decode(m[1]);
    const label = decode(m[2]);
    const codeMatch = label.match(/\(([A-Z]{2})\)$/);
    assert.ok(codeMatch, `row ${i + 1} label carries a state code: ${label}`);
    const s = STATE_DATA.find((x) => x.code === codeMatch[1]);
    assert.ok(s, `row ${i + 1} code is in the dataset`);
    seen.add(s.code);
    assert.equal(label, `${s.state} (${s.code})`, `row ${i + 1} state label`);
    assert.equal(href, `https://calc.lxp4.dpdns.org/deposit/${s.slug}`, `${s.code} links to its state guide`);
    assert.equal(decode(m[4]), s.summary, `${s.code} summary`);
    if (s.counting === 'no_fixed_deadline') {
      assert.match(decode(m[3]), /No fixed deadline/, `${s.code} days cell says no fixed deadline`);
    } else {
      assert.match(decode(m[3]), new RegExp(`${s.days} days?`), `${s.code} days column mentions ${s.days}`);
    }
    const statuteCell = m[5];
    const firstLink = statuteCell.match(/<a href="([^"]+)"/);
    assert.ok(firstLink, `${s.code} statute cell has a link`);
    assert.equal(decode(firstLink[1]), s.source_url, `${s.code} source link`);
    const rowCite = decode(statuteCell.replace(/<[^>]+>/g, '')).trim();
    assert.equal(rowCite, s.citation, `${s.code} row citation`);
  });
  assert.equal(seen.size, 51, 'every jurisdiction appears once in the table');

  const names = rows.map((m) => decode(m[2]).replace(/ \([A-Z]{2}\)$/, ''));
  const sorted = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  assert.deepEqual(names, sorted, 'table rows are sorted by state name');
});

test('index.html is a self-contained, zero-dependency page with accessible structure', () => {
  const htmlPath = fileURLToPath(new URL('../index.html', import.meta.url));
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(html.includes('<html lang="en">'));
  assert.equal((html.match(/<button[^>]*role="tab"/g) || []).length, 3, 'three calculator tabs');
  assert.equal((html.match(/<section[^>]*role="tabpanel"/g) || []).length, 3, 'three panels');
  assert.equal((html.match(/aria-live="polite"/g) || []).length >= 3, true, 'live regions for results');
  assert.ok(html.includes('class="skip-link"'), 'skip link');
  assert.ok((html.match(/<label\b/g) || []).length >= 10, 'form labels');
  assert.ok(!/<script[^>]+\bsrc=/.test(html), 'no external scripts');
  assert.ok(!/<link[^>]+rel="stylesheet"/.test(html), 'no external stylesheets');
  assert.ok(!/<script[^>]+src=["']https?:/.test(html), 'no remote script URLs');
  assert.ok(html.includes('not legal advice'), 'legal disclaimer present');
  assert.ok(html.includes('nylstudio.gumroad.com'), 'affiliation link disclosed in the page footer');
  assert.ok(html.includes('50 states + D.C.'), 'page copy reflects the 51-jurisdiction coverage');
  assert.equal((html.match(/<option value="[A-Z]{2}"/g) || []).length, 51, 'state dropdown has 51 options');
});

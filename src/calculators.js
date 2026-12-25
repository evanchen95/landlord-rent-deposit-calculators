/**
 * Landlord Rent & Deposit Calculators — pure calculation engine.
 *
 * Zero runtime dependencies. Works in Node.js (>= 20.10) and modern browsers
 * that support JSON module imports. All money values are integer cents.
 *
 * @module calculators
 */

import dataset from '../data/security-deposit-deadlines.json' with { type: 'json' };

/** @typedef {'actual' | '30' | '365'} ProrationBasis */
/** @typedef {'fixed' | 'percent' | 'daily'} LateFeeRule */
/** @typedef {'calendar' | 'az-workdays' | 'no-fixed'} DeadlineKind */

/**
 * @typedef {object} ProrationLine
 * @property {string} monthLabel   e.g. "January 2026"
 * @property {string} rangeLabel   e.g. "Jan 15, 2026 – Jan 31, 2026"
 * @property {number} days         Charged days in this month segment
 * @property {number} daysInMonth  Days in that calendar month (28–31)
 * @property {number} amountCents  Rounded charge for the segment, in cents
 * @property {string} amountText   Formatted amount, e.g. "$1,096.77"
 * @property {string} formula      Human-readable formula with the numbers
 * @property {string} dailyText    Daily rate used, e.g. "$64.5161/day" or "—"
 * @property {boolean} fullMonth   True when the segment is a whole month
 */

/**
 * @typedef {object} ProrationResult
 * @property {true} ok
 * @property {ProrationBasis} basis
 * @property {string} basisName
 * @property {number} rentCents
 * @property {number} totalCents
 * @property {string} totalText
 * @property {number} totalDays
 * @property {string} startISO
 * @property {string} endISO
 * @property {ProrationLine[]} lines
 * @property {string} effectiveDailyText
 */

/**
 * @typedef {object} LateFeeResult
 * @property {true} ok
 * @property {number} rentCents
 * @property {string} rentText
 * @property {string} dueISO
 * @property {string} paidISO
 * @property {string} dueText
 * @property {string} paidText
 * @property {number} graceDays
 * @property {number} daysLate
 * @property {number} chargeableDays
 * @property {number} feeCents
 * @property {string} feeText
 * @property {number} totalCents
 * @property {string} totalText
 * @property {LateFeeRule} rule
 * @property {string} ruleName
 * @property {string[]} lines
 * @property {'on-time' | 'in-grace' | 'charged'} status
 * @property {number | null} capCents  Fee cap in cents, or null when uncapped
 * @property {boolean} capped         True when the per-rule fee was reduced by the cap
 */

/**
 * @typedef {object} DepositExtra
 * @property {string} label
 * @property {number} days
 * @property {number} dateMs
 * @property {string} dateISO
 * @property {string} dateShort
 * @property {string} dateLong
 */

/**
 * @typedef {object} DepositResult
 * @property {true} ok
 * @property {string} code
 * @property {string} name
 * @property {number | null} days
 * @property {DeadlineKind} kind
 * @property {string} deadlineText
 * @property {number | null} primaryMs
 * @property {string | null} primaryISO
 * @property {string | null} primaryShort
 * @property {string} primaryLong
 * @property {number} startMs
 * @property {string} startShort
 * @property {number | null} spanDays
 * @property {number} skippedDays
 * @property {DepositExtra[]} extras
 * @property {string[]} conditions
 * @property {string} cite
 * @property {string} url
 */

/** @typedef {{ ok: false, error: string }} CalcError */

export const DAY_MS = 86400000;
export const MAX_RANGE_DAYS = 3660;

/** @type {string[]} */
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** @type {string[]} */
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const PRORATION_BASIS_NAMES = Object.freeze({
  actual: 'Actual days in the month',
  '30': '30-day month',
  '365': 'Annualized 365-day'
});

export const LATE_FEE_RULE_NAMES = Object.freeze({
  fixed: 'Fixed flat fee',
  percent: 'Percentage of monthly rent',
  daily: 'First day + daily increase'
});

/** Raw dataset (metadata + states array) as shipped in data/. */
export const DATASET = dataset;

/** The 51 jurisdiction records (50 states + D.C.), in dataset order (frozen). */
export const STATE_DATA = Object.freeze(dataset.states);

/** Path prefix for the one-page-per-state guides on the hosted site. */
export const STATE_PAGE_PREFIX = '/deposit/';

/** Dataset-level metadata: last_reviewed, disclaimer, license, ... */
export const DATA_META = Object.freeze(dataset.meta);

/** ISO date the state rules were last checked against the cited statutes. */
export const REVIEWED_DATE = dataset.meta.last_reviewed;

/** @type {readonly string[]} */
export const STATE_CODES = Object.freeze(dataset.states.map((s) => s.code));

/**
 * Lookup table used by the calculators, derived from the JSON dataset.
 * Keys are two-letter state codes.
 *
 * @type {Readonly<Record<string, {
 *   name: string, slug: string, days: number | null, kind: DeadlineKind, deadlineText: string,
 *   short: string, cite: string, url: string, conditions: string[],
 *   extras: { days: number, kind: DeadlineKind, label: string }[],
 *   verifiedDate: string, verifiedLevel: string
 * }>>}
 */
export const STATE_INFO = Object.freeze(buildStateInfo(dataset.states));

/**
 * Map from URL slug (e.g. "district-of-columbia") to state code ("DC").
 *
 * @type {Readonly<Record<string, string>>}
 */
export const STATE_BY_SLUG = Object.freeze(
  Object.fromEntries(dataset.states.map((s) => [s.slug, s.code]))
);

/**
 * Turn a state name into the URL slug used for its guide page.
 *
 * @param {string} name e.g. "District of Columbia"
 * @returns {string} e.g. "district-of-columbia"
 */
export function stateSlug(name) {
  return String(name)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Path of the hosted one-page-per-state guide for a state code.
 *
 * @param {string} stateCode Two-letter state code
 * @returns {string | null} e.g. "/deposit/california", or null for an unknown code
 */
export function statePagePath(stateCode) {
  const info = STATE_INFO[String(stateCode || '').trim().toUpperCase()];
  return info ? STATE_PAGE_PREFIX + info.slug : null;
}

/**
 * @param {string} countingRaw 'calendar_days' | 'eligible_weekdays' | 'no_fixed_deadline'
 * @returns {DeadlineKind}
 */
function deadlineKind(countingRaw) {
  if (countingRaw === 'eligible_weekdays') return 'az-workdays';
  if (countingRaw === 'no_fixed_deadline') return 'no-fixed';
  return 'calendar';
}

/**
 * @param {Array<Record<string, any>>} states
 */
function buildStateInfo(states) {
  /** @type {Record<string, any>} */
  const map = {};
  for (const s of states) {
    map[s.code] = Object.freeze({
      name: s.state,
      slug: s.slug,
      days: s.days,
      kind: deadlineKind(s.counting),
      deadlineText: s.deadline_text,
      short: s.summary,
      cite: s.citation,
      url: s.source_url,
      conditions: Object.freeze([...s.notes]),
      extras: Object.freeze(
        s.additional_deadlines.map((d) => ({
          days: d.days,
          kind: deadlineKind(d.counting),
          label: d.label
        }))
      ),
      verifiedDate: s.verified_date,
      verifiedLevel: s.verified_level
    });
  }
  return map;
}

/* ------------------------------------------------------------------ *
 * Small date / money helpers (all date math is UTC, no timezone bugs)
 * ------------------------------------------------------------------ */

/**
 * Parse a strict YYYY-MM-DD calendar date to UTC midnight milliseconds.
 * Rejects impossible dates such as 2026-02-30.
 *
 * @param {string} str
 * @returns {number | null} UTC milliseconds, or null when invalid
 */
export function parseISODate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const p = str.split('-');
  const y = Number(p[0]);
  const m = Number(p[1]);
  const d = Number(p[2]);
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return ms;
}

/**
 * Format UTC milliseconds back to YYYY-MM-DD.
 *
 * @param {number} ms
 * @returns {string}
 */
export function isoFromMs(ms) {
  const d = new Date(ms);
  let mm = String(d.getUTCMonth() + 1);
  let dd = String(d.getUTCDate());
  if (mm.length < 2) mm = '0' + mm;
  if (dd.length < 2) dd = '0' + dd;
  return d.getUTCFullYear() + '-' + mm + '-' + dd;
}

/**
 * Format integer cents as US dollars, e.g. 109677 -> "$1,096.77".
 *
 * @param {number} cents
 * @returns {string}
 */
export function fmtMoney(cents) {
  const neg = cents < 0;
  const n = Math.abs(cents);
  const whole = Math.floor(n / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let frac = String(Math.round(n % 100));
  if (frac.length < 2) frac = '0' + frac;
  return (neg ? '-$' : '$') + whole + '.' + frac;
}

/**
 * @param {number} ms
 * @returns {string} e.g. "Tuesday, January 5, 2027"
 */
export function fmtDateLong(ms) {
  const d = new Date(ms);
  return WEEKDAYS[d.getUTCDay()] + ', ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
}

/**
 * @param {number} ms
 * @returns {string} e.g. "Jan 5, 2027"
 */
export function fmtDateShort(ms) {
  const d = new Date(ms);
  return MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
}

/**
 * @param {number} y
 * @param {number} m 0-based month
 * @returns {string} e.g. "January 2026"
 */
export function fmtMonthYear(y, m) {
  return MONTHS[m] + ' ' + y;
}

/* ------------------------------------------------------------------ *
 * 1. Prorated rent
 * ------------------------------------------------------------------ */

/**
 * Prorate a monthly rent across [startISO, endISO). The move-out date is
 * not charged. Splits multi-month ranges by calendar month and supports
 * three common conventions:
 *
 * - actual: rent / days in that calendar month
 * - 30:     rent / 30 (30-day banking convention)
 * - 365:    rent * 12 / 365 (annualized daily rate)
 *
 * Whole calendar months in the middle of a range are always charged at the
 * flat monthly rent for the 30 and 365 bases.
 *
 * @param {number} rentCents Monthly rent in cents (> 0)
 * @param {string} startISO Move-in date, YYYY-MM-DD
 * @param {string} endISO   Move-out date, YYYY-MM-DD (exclusive)
 * @param {ProrationBasis} [basis='actual']
 * @returns {ProrationResult | CalcError}
 */
export function computeProration(rentCents, startISO, endISO, basis = 'actual') {
  if (typeof rentCents !== 'number' || !isFinite(rentCents) || rentCents <= 0) {
    return { ok: false, error: 'Enter a monthly rent greater than $0.' };
  }
  const startMs = parseISODate(startISO);
  const endMs = parseISODate(endISO);
  if (startMs === null || endMs === null) {
    return { ok: false, error: 'Enter valid move-in and move-out dates.' };
  }
  if (endMs <= startMs) {
    return { ok: false, error: 'The move-out date must be after the move-in date.' };
  }
  if (basis !== 'actual' && basis !== '30' && basis !== '365') basis = 'actual';
  const totalDays = Math.round((endMs - startMs) / DAY_MS);
  if (totalDays > MAX_RANGE_DAYS) {
    return { ok: false, error: 'Please choose a range of 10 years or less.' };
  }

  /** @type {ProrationLine[]} */
  const lines = [];
  let totalCents = 0;
  let cursor = startMs;

  while (cursor < endMs) {
    const d = new Date(cursor);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const monthStart = Date.UTC(y, m, 1);
    const nextMonth = Date.UTC(y, m + 1, 1);
    const daysInMonth = Math.round((nextMonth - monthStart) / DAY_MS);
    const segEnd = Math.min(endMs, nextMonth);
    const segDays = Math.round((segEnd - cursor) / DAY_MS);
    const isFullMonth = cursor === monthStart && segEnd === nextMonth;
    let amountCents;
    let formula;
    let dailyText = '—';

    if (isFullMonth && basis !== 'actual') {
      amountCents = rentCents;
      formula = 'Full month — flat monthly rent = ' + fmtMoney(rentCents);
    } else if (basis === '30') {
      const daily30 = rentCents / 30;
      amountCents = Math.round((rentCents * segDays) / 30 + 1e-9);
      dailyText = '$' + (daily30 / 100).toFixed(4) + '/day';
      formula = segDays + ' days × (' + fmtMoney(rentCents) + ' ÷ 30 = $' + (daily30 / 100).toFixed(4) + '/day) = ' + fmtMoney(amountCents);
    } else if (basis === '365') {
      const daily365 = (rentCents * 12) / 365;
      amountCents = Math.round((rentCents * 12 * segDays) / 365 + 1e-9);
      dailyText = '$' + (daily365 / 100).toFixed(4) + '/day';
      formula = segDays + ' days × (' + fmtMoney(rentCents) + ' × 12 ÷ 365 = $' + (daily365 / 100).toFixed(4) + '/day) = ' + fmtMoney(amountCents);
    } else {
      const dailyActual = rentCents / daysInMonth;
      amountCents = Math.round((rentCents * segDays) / daysInMonth + 1e-9);
      dailyText = '$' + (dailyActual / 100).toFixed(4) + '/day';
      formula = segDays + ' days × (' + fmtMoney(rentCents) + ' ÷ ' + daysInMonth + ' = $' + (dailyActual / 100).toFixed(4) + '/day) = ' + fmtMoney(amountCents);
    }

    lines.push({
      monthLabel: fmtMonthYear(y, m),
      rangeLabel: fmtDateShort(cursor) + ' – ' + fmtDateShort(segEnd - DAY_MS),
      days: segDays,
      daysInMonth,
      amountCents,
      amountText: fmtMoney(amountCents),
      formula,
      dailyText,
      fullMonth: isFullMonth
    });
    totalCents += amountCents;
    cursor = segEnd;
  }

  const effRate = totalCents / totalDays / 100;
  return {
    ok: true,
    basis,
    basisName: PRORATION_BASIS_NAMES[basis],
    rentCents,
    totalCents,
    totalText: fmtMoney(totalCents),
    totalDays,
    startISO,
    endISO,
    lines,
    effectiveDailyText: '$' + effRate.toFixed(4) + '/day'
  };
}

/**
 * Plain-text summary of a proration result (for copying into a lease,
 * email or notes).
 *
 * @param {ProrationResult} res
 * @returns {string}
 */
export function prorationCopyText(res) {
  const out = [];
  out.push('Prorated rent — ' + res.basisName);
  out.push('Monthly rent: ' + fmtMoney(res.rentCents));
  out.push(
    'Occupancy: ' + fmtDateShort(parseISODate(res.startISO)) + ' → ' + fmtDateShort(parseISODate(res.endISO)) +
      ' (move-out date not charged) = ' + res.totalDays + ' days'
  );
  out.push('');
  for (const ln of res.lines) {
    out.push('• ' + ln.monthLabel + ' (' + ln.rangeLabel + '): ' + ln.formula);
  }
  out.push('');
  out.push('Total prorated rent: ' + res.totalText);
  out.push('Effective daily cost: ' + res.effectiveDailyText);
  return out.join('\n');
}

/* ------------------------------------------------------------------ *
 * 2. Late fee estimator
 * ------------------------------------------------------------------ */

/**
 * Estimate a late fee for a rent payment received after the due date.
 *
 * Rules:
 * - fixed:   flat fee (fixedCents)
 * - percent: pct% of the monthly rent, charged once
 * - daily:   fixedCents on the first chargeable day plus dailyCents for
 *            each additional chargeable day
 *
 * Grace days are subtracted from the days late; a payment made within the
 * grace period is not charged. An optional capCents caps the resulting fee
 * (useful for lease or state-law maximums).
 *
 * @param {number} rentCents Monthly rent in cents (> 0)
 * @param {string} dueISO   Rent due date, YYYY-MM-DD
 * @param {string} paidISO  Date payment was received, YYYY-MM-DD
 * @param {number} graceDays Grace period in whole days (>= 0)
 * @param {LateFeeRule} rule
 * @param {number} fixedCents Flat fee, or first-day fee for the daily rule
 * @param {number} pct        Percent of rent for the percent rule (e.g. 5 = 5%)
 * @param {number} dailyCents Additional per-day charge for the daily rule
 * @param {number | null} [capCents=null] Optional maximum fee in cents
 * @returns {LateFeeResult | CalcError}
 */
export function computeLateFee(rentCents, dueISO, paidISO, graceDays, rule, fixedCents, pct, dailyCents, capCents = null) {
  if (typeof rentCents !== 'number' || !isFinite(rentCents) || rentCents <= 0) {
    return { ok: false, error: 'Enter a monthly rent greater than $0.' };
  }
  const dueMs = parseISODate(dueISO);
  const paidMs = parseISODate(paidISO);
  if (dueMs === null || paidMs === null) {
    return { ok: false, error: 'Enter valid due and payment dates.' };
  }
  if (typeof graceDays !== 'number' || !isFinite(graceDays) || graceDays < 0) graceDays = 0;
  graceDays = Math.floor(graceDays);
  if (rule !== 'fixed' && rule !== 'percent' && rule !== 'daily') rule = 'fixed';
  if (typeof fixedCents !== 'number' || !isFinite(fixedCents) || fixedCents < 0) fixedCents = 0;
  if (typeof pct !== 'number' || !isFinite(pct) || pct < 0) pct = 0;
  if (typeof dailyCents !== 'number' || !isFinite(dailyCents) || dailyCents < 0) dailyCents = 0;
  const hasCap = typeof capCents === 'number' && isFinite(capCents) && capCents >= 0;
  const cap = hasCap ? Math.floor(capCents) : null;

  const daysLate = Math.max(0, Math.round((paidMs - dueMs) / DAY_MS));
  /** @type {LateFeeResult} */
  const base = {
    ok: true,
    rentCents,
    rentText: fmtMoney(rentCents),
    dueISO,
    paidISO,
    dueText: fmtDateShort(dueMs),
    paidText: fmtDateShort(paidMs),
    graceDays,
    daysLate,
    chargeableDays: 0,
    feeCents: 0,
    feeText: fmtMoney(0),
    totalCents: rentCents,
    totalText: fmtMoney(rentCents),
    rule,
    ruleName: LATE_FEE_RULE_NAMES[rule],
    lines: [],
    status: 'on-time',
    capCents: cap,
    capped: false
  };

  if (daysLate === 0) {
    base.lines.push('Payment received on or before the due date (' + base.dueText + ').');
    base.lines.push('Late fee: $0.00');
    return base;
  }

  const chargeableDays = Math.max(0, daysLate - graceDays);
  base.chargeableDays = chargeableDays;
  base.lines.push('Days late: ' + daysLate + ' (payment received ' + base.paidText + '; due ' + base.dueText + ')');
  base.lines.push(
    'Grace period: ' + graceDays + ' day' + (graceDays === 1 ? '' : 's') + ' → chargeable days = ' +
      daysLate + ' − ' + graceDays + ' = ' + chargeableDays
  );

  if (chargeableDays === 0) {
    base.status = 'in-grace';
    base.lines.push('Within the grace period — no late fee.');
    return base;
  }

  let feeCents;
  if (rule === 'fixed') {
    feeCents = Math.round(fixedCents + 1e-9);
    base.lines.push('Fixed late fee: ' + fmtMoney(feeCents));
  } else if (rule === 'percent') {
    feeCents = Math.round((rentCents * pct) / 100 + 1e-9);
    base.lines.push('Fee: ' + pct + '% × ' + base.rentText + ' = ' + fmtMoney(feeCents));
  } else {
    feeCents = Math.round(fixedCents + dailyCents * (chargeableDays - 1) + 1e-9);
    base.lines.push(
      'Fee: ' + fmtMoney(fixedCents) + ' (first chargeable day) + ' + fmtMoney(dailyCents) + ' × ' +
        (chargeableDays - 1) + ' additional day' + (chargeableDays - 1 === 1 ? '' : 's') + ' = ' + fmtMoney(feeCents)
    );
  }

  if (cap !== null && feeCents > cap) {
    base.lines.push('Capped at ' + fmtMoney(cap) + ' (calculated fee was ' + fmtMoney(feeCents) + ').');
    feeCents = cap;
    base.capped = true;
  }

  base.feeCents = feeCents;
  base.feeText = fmtMoney(feeCents);
  base.totalCents = rentCents + feeCents;
  base.totalText = fmtMoney(base.totalCents);
  base.lines.push('Total due: ' + base.rentText + ' rent + ' + base.feeText + ' late fee = ' + base.totalText);
  base.status = 'charged';
  return base;
}

/**
 * Plain-text summary of a late-fee estimate.
 *
 * @param {LateFeeResult} res
 * @returns {string}
 */
export function lateFeeCopyText(res) {
  const out = [];
  out.push('Late fee estimate — ' + res.ruleName);
  out.push('Monthly rent: ' + res.rentText);
  out.push('Due date: ' + res.dueText + ' · Payment received: ' + res.paidText);
  for (const line of res.lines) out.push('• ' + line);
  out.push('Late fee: ' + res.feeText);
  out.push('Total due (rent + fee): ' + res.totalText);
  out.push('Check your lease and state law before charging — not legal advice.');
  return out.join('\n');
}

/* ------------------------------------------------------------------ *
 * 3. Security deposit return deadlines
 * ------------------------------------------------------------------ */

/**
 * nth weekday (0 = Sunday) of a month, as UTC ms.
 *
 * @param {number} year
 * @param {number} monthIdx 0-11
 * @param {number} weekday  0-6
 * @param {number} n        1-based
 * @returns {number}
 */
function nthWeekdayOfMonth(year, monthIdx, weekday, n) {
  const first = Date.UTC(year, monthIdx, 1);
  const firstDow = new Date(first).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  return first + (offset + (n - 1) * 7) * DAY_MS;
}

/**
 * Last given weekday (0 = Sunday) of a month, as UTC ms.
 *
 * @param {number} year
 * @param {number} monthIdx 0-11
 * @param {number} weekday  0-6
 * @returns {number}
 */
function lastWeekdayOfMonth(year, monthIdx, weekday) {
  const firstNext = Date.UTC(year, monthIdx + 1, 1);
  const last = firstNext - DAY_MS;
  const dow = new Date(last).getUTCDay();
  const diff = (dow - weekday + 7) % 7;
  return last - diff * DAY_MS;
}

/**
 * Shift Saturday holidays to Friday and Sunday holidays to Monday.
 *
 * @param {number} ms
 * @returns {number}
 */
function observedDate(ms) {
  const dow = new Date(ms).getUTCDay();
  if (dow === 6) return ms - DAY_MS;
  if (dow === 0) return ms + DAY_MS;
  return ms;
}

/**
 * Build the set of observed U.S. federal / Arizona legal holidays for the
 * years around `year` (plus fixed dates Arizona observes: New Year's Day,
 * Juneteenth, Independence Day, Veterans Day, Christmas).
 *
 * @param {number} year
 * @returns {Record<string, boolean>} ISO date -> true
 */
function buildHolidaySet(year) {
  /** @type {Record<string, boolean>} */
  const set = {};
  for (let y = year - 1; y <= year + 1; y++) {
    const fixed = [Date.UTC(y, 0, 1), Date.UTC(y, 5, 19), Date.UTC(y, 6, 4), Date.UTC(y, 10, 11), Date.UTC(y, 11, 25)];
    for (const ms of fixed) set[isoFromMs(observedDate(ms))] = true;
    const moving = [
      nthWeekdayOfMonth(y, 0, 1, 3), // Martin Luther King Jr. Day
      nthWeekdayOfMonth(y, 1, 1, 3), // Presidents' Day
      lastWeekdayOfMonth(y, 4, 1), // Memorial Day
      nthWeekdayOfMonth(y, 8, 1, 1), // Labor Day
      nthWeekdayOfMonth(y, 9, 1, 2), // Columbus Day
      nthWeekdayOfMonth(y, 10, 4, 4) // Thanksgiving
    ];
    for (const ms of moving) set[isoFromMs(ms)] = true;
  }
  return set;
}

/**
 * Add N eligible weekdays to a date, skipping Saturdays, Sundays and
 * observed legal holidays.
 *
 * @param {number} startMs UTC ms of the starting date
 * @param {number} count   Number of eligible weekdays to add
 * @returns {{ dateMs: number, skipped: number }}
 */
export function addAzDays(startMs, count) {
  const set = buildHolidaySet(new Date(startMs).getUTCFullYear());
  let d = startMs;
  let counted = 0;
  let skipped = 0;
  while (counted < count) {
    d += DAY_MS;
    const dow = new Date(d).getUTCDay();
    if (dow === 0 || dow === 6 || set[isoFromMs(d)]) {
      skipped += 1;
      continue;
    }
    counted += 1;
  }
  return { dateMs: d, skipped };
}

/**
 * Compute the security deposit return deadline for one of the 51 jurisdictions
 * in data/security-deposit-deadlines.json. The clock starts on moveOutISO
 * (day 0). Most states count calendar days; Arizona counts 14 eligible
 * weekdays (skipping weekends and legal holidays); Kentucky and Tennessee have
 * no fixed deadline in the statute, so their result carries `kind: 'no-fixed'`
 * with null dates.
 *
 * @param {string} stateCode Two-letter state code (case-insensitive)
 * @param {string} moveOutISO Date keys were returned / premises vacated, YYYY-MM-DD
 * @returns {DepositResult | CalcError}
 */
export function computeDepositDeadline(stateCode, moveOutISO) {
  const code = typeof stateCode === 'string' ? stateCode.trim().toUpperCase() : stateCode;
  const info = STATE_INFO[code];
  if (!info) return { ok: false, error: 'Choose a state from the list.' };
  const startMs = parseISODate(moveOutISO);
  if (startMs === null) return { ok: false, error: 'Enter a valid move-out date.' };

  if (info.kind === 'no-fixed') {
    return {
      ok: true,
      code,
      name: info.name,
      days: null,
      kind: 'no-fixed',
      deadlineText: info.deadlineText,
      primaryMs: null,
      primaryISO: null,
      primaryShort: null,
      primaryLong: 'No fixed statutory deadline',
      startMs,
      startShort: fmtDateShort(startMs),
      spanDays: null,
      skippedDays: 0,
      extras: [],
      conditions: info.conditions,
      cite: info.cite,
      url: info.url
    };
  }

  let primaryMs;
  let skipped = 0;
  if (info.kind === 'az-workdays') {
    const az = addAzDays(startMs, /** @type {number} */ (info.days));
    primaryMs = az.dateMs;
    skipped = az.skipped;
  } else {
    primaryMs = startMs + /** @type {number} */ (info.days) * DAY_MS;
  }

  /** @type {DepositExtra[]} */
  const extras = [];
  for (const ex of info.extras) {
    let exMs;
    if (ex.kind === 'az-workdays') exMs = addAzDays(startMs, ex.days).dateMs;
    else exMs = startMs + ex.days * DAY_MS;
    extras.push({
      label: ex.label,
      days: ex.days,
      dateMs: exMs,
      dateISO: isoFromMs(exMs),
      dateShort: fmtDateShort(exMs),
      dateLong: fmtDateLong(exMs)
    });
  }

  return {
    ok: true,
    code,
    name: info.name,
    days: info.days,
    kind: info.kind,
    deadlineText: info.deadlineText,
    primaryMs,
    primaryISO: isoFromMs(primaryMs),
    primaryShort: fmtDateShort(primaryMs),
    primaryLong: fmtDateLong(primaryMs),
    startMs,
    startShort: fmtDateShort(startMs),
    spanDays: Math.round((primaryMs - startMs) / DAY_MS),
    skippedDays: skipped,
    extras,
    conditions: info.conditions,
    cite: info.cite,
    url: info.url
  };
}

/**
 * Plain-text summary of a deposit-deadline result.
 *
 * @param {DepositResult} res
 * @returns {string}
 */
export function depositCopyText(res) {
  const out = [];
  out.push(res.name + ' security deposit return deadline');
  out.push('Keys returned / move-out date: ' + res.startShort);
  if (res.kind === 'no-fixed') {
    out.push('Deadline: no fixed statutory deadline — ' + res.deadlineText);
  } else {
    out.push('Deadline: ' + res.primaryLong + ' (' + res.deadlineText + ')');
  }
  if (res.kind === 'az-workdays') {
    out.push('Calendar span: ' + res.spanDays + ' days (' + res.skippedDays + ' weekend/holiday days skipped)');
  }
  for (const ex of res.extras) out.push('• ' + ex.label + ': ' + ex.dateLong);
  out.push('Statute: ' + res.cite + ' — ' + res.url);
  out.push('Reviewed ' + DATA_META.last_reviewed + '. General information, not legal advice.');
  return out.join('\n');
}

/**
 * Resolve a free-text state query ("CA", "california", "California CA") to
 * a two-letter state code, or null when not found.
 *
 * @param {string} q
 * @returns {string | null}
 */
export function findStateByQuery(q) {
  if (!q) return null;
  const query = String(q).trim().toLowerCase();
  if (STATE_INFO[query.toUpperCase()]) return query.toUpperCase();
  for (const k of Object.keys(STATE_INFO)) {
    if (
      STATE_INFO[k].name.toLowerCase() === query ||
      (STATE_INFO[k].name + ' ' + k).toLowerCase() === query ||
      STATE_INFO[k].slug === query
    )
      return k;
  }
  return null;
}

/**
 * Compact list of states in the dataset, for building menus or tables.
 *
 * @returns {{ code: string, state: string, slug: string, days: number | null, counting: string, citation: string, source_url: string }[]}
 */
export function listStates() {
  return dataset.states.map((s) => ({
    code: s.code,
    state: s.state,
    slug: s.slug,
    days: s.days,
    counting: s.counting,
    citation: s.citation,
    source_url: s.source_url
  }));
}

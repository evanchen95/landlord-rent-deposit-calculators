# Landlord Rent & Deposit Calculators

[![CI](https://github.com/evanchen95/landlord-rent-deposit-calculators/actions/workflows/ci.yml/badge.svg)](https://github.com/evanchen95/landlord-rent-deposit-calculators/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Free, dependency-free calculators for small U.S. landlords — with an open-source calculation engine, an automated test suite, and a machine-readable dataset of state security-deposit deadlines.

**Live demo (no sign-up, no ads):** <https://calc.lxp4.dpdns.org/>

Three tools in one page, plus the same logic as a reusable ES module:

1. **Prorated rent** — move-in or move-out mid-month and multi-month ranges, using three common conventions (actual days in the month, 30-day banking, annualized 365-day).
2. **Late fee estimator** — fixed, percentage-of-rent or first-day-plus-daily rules, with a grace period and an optional fee cap.
3. **Security deposit return deadline** — statutory deadlines for 15 U.S. states, counted from the move-out date, with the statute citation, official source link and plain-language notes for each state.

This is general information, not legal advice. City or county ordinances, the lease itself, and state-specific start events (lease end, discovery of abandonment, tenant demand) can change a deadline — read the notes for each state and the cited statute before acting.

---

## Quick start

```bash
# Node.js >= 20.10
npm test                 # run the full test suite with the built-in node:test runner
```

Open `index.html` directly in any modern browser for the standalone calculator page. It has no external scripts, stylesheets, fonts or network calls.

---

## 1. Prorated rent

`computeProration(rentCents, startISO, endISO, basis)`

Charges the half-open range `[startISO, endISO)`: the move-out date is **not** charged. Multi-month ranges are split by calendar month.

| Basis | Daily rate | Formula for a partial month | Complete calendar months inside a range |
| --- | --- | --- | --- |
| `actual` | monthly rent ÷ days in that calendar month (28–31) | `rent × days charged ÷ days in month` | charged the same way (adds up to the monthly rent) |
| `30` | monthly rent ÷ 30 | `rent × days charged ÷ 30` | charged at the flat monthly rent |
| `365` | monthly rent × 12 ÷ 365 | `rent × 12 × days charged ÷ 365` | charged at the flat monthly rent |

Each month segment is rounded to the nearest cent. Leap years use 29 days for February; ranges are capped at 3,660 days (10 years).

Example: `$2,000` rent, Jan 15 → Feb 1, 2026 (17 days, January has 31 days)

- `actual`: 17 × ($2,000 ÷ 31) = **$1,096.77**
- `30`: 17 × ($2,000 ÷ 30) = **$1,133.33**
- `365`: 17 × ($2,000 × 12 ÷ 365) = **$1,117.81**

## 2. Late fee estimator

`computeLateFee(rentCents, dueISO, paidISO, graceDays, rule, fixedCents, pct, dailyCents, capCents?)`

| Rule | Fee once the grace period is passed |
| --- | --- |
| `fixed` | flat `fixedCents` |
| `percent` | `pct`% of the monthly rent, charged once (not per day) |
| `daily` | `fixedCents` on the first chargeable day + `dailyCents` for each additional chargeable day |

- `daysLate` is the calendar-day difference between the due date and the payment date; payments on or before the due date are `on-time` with a $0 fee.
- `chargeableDays = max(0, daysLate − graceDays)`; if that is zero the result is `in-grace` with a $0 fee.
- Passing a `capCents` caps the calculated fee (for a lease maximum or a state-law limit) and reports `capped: true`. Omit it, or pass `null`, for no cap.
- Results include a `lines` array showing every step (days late, grace subtraction, formula, cap, total), ready to paste into a lease note or email via `lateFeeCopyText`.

Example: `$2,000` rent due March 1, received March 8, 3-day grace, 5% rule → 7 days late, 4 chargeable days, **$100.00** fee, **$2,100.00** total.

## 3. Security deposit return deadlines (15 states)

`computeDepositDeadline(stateCode, moveOutISO)`

The clock starts on the move-out date (day 0). All states in the dataset count **calendar days** except **Arizona**, which counts 14 **eligible weekdays** and skips Saturdays, Sundays and legal holidays.

| State | Deadline | Counting | Statute | Source |
| --- | --- | --- | --- | --- |
| Arizona (AZ) | 14 days* | eligible weekdays | A.R.S. § 33-1321(D) | <https://www.azleg.gov/ars/33/01321.htm> |
| California (CA) | 21 days | calendar | Cal. Civ. Code § 1950.5 | <https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1950.5>. |
| Colorado (CO) | 30 days (lease may extend to 60) | calendar | C.R.S. § 38-12-103(1)(a) | <https://law.justia.com/codes/colorado/title-38/tenants-and-landlords/article-12/part-1/section-38-12-103/> |
| Florida (FL) | 15 days; 30 days to send notice of intent to withhold | calendar | Fla. Stat. § 83.49(3) | <https://www.flsenate.gov/Laws/Statutes/2026/083.49> |
| Georgia (GA) | 30 days | calendar | O.C.G.A. § 44-7-34 | <https://law.justia.com/codes/georgia/title-44/chapter-7/article-2/section-44-7-34/> |
| Illinois (IL) | 30 days; 45 days for a full refund if no statement | calendar | 765 ILCS 710/1 | <https://www.ilga.gov/documents/legislation/ilcs/documents/076507100K1.htm> |
| Massachusetts (MA) | 30 days | calendar | M.G.L. c. 186, § 15B(4) | <https://malegislature.gov/Laws/GeneralLaws/PartII/TitleI/Chapter186/Section15B> |
| Michigan (MI) | 30 days notice; 45 days to return or sue | calendar | MCL 554.609; MCL 554.613 | <https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-554-609> |
| North Carolina (NC) | 30 days; 60 days final accounting | calendar | N.C.G.S. § 42-52 | <https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_42/GS_42-52.html> |
| New Jersey (NJ) | 30 days | calendar | N.J.S.A. 46:8-21.1 | <https://law.justia.com/codes/new-jersey/title-46/section-46-8-21-1/> |
| New York (NY) | 14 days | calendar | N.Y. Gen. Oblig. Law § 7-108(1-a)(e) | <https://www.nysenate.gov/legislation/laws/GOB/7-108> |
| Ohio (OH) | 30 days | calendar | Ohio Rev. Code § 5321.16(B) | <https://codes.ohio.gov/ohio-revised-code/section-5321.16> |
| Pennsylvania (PA) | 30 days | calendar | 68 P.S. § 250.512(a) | <https://www.legis.state.pa.us/WU01/LI/LI/US/HTM/1951/0/0020.005.000.012.000..HTM> |
| Texas (TX) | 30 days | calendar | Tex. Prop. Code § 92.103 | <https://statutes.capitol.texas.gov/Docs/PR/htm/PR.92.htm> |
| Washington (WA) | 30 days | calendar | RCW 59.18.280(1)(a) | <https://app.leg.wa.gov/RCW/default.aspx?Cite=59.18.280> |

\* Arizona counts 14 days excluding Saturdays, Sundays and legal holidays. The calculator's holiday list for Arizona covers New Year's Day, Martin Luther King Jr. Day, Presidents' Day, Memorial Day, Juneteenth, Independence Day, Labor Day, Columbus Day, Veterans Day, Thanksgiving and Christmas, with Saturday holidays observed on Friday and Sunday holidays observed on Monday.

States with more than one deadline (CO, FL, IL, MI, NC) return them in `extras`. The plain-language `notes` for each state explain start events and conditions (e.g., Texas runs from surrender and requires a written forwarding address; Florida's 30-day notice of intent to withhold; Illinois's 45-day full-refund deadline when no itemized statement is sent).

Rules are counted from the date you enter — the deadline is `moveOut + days` (or the 14th eligible weekday for Arizona). Some states start the clock from a different event; check the notes and the statute.

### Data file

`data/security-deposit-deadlines.json` is the single source of truth for the 15 states. Reviewed **2026-12-25**.

```jsonc
{
  "meta": {
    "title": "U.S. security deposit return deadlines for 15 states",
    "last_reviewed": "2026-12-25",
    "jurisdiction": "United States (15 states)",
    "license": "MIT",
    "disclaimer": "General information, not legal advice. ..."
  },
  "states": [
    {
      "code": "CA",
      "state": "California",
      "days": 21,
      "counting": "calendar_days",            // or "eligible_weekdays"
      "deadline_text": "21 calendar days",
      "summary": "Itemized statement; receipts for deductions over $125; ...",
      "citation": "Cal. Civ. Code § 1950.5",
      "source_url": "https://leginfo.legislature.ca.gov/...",
      "notes": ["No later than 21 calendar days after the tenant vacates, ..."],
      "additional_deadlines": []              // e.g. { "days": 45, "counting": "calendar_days", "label": "..." }
    }
  ]
}
```

Source links point to the state legislature's own site where one is available (12 states) and to Justia's statute mirror for Colorado, Georgia and New Jersey. Found a citation that has changed? Open an issue with the statute link and we will re-verify the record — corrections with a source are welcome.

---

## Library usage

```js
import {
  computeProration,
  computeLateFee,
  computeDepositDeadline
} from 'landlord-rent-deposit-calculators';

// All money values are integer cents.
const rent = computeProration(200000, '2026-01-15', '2026-02-01', 'actual');
console.log(rent.totalText); // "$1,096.77"

const fee = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000);
console.log(fee.feeText, fee.totalText); // "$100.00" "$2,100.00"

const feeWithCap = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000, 5000);
console.log(feeWithCap.feeText, feeWithCap.capped); // "$50.00" true

const deadline = computeDepositDeadline('CA', '2026-12-15');
console.log(deadline.primaryLong); // "Tuesday, January 5, 2027"
console.log(deadline.cite);        // "Cal. Civ. Code § 1950.5"

// Dataset access
import dataset from 'landlord-rent-deposit-calculators/data/security-deposit-deadlines.json' with { type: 'json' };
console.log(dataset.states.length); // 15
```

Exports: `computeProration`, `prorationCopyText`, `computeLateFee`, `lateFeeCopyText`, `computeDepositDeadline`, `depositCopyText`, `findStateByQuery`, `listStates`, `parseISODate`, `isoFromMs`, `fmtMoney`, `fmtDateLong`, `fmtDateShort`, `fmtMonthYear`, `addAzDays`, `STATE_INFO`, `STATE_DATA`, `STATE_CODES`, `DATASET`, `DATA_META`, `REVIEWED_DATE`, `PRORATION_BASIS_NAMES`, `LATE_FEE_RULE_NAMES`, `DAY_MS`, `MAX_RANGE_DAYS`, `WEEKDAYS`, `MONTHS`.

All functions return `{ ok: true, ... }` on success or `{ ok: false, error }` on invalid input. Every function carries JSDoc types.

## Project layout

```text
src/calculators.js                       ES module: pure calculation engine (zero dependencies)
data/security-deposit-deadlines.json     Machine-readable state dataset (15 states, with citations)
index.html                               Standalone single-file browser page (inline copy of the engine)
test/calculators.test.js                 57 tests on node:test + node:assert/strict
.github/workflows/ci.yml                 GitHub Actions: npm test on Node 20 and 22
```

`index.html` is a single self-contained page so it works offline and from `file://`. Tests load its inline engine in a sandbox and compare it against `src/calculators.js` and the JSON dataset, so the page and the module cannot drift apart without CI failing.

## Tests and CI

```bash
npm test
```

- 57 test cases covering all 87 assertions of the original single-file calculator test script plus dataset schema checks (required fields, counting method, unique source URLs, extra deadlines), leap years, month-end and year-end boundaries, the 10-year range guard, rounding, grace-period boundaries, fee caps, Arizona's weekday/holiday counting, case-insensitive state lookup, copy-text output, and page/data consistency.
- Uses only the Node.js built-in test runner (`node:test`, `node:assert/strict`) — no dev dependencies.
- CI runs `npm test` on Node 20 and Node 22 for every push and pull request.

## Affiliation disclosure

Built and maintained by **Nyl Studio** (Evan Chen, GitHub [@evanchen95](https://github.com/evanchen95)), which also made the hosted demo at <https://calc.lxp4.dpdns.org/>.

The calculators are free, with no sign-up and no ads. The demo page's footer links to Nyl Studio's own paid and free spreadsheet templates for landlords on Gumroad (a free Rent Ledger Lite, a $12 Rent Tracker, and a $49 8-pack) — that is the only commercial link on the page. The engine, dataset and tests in this repository are released under the MIT License and carry no such links.

## License

[MIT](LICENSE) © 2026 Evan Chen

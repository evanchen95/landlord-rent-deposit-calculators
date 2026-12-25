# Landlord Rent & Deposit Calculators

[![CI](https://github.com/evanchen95/landlord-rent-deposit-calculators/actions/workflows/ci.yml/badge.svg)](https://github.com/evanchen95/landlord-rent-deposit-calculators/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Free, dependency-free calculators for small U.S. landlords — with an open-source calculation engine, an automated test suite, and a machine-readable dataset of security-deposit deadlines for **all 50 states and the District of Columbia**.

**Live demo (no sign-up, no ads):** <https://calc.lxp4.dpdns.org/>

Three tools in one page, plus the same logic as a reusable ES module:

1. **Prorated rent** — move-in or move-out mid-month and multi-month ranges, using three common conventions (actual days in the month, 30-day banking, annualized 365-day).
2. **Late fee estimator** — fixed, percentage-of-rent or first-day-plus-daily rules, with a grace period and an optional fee cap.
3. **Security deposit return deadline** — statutory deadlines for all **50 U.S. states + Washington, D.C. (51 jurisdictions)**, counted from the move-out date, with the statute citation, official source link and plain-language notes for each state.

Each jurisdiction also has its own guide page on the hosted site — for example:
<https://calc.lxp4.dpdns.org/deposit/california>, <https://calc.lxp4.dpdns.org/deposit/texas>,
<https://calc.lxp4.dpdns.org/deposit/district-of-columbia> — pattern `/deposit/<state-slug>`.
The live site also has standalone pages for the other two tools: `/prorated-rent-calculator`, `/late-fee-calculator` and the all-state overview `/security-deposit-deadlines`.

This is general information, not legal advice. City or county ordinances, the lease itself, and state-specific start events (lease end, discovery of abandonment, receipt of a forwarding address, tenant demand) can change a deadline — read the notes for each state and the cited statute before acting.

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

## 3. Security deposit return deadlines (50 states + D.C.)

`computeDepositDeadline(stateCode, moveOutISO)`

The clock starts on the move-out date (day 0). Most states in the dataset count **calendar days**; **Arizona** counts 14 **eligible weekdays** and skips Saturdays, Sundays and legal holidays; **Kentucky, Tennessee** set **no fixed number of days** in their statutes (`kind: 'no-fixed'`, null dates, plus the notes that explain the rules that do apply). States with more than one deadline (AK, CO, DC, FL, ID, IL, LA, MI, MT, NC, SD, VT, WV, WY) return the later deadline(s) in `extras`.

| State | Deadline | Counting | Statute | Source |
| --- | --- | --- | --- | --- |
| Alabama (AL) | 60 days | calendar | Ala. Code § 35-9A-201(b)-(c) | <https://alaleg.gov/code-of-alabama?section=35-9A-201> |
| Alaska (AK) | 14 days (or 30 days) | calendar | Alaska Stat. § 34.03.070(g) | <https://www.akleg.gov/basis/statutes.asp?media=print&secEnd=34.03.070&secStart=34.03.070> |
| Arizona (AZ) | 14 days* | eligible weekdays | A.R.S. § 33-1321(D) | <https://www.azleg.gov/ars/33/01321.htm> |
| Arkansas (AR) | 60 days | calendar | Ark. Code Ann. § 18-16-305 | <https://law.justia.com/codes/arkansas/title-18/subtitle-2/chapter-16/subchapter-3/section-18-16-305/> |
| California (CA) | 21 days | calendar | Cal. Civ. Code § 1950.5 | <https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1950.5.> |
| Colorado (CO) | 30 days (or 60 days) | calendar | C.R.S. § 38-12-103(1)(a) | <https://law.justia.com/codes/colorado/title-38/tenants-and-landlords/article-12/part-1/section-38-12-103/> |
| Connecticut (CT) | 21 days | calendar | Conn. Gen. Stat. § 47a-21(d)(2) | <https://www.cga.ct.gov/current/pub/chap_831.htm> |
| Delaware (DE) | 20 days | calendar | 25 Del. C. § 5514(e)-(f) | <https://delcode.delaware.gov/title25/c055/> |
| District of Columbia (DC) | 45 days (or 75 days) | calendar | D.C. Code § 42-3502.17(e); 14 DCMR § 309.1–309.2 | <https://code.dccouncil.gov/us/dc/council/code/sections/42-3502.17> |
| Florida (FL) | 15 days (or 30 days) | calendar | Fla. Stat. § 83.49(3) | <https://www.flsenate.gov/Laws/Statutes/2026/083.49> |
| Georgia (GA) | 30 days | calendar | O.C.G.A. § 44-7-34 | <https://law.justia.com/codes/georgia/title-44/chapter-7/article-2/section-44-7-34/> |
| Hawaii (HI) | 14 days | calendar | Haw. Rev. Stat. § 521-44(c) | <https://www.capitol.hawaii.gov/hrscurrent/Vol12_Ch0501-0588/HRS0521/HRS_0521-0044.htm> |
| Idaho (ID) | 21 days (or 30 days) | calendar | Idaho Code § 6-321(2) | <https://legislature.idaho.gov/statutesrules/idstat/title6/t6ch3/sect6-321/> |
| Illinois (IL) | 30 days (or 45 days) | calendar | 765 ILCS 710/1 | <https://www.ilga.gov/documents/legislation/ilcs/documents/076507100K1.htm> |
| Indiana (IN) | 45 days | calendar | Ind. Code § 32-31-3-12(a) | <https://iga.in.gov/ic/2026/Title_32/Article_31/Chapter_3.pdf> |
| Iowa (IA) | 30 days | calendar | Iowa Code § 562A.12(3)-(4) | <https://www.legis.iowa.gov/docs/code/562A.12.pdf> |
| Kansas (KS) | 30 days | calendar | Kan. Stat. § 58-2550(b) | <https://ksrevisor.gov/statutes/chapters/ch58/058_025_0050.html> |
| Kentucky (KY) | No fixed deadline | no fixed deadline | Ky. Rev. Stat. § 383.580(3),(7) | <https://apps.legislature.ky.gov/Law/statutes/statute.aspx?id=35733> |
| Louisiana (LA) | 30 days (or 45 days) | calendar | La. R.S. § 9:3251(A) | <https://legis.la.gov/Legis/Law.aspx?d=107468> |
| Maine (ME) | 30 days | calendar | 14 M.R.S. § 6033(2) | <https://www.legislature.maine.gov/legis/statutes/14/title14sec6033.html> |
| Maryland (MD) | 45 days | calendar | Md. Code, Real Prop. § 8-203(e)-(g) | <https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=grp&enactments=false&section=8-203> |
| Massachusetts (MA) | 30 days | calendar | M.G.L. c. 186, § 15B(4) | <https://malegislature.gov/Laws/GeneralLaws/PartII/TitleI/Chapter186/Section15B> |
| Michigan (MI) | 30 days (or 45 days) | calendar | MCL 554.609; MCL 554.613 | <https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-554-609> |
| Minnesota (MN) | 21 days | calendar | Minn. Stat. § 504B.178, subd. 3 | <https://www.revisor.mn.gov/statutes/cite/504B.178> |
| Mississippi (MS) | 45 days | calendar | Miss. Code Ann. § 89-8-21(3) | <https://law.justia.com/codes/mississippi/title-89/chapter-8/section-89-8-21/> |
| Missouri (MO) | 30 days | calendar | Mo. Rev. Stat. § 535.300.3 | <https://revisor.mo.gov/main/OneSection.aspx?section=535.300> |
| Montana (MT) | 10 days (or 30 days) | calendar | Mont. Code Ann. § 70-25-202 | <https://mca.legmt.gov/bills/mca/title_0700/chapter_0250/part_0020/section_0020/0700-0250-0020-0020.html> |
| Nebraska (NE) | 14 days | calendar | Neb. Rev. Stat. § 76-1416(2) | <https://www.nebraskalegislature.gov/laws/statutes.php?statute=76-1416> |
| Nevada (NV) | 30 days | calendar | Nev. Rev. Stat. § 118A.242(4) | <https://www.leg.state.nv.us/NRS/NRS-118A.html#NRS118ASec242> |
| New Hampshire (NH) | 30 days | calendar | N.H. Rev. Stat. Ann. § 540-A:7, I | <https://www.gencourt.state.nh.us/rsa/html/LV/540-A/540-A-7.htm> |
| New Jersey (NJ) | 30 days | calendar | N.J.S.A. 46:8-21.1 | <https://law.justia.com/codes/new-jersey/title-46/section-46-8-21-1/> |
| New Mexico (NM) | 30 days | calendar | N.M. Stat. § 47-8-18(C) | <https://law.justia.com/codes/new-mexico/chapter-47/article-8/section-47-8-18/> |
| New York (NY) | 14 days | calendar | N.Y. Gen. Oblig. Law § 7-108(1-a)(e) | <https://www.nysenate.gov/legislation/laws/GOB/7-108> |
| North Carolina (NC) | 30 days (or 60 days) | calendar | N.C.G.S. § 42-52 | <https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_42/GS_42-52.html> |
| North Dakota (ND) | 30 days | calendar | N.D. Cent. Code § 47-16-07.1(3) | <https://ndlegis.gov/cencode/t47c16.pdf> |
| Ohio (OH) | 30 days | calendar | Ohio Rev. Code § 5321.16(B) | <https://codes.ohio.gov/ohio-revised-code/section-5321.16> |
| Oklahoma (OK) | 45 days | calendar | Okla. Stat. tit. 41, § 115(B) | <https://law.justia.com/codes/oklahoma/title-41/section-41-115/> |
| Oregon (OR) | 31 days | calendar | ORS § 90.300(12)-(13) | <https://www.oregonlegislature.gov/bills%5Flaws/ors/ors090.html> |
| Pennsylvania (PA) | 30 days | calendar | 68 P.S. § 250.512(a) | <https://www.legis.state.pa.us/WU01/LI/LI/US/HTM/1951/0/0020.005.000.012.000..HTM> |
| Rhode Island (RI) | 20 days | calendar | R.I. Gen. Laws § 34-18-19(b) | <https://webserver.rilegislature.gov/statutes/title34/34-18/34-18-19.HTM> |
| South Carolina (SC) | 30 days | calendar | S.C. Code § 27-40-410(a) | <https://www.scstatehouse.gov/code/t27c040> |
| South Dakota (SD) | 21 days (or 45 days) | calendar | SDCL § 43-32-24 | <https://sdlegislature.gov/Statutes/43-32-24> |
| Tennessee (TN) | No fixed deadline | no fixed deadline | Tenn. Code Ann. § 66-28-301 | <https://law.justia.com/codes/tennessee/title-66/chapter-28/part-3/section-66-28-301/> |
| Texas (TX) | 30 days | calendar | Tex. Prop. Code § 92.103 | <https://statutes.capitol.texas.gov/Docs/PR/htm/PR.92.htm> |
| Utah (UT) | 30 days | calendar | Utah Code § 57-17-3(2) | <https://le.utah.gov/xcode/Title57/Chapter17/57-17-S3.html> |
| Vermont (VT) | 14 days (or 60 days) | calendar | 9 V.S.A. § 4461(c) | <https://legislature.vermont.gov/statutes/section/09/137/04461> |
| Virginia (VA) | 45 days | calendar | Va. Code § 55.1-1226(A) | <https://law.lis.virginia.gov/vacode/55.1-1226/> |
| Washington (WA) | 30 days | calendar | RCW 59.18.280(1)(a) | <https://app.leg.wa.gov/RCW/default.aspx?Cite=59.18.280> |
| West Virginia (WV) | 60 days (or 75 days) | calendar | W. Va. Code § 37-6A-1(7); § 37-6A-2(a),(c) | <https://code.wvlegislature.gov/37-6a-2/> |
| Wisconsin (WI) | 21 days | calendar | Wis. Stat. § 704.28(4); Wis. Admin. Code § ATCP 134.06(2) | <https://docs.legis.wisconsin.gov/statutes/statutes/704/28> |
| Wyoming (WY) | 30 days (or 60 days) | calendar | Wyo. Stat. § 1-21-1208(a) | <https://law.justia.com/codes/wyoming/title-1/chapter-21/article-12/section-1-21-1208/> |

\* Arizona counts 14 days excluding Saturdays, Sundays and legal holidays (New Year's Day, Martin Luther King Jr. Day, Presidents' Day, Memorial Day, Juneteenth, Independence Day, Labor Day, Columbus Day, Veterans Day, Thanksgiving and Christmas; Saturday holidays observed on Friday and Sunday holidays observed on Monday).

Notes on the table:

- **Short vs long deadline** — some states give a shorter deadline when the full deposit is returned and a longer one when damages are itemized (AK 14/30, ID 21/30, LA 1 month +15 days, MT 10/30, SD 21/45, VT 14/60 seasonal, WY 30/60, WV 60/75, DC 45/75, CO 30/60, FL 15/30, IL 30/45, MI 30/45, NC 30/60). The later deadline is in `additional_deadlines` / `extras`.
- **Recent amendments captured in the data (verified 2026-12-25):** Washington 30 days (was 21, 2023); Connecticut 21 days (P.A. 23-207, effective Oct 1, 2023); Colorado default 30 days (HB25-1249, effective Jan 1, 2026); South Dakota 21 days (2026 SB 4, was 14); Louisiana itemized statement up to 15 days after the one-month date (2026 Act 63, effective Aug 1, 2026); Utah 30 days after vacating and returning possession (2025 amendment); D.C. Law 26-156 (effective Aug 14, 2026) notice/dispute requirements; Montana electronic delivery (2025 HB 444); Michigan electronic transfers allowed (2026).
- **No fixed deadline:** Kentucky's KRS 383.580 applies only where a city or county adopted the URLTA and sets no return day count; Tennessee's Tenn. Code Ann. § 66-28-301 applies only in counties over 75,000 (2010 census) and also sets no fixed day count. Both pages explain the refund-notice / 60-day rules that do apply.
- **Verification levels:** `official_statute_text` means the rule was read from the state legislature's own website; `justia_statute_text_corroborated` means it was read from Justia's statute mirror and cross-checked against Nolo's state deadline summary (AR, CO, GA, MS, NJ, NM, OK, TN, WY). Every record carries `verified_date: "2026-12-25"` and `verified_level`.

Rules are counted from the date you enter — the deadline is `moveOut + days` (or the 14th eligible weekday for Arizona). Some states start the clock from a different event; check the notes and the statute.

### Data file

`data/security-deposit-deadlines.json` is the single source of truth for the 51 jurisdictions. Reviewed **2026-12-25**.

```jsonc
{
  "meta": {
    "title": "U.S. security deposit return deadlines for 50 states and the District of Columbia",
    "last_reviewed": "2026-12-25",
    "jurisdiction": "United States (50 states + District of Columbia)",
    "license": "MIT",
    "disclaimer": "General information, not legal advice. ..."
  },
  "states": [
    {
      "code": "CA",
      "state": "California",
      "slug": "california",                    // used by /deposit/<slug>
      "days": 21,
      "counting": "calendar_days",            // "calendar_days" | "eligible_weekdays" | "no_fixed_deadline"
      "deadline_text": "21 calendar days",
      "summary": "Itemized statement; receipts for deductions over $125; ...",
      "citation": "Cal. Civ. Code § 1950.5",
      "source_url": "https://leginfo.legislature.ca.gov/...",
      "notes": ["No later than 21 calendar days after the tenant vacates, ..."],
      "additional_deadlines": [],              // e.g. { "days": 45, "counting": "calendar_days", "label": "..." }
      "verified_date": "2026-12-25",
      "verified_level": "official_statute_text" // or "justia_statute_text_corroborated"
    }
  ]
}
```

Source links point to the state legislature's own site where one is available (42 jurisdictions) and to Justia's statute mirror for AR, CO, GA, MS, NJ, NM, OK, TN, WY. Found a citation that has changed? Open an issue with the statute link and we will re-verify the record — corrections with a source are welcome.

---

## Library usage

```js
import {
  computeProration,
  computeLateFee,
  computeDepositDeadline,
  statePagePath,
  STATE_BY_SLUG
} from 'landlord-rent-deposit-calculators';

// All money values are integer cents.
const rent = computeProration(200000, '2026-01-15', '2026-02-01', 'actual');
console.log(rent.totalText); // "$1,096.77"

const fee = computeLateFee(200000, '2026-03-01', '2026-03-08', 3, 'percent', 5000, 5, 1000);
console.log(fee.feeText, fee.totalText); // "$100.00" "$2,100.00"

const deadline = computeDepositDeadline('CA', '2026-12-15');
console.log(deadline.primaryLong); // "Tuesday, January 5, 2027"
console.log(deadline.cite);        // "Cal. Civ. Code § 1950.5"

const ny = computeDepositDeadline('NY', '2026-12-15');
console.log(ny.primaryLong);       // "Tuesday, December 29, 2026"

const ky = computeDepositDeadline('KY', '2026-12-15');
console.log(ky.kind, ky.primaryISO); // "no-fixed" null

console.log(statePagePath('CA'));    // "/deposit/california"
console.log(STATE_BY_SLUG['district-of-columbia']); // "DC"

// Dataset access
import dataset from 'landlord-rent-deposit-calculators/data/security-deposit-deadlines.json' with { type: 'json' };
console.log(dataset.states.length); // 51
```

Exports: `computeProration`, `prorationCopyText`, `computeLateFee`, `lateFeeCopyText`, `computeDepositDeadline`, `depositCopyText`, `findStateByQuery`, `listStates`, `parseISODate`, `isoFromMs`, `fmtMoney`, `fmtDateLong`, `fmtDateShort`, `fmtMonthYear`, `addAzDays`, `stateSlug`, `statePagePath`, `STATE_INFO`, `STATE_DATA`, `STATE_CODES`, `STATE_BY_SLUG`, `STATE_PAGE_PREFIX`, `DATASET`, `DATA_META`, `REVIEWED_DATE`, `PRORATION_BASIS_NAMES`, `LATE_FEE_RULE_NAMES`, `DAY_MS`, `MAX_RANGE_DAYS`, `WEEKDAYS`, `MONTHS`.

All functions return `{ ok: true, ... }` on success or `{ ok: false, error }` on invalid input. Every function carries JSDoc types.

## Project layout

```text
src/calculators.js                       ES module: pure calculation engine (zero dependencies)
data/security-deposit-deadlines.json     Machine-readable dataset (51 jurisdictions, with citations)
index.html                               Standalone single-file browser page (inline copy of the engine)
test/calculators.test.js                 58 tests on node:test + node:assert/strict
.github/workflows/ci.yml                 GitHub Actions: npm test on Node 20 and 22
```

`index.html` is a single self-contained page so it works offline and from `file://`. Tests load its inline engine in a sandbox and compare it against `src/calculators.js` and the JSON dataset, so the page and the module cannot drift apart without CI failing.

## Tests and CI

```bash
npm test
```

- 58 test cases covering proration (three bases, leap years, month-end and year-end boundaries, the 10-year range guard, rounding), late fees (grace-period boundaries, fee caps, rule fallbacks), all 51 deposit deadline records (schema, unique slugs, unique source URLs, counting methods, no-fixed-deadline states, additional deadlines, Arizona's weekday/holiday counting, case-insensitive lookup and slug lookup), copy-text output, and page/data consistency.
- Uses only the Node.js built-in test runner (`node:test`, `node:assert/strict`) — no dev dependencies.
- CI runs `npm test` on Node 20 and Node 22 for every push and pull request.

## Affiliation disclosure

Built and maintained by **Nyl Studio** (Evan Chen, GitHub [@evanchen95](https://github.com/evanchen95)), which also made the hosted demo at <https://calc.lxp4.dpdns.org/>.

The calculators are free, with no sign-up and no ads. The demo pages link in the footer to Nyl Studio's own paid and free spreadsheet templates for landlords on Gumroad (a free Rent Ledger Lite, a $12 Rent Tracker, and a $49 8-pack) — that is the only commercial link on the pages. The engine, dataset and tests in this repository are released under the MIT License and carry no such links.

## License

[MIT](LICENSE) © 2026 Evan Chen

// The "HRV below baseline" alert used to work only for members with an Oura
// ring: it read ST.ouraData.hrv_balance and queried oura_daily for history.
// The app has requested heartRateVariabilitySDNN from Apple Health all along
// and never used it, so an Apple Watch member got no go/no-go call at all.
//
// These cover the two pure pieces that make the Apple Health path safe:
//   hrvLowVsBaseline   - the comparison, shared by BOTH sources
//   hrvHistoryFromRows - picks which stored days may enter a baseline
//
// Copies of the real functions in app.js (a browser script, not a module) —
// the same convention as the other suites here. Keep them in step.

// ── under test ───────────────────────────────────────────────────────────────
function hrvLowVsBaseline(todayValue, historyValues, opts) {
  const minDays   = (opts && opts.minDays)   || 5;
  const threshold = (opts && opts.threshold) || 0.8;
  const today = Number(todayValue);
  if (todayValue == null || !isFinite(today) || today <= 0) {
    return { isLow: false, today: null, baseline: null };
  }
  const vals = (historyValues || [])
    .map(Number)
    .filter(v => isFinite(v) && v > 0);
  if (vals.length < minDays) return { isLow: false, today, baseline: null };
  const baseline = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
  return { isLow: today < baseline * threshold, today, baseline };
}

function normHrvSource(s) { return String(s == null ? '' : s).trim().toLowerCase(); }

function hrvHistoryFromRows(rows, todaySource) {
  const want = normHrvSource(todaySource);
  return (rows || [])
    .filter(r => r && r.hrv_ms != null && normHrvSource(r.hrv_source) === want)
    .map(r => r.hrv_ms);
}

// ── harness ──────────────────────────────────────────────────────────────────
let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

// ── not enough history must never alert ──────────────────────────────────────
// The original Oura code required 5 days before judging anything, because an
// average of one or two days is not a baseline. Same bar for Apple Health.
t('no history gives no alert and no baseline',
  (() => { const r = hrvLowVsBaseline(30, []); return r.isLow === false && r.baseline === null; })());

t('four days is still not a baseline',
  (() => { const r = hrvLowVsBaseline(20, [60, 62, 58, 61]); return r.isLow === false && r.baseline === null; })());

t('five days is enough to judge',
  (() => { const r = hrvLowVsBaseline(40, [60, 62, 58, 61, 59]); return r.baseline === 60; })());

// ── the 20% rule ─────────────────────────────────────────────────────────────
const wk = [60, 62, 58, 61, 59, 60, 60]; // average 60

t('a clearly low morning alerts', hrvLowVsBaseline(40, wk).isLow === true);
t('a normal morning does not alert', hrvLowVsBaseline(59, wk).isLow === false);
t('slightly below baseline does not alert', hrvLowVsBaseline(55, wk).isLow === false);

// "More than 20% below" is the documented intent, so exactly 20% below is not
// an alert. Pinned because an off-by-one here fires on a healthy member.
t('exactly 20% below does not alert (boundary)', hrvLowVsBaseline(48, wk).isLow === false);
t('a hair under 20% below does alert', hrvLowVsBaseline(47, wk).isLow === true);

// ── bad input must never alert ───────────────────────────────────────────────
// A false "your nervous system is stressed" push to a pilot before a trip is
// worse than silence, so anything unreadable stays quiet.
t('a missing reading does not alert', hrvLowVsBaseline(null, wk).isLow === false);
t('undefined does not alert', hrvLowVsBaseline(undefined, wk).isLow === false);
t('NaN does not alert', hrvLowVsBaseline(NaN, wk).isLow === false);
t('zero does not alert', hrvLowVsBaseline(0, wk).isLow === false);
t('a negative reading does not alert', hrvLowVsBaseline(-30, wk).isLow === false);
t('missing history array does not throw', hrvLowVsBaseline(40, null).isLow === false);

// ── junk inside the history ──────────────────────────────────────────────────
t('nulls in history are ignored',
  hrvLowVsBaseline(40, [60, null, 62, null, 58, 61, 59]).baseline === 60);

t('history that drops below five after filtering does not alert',
  (() => { const r = hrvLowVsBaseline(20, [60, null, null, 62, null, 58]); return r.isLow === false && r.baseline === null; })());

t('zeroes in history do not drag the average down',
  hrvLowVsBaseline(40, [60, 0, 62, 0, 58, 61, 59]).baseline === 60);

// ── both scales ──────────────────────────────────────────────────────────────
// The threshold is a ratio, so one function serves Apple Health SDNN in
// milliseconds and Oura's 0-100 hrv_balance without separate maths.
t('works on Apple Health SDNN in ms', hrvLowVsBaseline(42, [85, 90, 88, 92, 87]).isLow === true);
t('works on the Oura 0-100 contributor', hrvLowVsBaseline(40, [70, 72, 68, 71, 69]).isLow === true);
t('a high-HRV athlete is judged against their own baseline',
  hrvLowVsBaseline(95, [140, 145, 138, 142, 140]).isLow === true);
t('a low-HRV member is not alerted just for being low',
  hrvLowVsBaseline(28, [29, 30, 28, 27, 29]).isLow === false);

// ── source matching ──────────────────────────────────────────────────────────
// SDNN is not comparable between devices. A week of Apple Watch readings must
// never become the baseline that judges a reading from something else, or the
// member gets alerted for swapping watches.
const mixed = [
  { hrv_ms: 60, hrv_source: 'Apple Watch' },
  { hrv_ms: 62, hrv_source: 'Apple Watch' },
  { hrv_ms: 20, hrv_source: 'Some Other Ring' },
  { hrv_ms: 58, hrv_source: 'Apple Watch' },
  { hrv_ms: 22, hrv_source: 'Some Other Ring' },
];
t('only the matching source enters the baseline',
  JSON.stringify(hrvHistoryFromRows(mixed, 'Apple Watch')) === JSON.stringify([60, 62, 58]));

t('source matching ignores case and padding',
  hrvHistoryFromRows(mixed, '  apple watch ').length === 3);

t('rows with no reading are skipped',
  hrvHistoryFromRows([{ hrv_ms: null, hrv_source: 'Apple Watch' }, { hrv_ms: 60, hrv_source: 'Apple Watch' }], 'Apple Watch').length === 1);

t('an unknown source matches only other unknown-source days',
  (() => {
    const rows = [{ hrv_ms: 60, hrv_source: null }, { hrv_ms: 61 }, { hrv_ms: 20, hrv_source: 'Apple Watch' }];
    return JSON.stringify(hrvHistoryFromRows(rows, null)) === JSON.stringify([60, 61]);
  })());

t('no rows gives an empty history, not a throw',
  hrvHistoryFromRows(null, 'Apple Watch').length === 0);

// ── the two pieces together ──────────────────────────────────────────────────
// A watch swap mid-week leaves too few comparable days, so the member is not
// alerted on a baseline built from a different sensor.
t('a mid-week device change goes quiet rather than guessing',
  (() => {
    const rows = [
      { hrv_ms: 60, hrv_source: 'Old Watch' }, { hrv_ms: 62, hrv_source: 'Old Watch' },
      { hrv_ms: 58, hrv_source: 'Old Watch' }, { hrv_ms: 61, hrv_source: 'Old Watch' },
      { hrv_ms: 59, hrv_source: 'Old Watch' },
      { hrv_ms: 95, hrv_source: 'New Watch' }, { hrv_ms: 97, hrv_source: 'New Watch' },
    ];
    const r = hrvLowVsBaseline(90, hrvHistoryFromRows(rows, 'New Watch'));
    return r.isLow === false && r.baseline === null;
  })());

t('once the new device has a week it judges normally',
  (() => {
    const rows = Array.from({ length: 6 }, () => ({ hrv_ms: 95, hrv_source: 'New Watch' }));
    const r = hrvLowVsBaseline(60, hrvHistoryFromRows(rows, 'New Watch'));
    return r.isLow === true && r.baseline === 95;
  })());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

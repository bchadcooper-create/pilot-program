// A readiness score for members with no Oura ring, built from the three
// signals Apple Health actually supplies: HRV, resting heart rate and sleep
// duration. Those are the three that 86%, 79% and 71% of fourteen commercial
// readiness scores use, so the shape is industry-standard, not invented here.
//
// Deliberate design choices pinned below:
//   * sitting exactly on your own baseline scores 75, a solid GO, so the top
//     of the gauge is reachable. One published calculator centres normal at
//     50 and as a result cannot produce a score above about 77.
//   * 20% below HRV baseline puts that component at 25, the same point the
//     existing HRV alert fires, so the two features cannot disagree.
//   * resting HR uses absolute beats above baseline, not a ratio, because
//     "about 5 beats above baseline" is the documented rule of thumb and a
//     ratio would mean different things to a 45bpm and a 70bpm member.
//   * sleep uses DURATION only. Sleep staging from wrist sensors is
//     unreliable, so stages are never an input.
//
// Copies of the real functions in app.js. Keep them in step.

// ── under test ───────────────────────────────────────────────────────────────
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function hrvPartScore(hrv, baseline) {
  if (!(hrv > 0) || !(baseline > 0)) return null;
  const ratio = hrv / baseline;
  return Math.round(clamp(ratio >= 1 ? 75 + (ratio - 1) * 167 : 75 - (1 - ratio) * 250, 0, 100));
}

function rhrPartScore(rhr, baseline) {
  if (!(rhr > 0) || !(baseline > 0)) return null;
  const delta = rhr - baseline;
  return Math.round(clamp(delta <= 0 ? 75 + (-delta) * 3 : 75 - delta * 5, 0, 100));
}

const SLEEP_ANCHORS = [[3.5, 0], [4, 5], [5, 25], [6, 55], [6.5, 75], [7, 80], [7.5, 88], [8, 95], [9, 100]];
function sleepPartScore(minutes) {
  if (!(minutes > 0)) return null;
  const h = minutes / 60;
  if (h <= SLEEP_ANCHORS[0][0]) return 0;
  const last = SLEEP_ANCHORS[SLEEP_ANCHORS.length - 1];
  if (h >= last[0]) return last[1];
  for (let i = 1; i < SLEEP_ANCHORS.length; i++) {
    const [x1, y1] = SLEEP_ANCHORS[i - 1], [x2, y2] = SLEEP_ANCHORS[i];
    if (h <= x2) return Math.round(clamp(y1 + ((h - x1) / (x2 - x1)) * (y2 - y1), 0, 100));
  }
  return null;
}

function readinessCondition(score) {
  return score >= 70 ? 'go' : score >= 60 ? 'marginal' : 'nogo';
}

function healthReadinessScore(i) {
  const d = i || {};
  const defs = [
    { key: 'hrv',   label: 'HRV',         weight: 0.40, score: hrvPartScore(d.hrv, d.hrvBaseline),  value: d.hrv,          baseline: d.hrvBaseline },
    { key: 'rhr',   label: 'Resting HR',  weight: 0.35, score: rhrPartScore(d.rhr, d.rhrBaseline),  value: d.rhr,          baseline: d.rhrBaseline },
    { key: 'sleep', label: 'Sleep',       weight: 0.25, score: sleepPartScore(d.sleepMinutes),      value: d.sleepMinutes, baseline: null },
  ];
  const parts = defs.filter(p => p.score !== null);
  // Sleep on its own is not readiness, so at least one of the two
  // baseline-compared signals has to be there.
  if (!parts.some(p => p.key === 'hrv' || p.key === 'rhr')) return null;
  const weight = parts.reduce((s, p) => s + p.weight, 0);
  if (weight < 0.5) return null;
  const score = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / weight);
  return { score, condition: readinessCondition(score), parts };
}

// ── harness ──────────────────────────────────────────────────────────────────
let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

// ── on baseline is a good day, and the top is reachable ──────────────────────
t('every signal on baseline scores 75',
  healthReadinessScore({ hrv: 62, hrvBaseline: 62, rhr: 54, rhrBaseline: 54, sleepMinutes: 390 }).score === 75);
t('on baseline is a GO, not a shrug',
  healthReadinessScore({ hrv: 62, hrvBaseline: 62, rhr: 54, rhrBaseline: 54, sleepMinutes: 390 }).condition === 'go');
t('a genuinely great day can reach the 90s',
  healthReadinessScore({ hrv: 78, hrvBaseline: 62, rhr: 47, rhrBaseline: 54, sleepMinutes: 510 }).score >= 90);
t('the gauge can be maxed, unlike the published calculator it was modelled against',
  healthReadinessScore({ hrv: 95, hrvBaseline: 62, rhr: 42, rhrBaseline: 54, sleepMinutes: 540 }).score === 100);

// ── the HRV component must agree with the existing alert ─────────────────────
// Both features judge the same member on the same morning; if 20% below put
// this at 40 while the alert fired, the app would contradict itself.
t('20% below HRV baseline puts that component at 25', hrvPartScore(48, 60) === 25);
t('on HRV baseline is 75', hrvPartScore(60, 60) === 75);
t('15% above HRV baseline maxes that component', hrvPartScore(69, 60) === 100);
t('HRV below baseline costs more than above baseline gains',
  (75 - hrvPartScore(54, 60)) > (hrvPartScore(66, 60) - 75));

// ── resting heart rate, in absolute beats ────────────────────────────────────
t('on resting-HR baseline is 75', rhrPartScore(54, 54) === 75);
t('5 beats above baseline halves that component', rhrPartScore(59, 54) === 50);
t('15 beats above baseline zeroes it', rhrPartScore(69, 54) === 0);
t('below baseline is rewarded, mildly', rhrPartScore(50, 54) === 87);
t('absolute beats, so a 45bpm and a 70bpm member are treated the same',
  rhrPartScore(50, 45) === rhrPartScore(75, 70));

// ── sleep duration, on the app's own existing bands ──────────────────────────
t('6.5 hours is the neutral 75', sleepPartScore(390) === 75);
t('under 6 hours drags the score down', sleepPartScore(5.5 * 60) < 55);
t('5 hours is firmly bad', sleepPartScore(300) === 25);
t('a long night is rewarded but capped', sleepPartScore(12 * 60) === 100);
t('three hours is zero, not negative', sleepPartScore(180) === 0);

// ── the worked examples quoted to Chad ───────────────────────────────────────
const base = { hrvBaseline: 62, rhrBaseline: 54 };
t('ordinary day reads GO in the high 70s',
  (() => { const r = healthReadinessScore({ ...base, hrv: 62, rhr: 54, sleepMinutes: 432 });
           return r.score === 77 && r.condition === 'go'; })());
t('slightly off reads MARGINAL in the 60s',
  (() => { const r = healthReadinessScore({ ...base, hrv: 57, rhr: 56, sleepMinutes: 390 });
           return r.condition === 'marginal' && r.score >= 60 && r.score < 70; })());
t('after a redeye reads NO-GO in the 20s',
  (() => { const r = healthReadinessScore({ ...base, hrv: 48, rhr: 60, sleepMinutes: 270 });
           return r.condition === 'nogo' && r.score >= 20 && r.score < 30; })());

// ── bands line up with the ones the app already uses for Oura ───────────────
t('70 is GO', readinessCondition(70) === 'go');
t('69 is MARGINAL', readinessCondition(69) === 'marginal');
t('60 is MARGINAL', readinessCondition(60) === 'marginal');
t('59 is NO-GO', readinessCondition(59) === 'nogo');

// ── missing pieces ───────────────────────────────────────────────────────────
t('no baseline at all gives no score',
  healthReadinessScore({ hrv: 62, rhr: 54, sleepMinutes: 420 }) === null);
t('sleep alone is never a readiness score',
  healthReadinessScore({ sleepMinutes: 420 }) === null);
t('nothing at all gives no score', healthReadinessScore({}) === null);
t('undefined input does not throw', healthReadinessScore(undefined) === null);

t('HRV and resting HR without sleep still score, reweighted',
  (() => { const r = healthReadinessScore({ ...base, hrv: 62, rhr: 54 });
           return r !== null && r.score === 75 && r.parts.length === 2; })());

t('resting HR and sleep without an HRV baseline still score',
  (() => { const r = healthReadinessScore({ rhrBaseline: 54, rhr: 54, sleepMinutes: 390 });
           return r !== null && r.score === 75; })());

t('a reweighted score still reports only the parts it used',
  healthReadinessScore({ ...base, hrv: 62, rhr: 54 }).parts.every(p => p.key !== 'sleep'));

t('every part carries what it was judged against, for the breakdown',
  (() => { const r = healthReadinessScore({ ...base, hrv: 48, rhr: 60, sleepMinutes: 270 });
           const h = r.parts.find(p => p.key === 'hrv');
           return h.value === 48 && h.baseline === 62 && h.score === 19; })());

// ── junk must never produce a confident number ───────────────────────────────
t('zero HRV is not a reading', hrvPartScore(0, 62) === null);
t('a zero baseline cannot be divided by', hrvPartScore(62, 0) === null);
t('negative sleep is not a reading', sleepPartScore(-60) === null);
t('a nonsense bundle gives no score',
  healthReadinessScore({ hrv: 0, hrvBaseline: 0, rhr: 0, rhrBaseline: 0, sleepMinutes: 0 }) === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

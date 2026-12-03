// Dec 3 2026. Chad: "maybe after 1 or 2 workouts, we could prompt them to
// leave a rating, because they're going to know that it works after the
// first workout." The threshold was 5; it is 2 now.
//
// Two rather than one on purpose: logging a second workout means the member
// came back, and coming back is the signal worth asking on. One workout only
// proves they opened it once.
//
// Note what this does NOT change. iOS decides whether the popup appears at
// all and caps it per app per year, so asking sooner is a request, not a
// guarantee, and the 120-day gap stays.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

const RATING_MIN_WORKOUTS = 2;
const RATING_GAP_MS = 120 * 24 * 60 * 60 * 1000;
function shouldAskForRating(workoutCount, lastAskedMs, nowMs) {
  if (!(workoutCount >= RATING_MIN_WORKOUTS)) return false;
  return !lastAskedMs || nowMs - lastAskedMs >= RATING_GAP_MS;
}

const NOW = Date.UTC(2026, 11, 3);
const daysAgo = d => NOW - d * 24 * 60 * 60 * 1000;

// ── The new threshold ────────────────────────────────────────────────────
t('never asked after zero workouts', shouldAskForRating(0, 0, NOW) === false);
t('not after one workout', shouldAskForRating(1, 0, NOW) === false);
t('asked after two', shouldAskForRating(2, 0, NOW) === true);
t('asked after three', shouldAskForRating(3, 0, NOW) === true);
t('asked after fifty', shouldAskForRating(50, 0, NOW) === true);

// ── The gap still holds ──────────────────────────────────────────────────
t('not asked again the next day', shouldAskForRating(9, daysAgo(1), NOW) === false);
t('not asked again after 119 days', shouldAskForRating(9, daysAgo(119), NOW) === false);
t('asked again after 120 days', shouldAskForRating(9, daysAgo(120), NOW) === true);
t('asked again after a year', shouldAskForRating(9, daysAgo(365), NOW) === true);
t('a member below the count is never asked, however long it has been',
  shouldAskForRating(1, daysAgo(400), NOW) === false);

// ── Degenerate counts must not slip through ──────────────────────────────
t('a null count does not ask', shouldAskForRating(null, 0, NOW) === false);
t('undefined does not ask', shouldAskForRating(undefined, 0, NOW) === false);
t('NaN does not ask', shouldAskForRating(NaN, 0, NOW) === false);
t('a negative count does not ask', shouldAskForRating(-3, 0, NOW) === false);

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  const n = +(src.match(/const RATING_MIN_WORKOUTS = (\d+)/) || [])[1];
  t('the threshold is in the source', Number.isFinite(n));
  t('it is 2, as Chad asked', n === 2);
  t('it is not back at 5', n !== 5);
  t('it is not 0, which would ask before any workout', n > 0);

  const gap = (src.match(/const RATING_GAP_MS = (\d+) \* 24/) || [])[1];
  t('the 120-day gap is unchanged', gap === '120');

  // Oura imports must not count: a member who synced a watch has not used
  // the app's own workout flow and has nothing to rate yet.
  t('imported Oura activities are still excluded', /not\('session_key', 'like', 'oura_%'\)/.test(src));
  // The prompt still waits for the debrief rather than landing on the save.
  t('it still waits for the debrief screen', /if \(ST\.tab !== 'debrief'\) return;/.test(src));
  t('and still records when it asked', /fcf_rating_asked_at/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

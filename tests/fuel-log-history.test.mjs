// Dec 2 2026. Chad: "Where can I see my food log without clicking to log a
// meal? I should be able to look back and see the history of my meal logging
// without initially trying to log a meal."
//
// The Fuel page was hard-wired to today. These cover the day stepper that
// replaced the fixed TODAY heading: the date arithmetic, which is the part
// that quietly goes wrong around month ends and daylight saving, and the
// rules about what a past day may and may not do.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

const localDateStr = d =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// The shipped helpers, with "today" injectable so the tests are not a
// different suite depending on the day they run.
function makeHelpers(todayIso) {
  const todayStart = () => { const [y, m, d] = todayIso.split('-').map(Number); return new Date(y, m - 1, d); };
  function fuelDayStart(dayStr) {
    if (!dayStr) return todayStart();
    const [y, m, d] = dayStr.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  function fuelDayShift(dayStr, delta) {
    const d = fuelDayStart(dayStr);
    d.setDate(d.getDate() + delta);
    const today = todayStart();
    if (d > today) return null;
    return d.getTime() === today.getTime() ? null : localDateStr(d);
  }
  function fuelDayLabel(dayStr) {
    if (!dayStr) return 'TODAY';
    const d = fuelDayStart(dayStr);
    const y = todayStart(); y.setDate(y.getDate() - 1);
    if (d.getTime() === y.getTime()) return 'YESTERDAY';
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase();
  }
  return { fuelDayStart, fuelDayShift, fuelDayLabel };
}

// ── Stepping back and forward ────────────────────────────────────────────
{
  const h = makeHelpers('2026-12-02');
  t('null means today', h.fuelDayLabel(null) === 'TODAY');
  const back1 = h.fuelDayShift(null, -1);
  t('one step back leaves today', back1 === '2026-12-01');
  t('one step back is labelled YESTERDAY', h.fuelDayLabel(back1) === 'YESTERDAY');
  const back2 = h.fuelDayShift(back1, -1);
  t('two steps back', back2 === '2026-11-30');
  t('two steps back gets a weekday label', h.fuelDayLabel(back2) === 'MON, NOV 30');
  t('forward from two back lands on one back', h.fuelDayShift(back2, 1) === '2026-12-01');
  t('forward from yesterday returns to today (null)', h.fuelDayShift(back1, 1) === null);
}

// ── The future is not browsable ──────────────────────────────────────────
{
  const h = makeHelpers('2026-12-02');
  t('forward from today stays on today', h.fuelDayShift(null, 1) === null);
  t('forward twice from today still stays', h.fuelDayShift(h.fuelDayShift(null, 1), 1) === null);
}

// ── Month and year boundaries ────────────────────────────────────────────
{
  const h = makeHelpers('2026-12-01');
  t('back across a month end', h.fuelDayShift(null, -1) === '2026-11-30');
}
{
  const h = makeHelpers('2026-01-01');
  t('back across a year end', h.fuelDayShift(null, -1) === '2025-12-31');
}
{
  const h = makeHelpers('2024-03-01');
  t('back into a leap day', h.fuelDayShift(null, -1) === '2024-02-29');
}
{
  const h = makeHelpers('2026-03-01');
  t('back into a non-leap February', h.fuelDayShift(null, -1) === '2026-02-28');
}

// ── Daylight saving. Phoenix does not observe it, but members do not all
// live in Phoenix, and a UTC-based day boundary would file a late dinner
// under the wrong date. These dates straddle the 2026 US transitions.
{
  const h = makeHelpers('2026-03-09'); // the day after spring forward
  const b = h.fuelDayShift(null, -1);
  t('stepping back over spring forward gives the right date', b === '2026-03-08');
  t('that day still starts at local midnight', h.fuelDayStart(b).getHours() === 0);
}
{
  const h = makeHelpers('2026-11-02'); // the day after fall back
  const b = h.fuelDayShift(null, -1);
  t('stepping back over fall back gives the right date', b === '2026-11-01');
  t('that day still starts at local midnight', h.fuelDayStart(b).getHours() === 0);
}

// ── A day window must not bleed into its neighbours ──────────────────────
{
  const h = makeHelpers('2026-12-02');
  const start = h.fuelDayStart('2026-11-30');
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const inWindow = iso => { const x = new Date(iso); return x >= start && x < end; };
  t('a meal at 00:00 is in the day', inWindow('2026-11-30T00:00:00'));
  t('a meal at 23:59 is in the day', inWindow('2026-11-30T23:59:59'));
  t('midnight the next day is NOT in the day', !inWindow('2026-12-01T00:00:00'));
  t('a minute before midnight the day before is NOT in', !inWindow('2026-11-29T23:59:59'));
}

// ── The shipped source: what a past day is allowed to do ─────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function renderNutrition'),
                       src.indexOf('// ─── NUTRITION PLANNER'));
  t('renderNutrition was located', fn.length > 500);

  t('the heading is no longer hardcoded to TODAY', !fn.includes('FUEL LOG · TODAY'));
  t('the heading comes from the day label', fn.includes('fuelDayLabel(ST.fuelDay)'));
  t('there is a previous-day control', fn.includes('fuelStepDay'));
  t('there is a way back to today', fn.includes('fuelBackToToday'));

  // Logging writes logged_at = now, so the button must not appear on a past
  // day or the meal is quietly filed under today.
  t('Log a Meal is gated on viewing today', /if \(viewingToday\) parts\.push\('<button class="btn btn-gold mb12" onclick="openMealBuilder\(\)/.test(fn));
  t('the planner card is gated on viewing today', /if \(viewingToday && g && g\.mode/.test(fn));
  // The builder root is NOT gated: editing a past meal has to render.
  t('the builder root still renders on a past day', /parts\.push\('<div id="mealBuilderRoot"><\/div>'\);/.test(fn));
  t('the empty state distinguishes a past day', fn.includes('Nothing logged on this day.'));

  // Edit and Remove are on every meal row, past days included.
  const del = src.slice(src.indexOf('async function deleteMealLog'), src.indexOf('async function deleteMealLog') + 2500);
  t('delete also clears the viewed day', /ST\.fuelDayMeals = ST\.fuelDayMeals\.filter/.test(del));
  const edit = src.slice(src.indexOf('function editMealLog'), src.indexOf('function editMealLog') + 700);
  t('edit looks in the viewed day too', /ST\.fuelDayMeals \|\| \[\]\)\.find/.test(edit));

  // Leaving the tab must not strand you on an old date.
  t('leaving the Fuel tab resets to today', /ST\.tab === 'nutrition' && tab !== 'nutrition'[\s\S]{0,120}ST\.fuelDay = null/.test(src));

  // The day query must be bounded at both ends.
  const loader = src.slice(src.indexOf('async function loadMealsForDay'), src.indexOf('function fuelStepDay'));
  t('the day query has a lower bound', loader.includes(".gte('logged_at'"));
  t('the day query has an upper bound', loader.includes(".lt('logged_at'"));
  t('today still uses the original loader', fn.includes('await loadTodaysMeals()'));

  // The date helpers above are duplicated into this file, per the convention
  // in this suite, so a regression in app.js itself would not fail them.
  // These pin the parts of the real helpers that those tests rely on.
  const shift = src.slice(src.indexOf('function fuelDayShift'), src.indexOf('function fuelDayLabel'));
  t('fuelDayShift was located', shift.length > 50);
  t('the future is still unreachable', /if \(d > today\) return null;/.test(shift));
  t('landing on today still collapses to null', /getTime\(\) === today\.getTime\(\) \? null/.test(shift));
  const start = src.slice(src.indexOf('function fuelDayStart'), src.indexOf('function fuelDayShift'));
  t('a day still starts at local midnight, not UTC', /new Date\(y, m - 1, d, 0, 0, 0, 0\)/.test(start));
  t('the day string is parsed, not Date-parsed as UTC', !/Date\.parse|new Date\(dayStr\)/.test(start));
}

// ── The Today page fuel card opens the log ───────────────────────────────
// Chad, Dec 2 2026: "Clicking the fuel card on the Today page should open up
// my nutrition history." The no-targets version of the card had been
// tappable for a while; the one with calorie targets, which is what most
// members see, was not.
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  const i = src.indexOf("parts.push('<div class=\"section-label\">FUEL</div>');");
  const card = src.slice(i, src.indexOf('end nutrition tracking block', i));
  t('the targets version of the Fuel card was located', card.length > 400 && card.includes('OF '));
  t('it opens the fuel log when tapped', card.includes('switchTab(\\\'nutrition\\\')'));
  t('it looks tappable', card.includes('cursor:pointer'));

  // The water controls live in this card and have their own buttons. If the
  // tap area still covered them, adding a glass of water would navigate to
  // the fuel log instead.
  const iTap = card.indexOf('onclick="switchTab');
  const iClose = card.indexOf("parts.push('</div>'); // close the tap area");
  const iWater = card.indexOf('hydrationRowHTML');
  t('the tap area closes before the water row', iTap > 0 && iClose > iTap && iWater > iClose);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

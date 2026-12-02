// Chad, Dec 2 2026: "I thought we went with a DoB rather than an age that will
// be wrong as soon as their birthday?"
//
// He was right, and it had been done in the Medical section, where the FAA
// rules change at 35, 40 and 50. The Pilot Profile still asked for a plain
// number, which goes stale silently. That matters here because ageRestBonus()
// adds 15 seconds of rest from 45 and 30 from 60, so a member who typed 44
// never crossed either line, and age also feeds the calorie targets.
//
// Age is now derived from date of birth on every load, so a birthday fixes
// itself. Copy of the real helper in app.js. Keep in step.

function ageFromDob(dobStr, onStr) {
  if (!dobStr || !onStr) return null;
  const [by, bm, bd] = String(dobStr).split('-').map(Number);
  const [y, m, d] = String(onStr).split('-').map(Number);
  if (!by || !bm || !bd || !y || !m || !d) return null;
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  if (age < 0 || age > 120) return null;
  return age;
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

t('the day before a birthday is still the old age', ageFromDob('1981-06-15', '2026-06-14') === 44);
t('the birthday itself counts', ageFromDob('1981-06-15', '2026-06-15') === 45);
t('the day after, obviously', ageFromDob('1981-06-15', '2026-06-16') === 45);

// The two that change how the app behaves.
t('crossing 45 happens on its own, which a typed number never did',
  ageFromDob('1981-12-02', '2026-12-01') === 44 && ageFromDob('1981-12-02', '2026-12-02') === 45);
t('crossing 60 the same way',
  ageFromDob('1966-12-02', '2026-12-01') === 59 && ageFromDob('1966-12-02', '2026-12-02') === 60);

// Edges
t('an earlier month in the year is not yet a birthday', ageFromDob('1981-11-30', '2026-11-29') === 44);
t('a December birthday read in January is correct', ageFromDob('1981-12-31', '2026-01-01') === 44);
t('a leap-day birth read on Feb 28 is not yet older', ageFromDob('1980-02-29', '2026-02-28') === 45);
t('a leap-day birth read on Mar 1 is', ageFromDob('1980-02-29', '2026-03-01') === 46);

// Junk must give nothing rather than a wrong number.
t('no date of birth gives nothing', ageFromDob('', '2026-12-02') === null);
t('null gives nothing', ageFromDob(null, '2026-12-02') === null);
t('a malformed date gives nothing', ageFromDob('not-a-date', '2026-12-02') === null);
t('a partial date gives nothing', ageFromDob('1981-06', '2026-12-02') === null);
t('a future date of birth gives nothing, not a negative age', ageFromDob('2030-01-01', '2026-12-02') === null);
t('an absurd date of birth gives nothing', ageFromDob('1800-01-01', '2026-12-02') === null);
t('a missing today gives nothing', ageFromDob('1981-06-15', '') === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

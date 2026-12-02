// Self-contained: app.js is a browser script, not a module, so the function
// under test is duplicated here. Keep in sync with app.js.
//
// The HealthKit HRV read is bounded to seven days, so a reading up to six
// days old arrives looking exactly like this morning's and saveHealthSnapshot
// banks it again as today's value, flattening the baseline for anyone who
// wears a watch only on trips. Build 13 sends the sample's own date.
//
// Build 12 and earlier send nothing. Silence has to mean "bank it": treating
// a missing date as stale would stop every existing install from ever
// recording an HRV reading again, which is far worse than the bug.

function localDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function hrvSampleIsToday(hrvDate, today) {
  if (hrvDate === undefined || hrvDate === null || hrvDate === '') return true;
  const t = Date.parse(hrvDate);
  if (!isFinite(t)) return true;
  return localDateStr(new Date(t)) === (today || localDateStr(new Date()));
}

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

const now = new Date();
const today = localDateStr(now);
const daysAgo = n => new Date(now.getTime() - n * 24 * 3600 * 1000).toISOString();
const atHour = h => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 30, 0).toISOString();

// Older builds must not regress.
t('no date at all is banked, so build 12 keeps working', hrvSampleIsToday(undefined, today) === true);
t('a null date is banked', hrvSampleIsToday(null, today) === true);
t('an empty string is banked', hrvSampleIsToday('', today) === true);
t('an unparseable date is banked rather than silently dropped', hrvSampleIsToday('not a date', today) === true);
t('a garbage number is banked', hrvSampleIsToday('NaN', today) === true);

// Build 13 behaviour.
t("this moment's sample is banked", hrvSampleIsToday(now.toISOString(), today) === true);
t('a sample from 3am today is banked', hrvSampleIsToday(atHour(3), today) === true);
t('a sample from 11pm today is banked', hrvSampleIsToday(atHour(23), today) === true);
t("yesterday's sample is not banked as today", hrvSampleIsToday(daysAgo(1), today) === false);
t('a two day old sample is not banked', hrvSampleIsToday(daysAgo(2), today) === false);
t('a six day old sample, still inside the read window, is not banked', hrvSampleIsToday(daysAgo(6), today) === false);
t('a sample dated in the future is not treated as today', hrvSampleIsToday(daysAgo(-3), today) === false);

// The comparison is on local calendar days, not UTC instants. In Phoenix
// (UTC-7) a 23:30 local reading is already tomorrow in UTC, and a naive UTC
// comparison would throw away the most recent reading of the day.
const late = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 45, 0);
t('a late evening sample is still today locally', hrvSampleIsToday(late.toISOString(), today) === true);
t('the UTC date of that sample is not what is compared',
  hrvSampleIsToday(late.toISOString(), today) === true || late.toISOString().slice(0, 10) === today);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

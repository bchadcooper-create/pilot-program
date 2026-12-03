// Dec 2 2026. Chad: "my Today page does not have a calendar. Previously it
// had a calendar and it said duty free or day off or no duty ... Did that
// card disappear?"
//
// It had not. Both branches that draw TODAY'S SCHEDULE only ran when the day
// had events on it, so a day the schedule says nothing about lost the card
// with no line to explain it. His own MobileCCI export is the case in point:
// a duty-free block for every day through Nov 30, then nothing at all for
// Dec 1 or Dec 2, then Leave on Dec 3. A blank day and a broken feature
// looked exactly the same from the outside.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

// The shipped helpers.
function nextScheduleEvent(events, nowMs) {
  let best = null, bestStart = Infinity;
  (events || []).forEach(e => {
    if (!e || e.type === 'personal') return;
    const st = new Date(e.start).getTime();
    if (!isFinite(st) || st <= nowMs || st >= bestStart) return;
    best = e; bestStart = st;
  });
  return best;
}
function scheduleGapLabel(ev, nowMs) {
  if (!ev) return null;
  const st = new Date(ev.start);
  const days = Math.round((new Date(st.getFullYear(), st.getMonth(), st.getDate()) -
    new Date(new Date(nowMs).getFullYear(), new Date(nowMs).getMonth(), new Date(nowMs).getDate())) / 86400000);
  const when = days <= 0 ? 'later today' : days === 1 ? 'tomorrow' :
    days < 7 ? st.toLocaleDateString('en-US', { weekday: 'long' }) :
    st.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const what = ev.origin && ev.destination ? ev.origin + ' → ' + ev.destination : (ev.title || ev.summary || 'Next trip');
  return what + ', ' + when;
}

const at = (y, m, d, h = 0) => new Date(y, m - 1, d, h).getTime();

// Chad's actual December, read out of the export he sent.
const CHAD = [
  { start: new Date(2026, 10, 30, 0, 0),  title: 'Duty free period' },
  { start: new Date(2026, 11, 3,  0, 0),  title: 'Leave' },
  { start: new Date(2026, 11, 5,  0, 0),  title: 'Duty free period' },
  { start: new Date(2026, 11, 7,  8, 30), title: 'FLT 4078', origin: 'PHX', destination: 'SEA', type: 'flight' },
];

// ── Picking the next event ───────────────────────────────────────────────
{
  const now = at(2026, 12, 2, 18); // the evening he reported it
  const nx = nextScheduleEvent(CHAD, now);
  t('the next event after a blank day is found', nx && nx.title === 'Leave');
  t('and it is described with its day', scheduleGapLabel(nx, now) === 'Leave, tomorrow');
}
{
  const now = at(2026, 12, 3, 12); // during Leave
  const nx = nextScheduleEvent(CHAD, now);
  t('an event already under way is not "next"', nx && nx.title === 'Duty free period');
  t('two days out names the weekday', scheduleGapLabel(nx, now) === 'Duty free period, Saturday');
}
{
  const now = at(2026, 12, 6, 20);
  t('a flight is labelled by its route', scheduleGapLabel(nextScheduleEvent(CHAD, now), now) === 'PHX → SEA, tomorrow');
}
{
  const now = at(2026, 12, 2, 6);
  const far = [{ start: new Date(2026, 11, 20, 9), title: 'FLT 1' }];
  t('beyond a week it gives a date, not a weekday', /Dec 20/.test(scheduleGapLabel(nextScheduleEvent(far, now), now)));
}

// ── Nothing left, and other edges ────────────────────────────────────────
{
  const now = at(2026, 12, 31, 23);
  t('past the end of the schedule there is no next event', nextScheduleEvent(CHAD, now) === null);
  t('and no label for it', scheduleGapLabel(null, now) === null);
}
{
  const now = at(2026, 12, 2, 6);
  t('an empty schedule yields nothing', nextScheduleEvent([], now) === null);
  t('a missing schedule yields nothing', nextScheduleEvent(null, now) === null);
  t('junk entries are skipped', nextScheduleEvent([null, { start: 'not a date' }], now) === null);
  t('personal events are not duty', nextScheduleEvent([{ start: new Date(2026, 11, 2, 9), type: 'personal' }], now) === null);
}
{
  // Order in the array must not decide the answer.
  const now = at(2026, 12, 2, 6);
  const shuffled = [CHAD[3], CHAD[1], CHAD[2]];
  t('the earliest wins regardless of array order', nextScheduleEvent(shuffled, now).title === 'Leave');
}

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  t('the helper exists', src.includes('function nextScheduleEvent'));
  t('the label helper exists', src.includes('function scheduleGapLabel'));
  t('the page tracks whether a card was drawn', src.includes('let drewScheduleCard = false'));
  t('an empty day still draws a card', /if \(!drewScheduleCard &&/.test(src));
  t('it says nothing is scheduled', src.includes('Nothing on the schedule today'));
  t('it says what is next', src.includes("'Next up: '"));

  // Both branches have to set the flag, or the empty card doubles up under
  // a real one.
  const iFlag = src.indexOf('let drewScheduleCard');
  const sec = src.slice(iFlag, src.indexOf('buildMedsTodayHTML(ctx)', iFlag));
  t('both branches mark the card as drawn', (sec.match(/drewScheduleCard = true/g) || []).length === 2);

  // Someone with no schedule at all gets the upload prompt elsewhere, not
  // an empty card telling them nothing is on.
  t('the empty card needs a schedule to exist', /drewScheduleCard && \(ST\.flightSchedule\?\.length \|\| ST\.calendarEvents\?\.length\)/.test(src));
  t('the next-up text is escaped', /crewEsc\(up\)/.test(src));

  // The helper is duplicated into this file, per the convention in this
  // suite, so the behaviour tests above would not fail on a regression in
  // app.js itself. These pin the parts of the real one they rely on.
  const fn = src.slice(src.indexOf('function nextScheduleEvent'), src.indexOf('function scheduleGapLabel'));
  t('nextScheduleEvent was located', fn.length > 80);
  t('personal events are still excluded', /e\.type === 'personal'/.test(fn));
  t('an event already started is still not "next"', /st <= nowMs/.test(fn));
  t('unparseable dates are still skipped', /isFinite\(st\)/.test(fn));
  t('it still takes the earliest, not the first', /st >= bestStart/.test(fn));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

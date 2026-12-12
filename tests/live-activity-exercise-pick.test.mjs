// Self-contained: app.js is a browser script, not a module, so the logic
// under test is duplicated here. Keep in sync with app.js.
//
// Which exercise the Lock Screen names. Two reported failures, opposite
// directions, both from inferring position out of set data alone:
//   "once ankle circles had a rep in it, it matched forever"  (first logged)
//   "showing on Thoracic Extension and that doesn't even have a timer"
//   while benching                                            (first unfinished)
// The open card is the member telling us where they are. Set data is the
// fallback.

// Now runs the real function out of app.js (Dec 12 2026) instead of a copy.
import { lift, src } from './lift-from-app.mjs';
const { laPickExercise } = new Function(lift('setHasData') + '\n' + lift('laPickExercise') + '\nreturn { laPickExercise };')();
const pickExercise = (all, sets, expanded, exId, touched) => laPickExercise(all, sets, expanded, exId, touched || null);

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

// An Upper Push day: two warm-ups, then the work.
const ALL = [
  { id: 'warm1', name: 'Thoracic Extension', sets: 2 },
  { id: 'warm2', name: 'Band Pull-Apart', sets: 2 },
  { id: 'bench', name: 'Flat Barbell Bench Press', sets: 5 },
  { id: 'incline', name: 'Incline DB Press', sets: 3 },
];
const name = ex => ex && ex.name;
const full = n => new Array(n).fill({ reps: 8, weight: 135 });

// ── the reported bug: warm-ups skipped, working on bench ────────────────
t('a skipped warm-up does not own the Lock Screen',
  name(pickExercise(ALL, { bench: full(2) }, {}, null)) === 'Flat Barbell Bench Press');
t('the open card wins even before anything is logged',
  name(pickExercise(ALL, {}, { bench: true }, null)) === 'Flat Barbell Bench Press');
t('an explicit exercise id always wins',
  name(pickExercise(ALL, { bench: full(2) }, { bench: true }, 'incline')) === 'Incline DB Press');

// ── the older bug it must not reintroduce ───────────────────────────────
t('the first exercise does not pin the display once it has a rep',
  name(pickExercise(ALL, { warm1: full(1), bench: full(3) }, {}, null)) === 'Flat Barbell Bench Press');
t('progress moves the display forward',
  name(pickExercise(ALL, { warm1: full(2), bench: full(5), incline: full(1) }, {}, null)) === 'Incline DB Press');

// ── the open card is the strongest signal short of an explicit id ───────
t('an open card later in the list beats earlier logged work',
  name(pickExercise(ALL, { warm1: full(2) }, { bench: true }, null)) === 'Flat Barbell Bench Press');
t('an open card earlier in the list also wins',
  name(pickExercise(ALL, { bench: full(3) }, { warm2: true }, null)) === 'Band Pull-Apart');
t('two cards open is ambiguous, so set data decides',
  name(pickExercise(ALL, { bench: full(2) }, { warm1: true, incline: true }, null)) === 'Flat Barbell Bench Press');
t('no cards open falls back to set data',
  name(pickExercise(ALL, { incline: full(1) }, {}, null)) === 'Incline DB Press');

// ── start and end of a session ──────────────────────────────────────────
t('nothing logged and nothing open starts at the top',
  name(pickExercise(ALL, {}, {}, null)) === 'Thoracic Extension');
t('everything finished shows the last one worked, not the top',
  name(pickExercise(ALL, { warm1: full(2), warm2: full(2), bench: full(5), incline: full(3) }, {}, null)) === 'Incline DB Press');

// ── edges ───────────────────────────────────────────────────────────────
t('blank rows are not logged work',
  name(pickExercise(ALL, { bench: [{}, {}] }, {}, null)) === 'Thoracic Extension');
t('a partly filled set counts as work',
  name(pickExercise(ALL, { bench: [{ reps: 5 }] }, {}, null)) === 'Flat Barbell Bench Press');
t('an unknown exercise id falls through rather than returning nothing',
  name(pickExercise(ALL, { bench: full(1) }, {}, 'ghost')) === 'Flat Barbell Bench Press');
t('a null expanded map does not throw',
  name(pickExercise(ALL, { bench: full(1) }, null, null)) === 'Flat Barbell Bench Press');
t('an open card for an exercise no longer in the workout is ignored',
  name(pickExercise(ALL, { bench: full(1) }, { removed: true }, null)) === 'Flat Barbell Bench Press');
t('a timed exercise with seconds counts as work',
  name(pickExercise(ALL, { incline: [{ seconds: 30 }] }, {}, null)) === 'Incline DB Press');
t('a single exercise workout always picks it',
  name(pickExercise([ALL[2]], {}, {}, null)) === 'Flat Barbell Bench Press');

// ── Chad, Dec 12 2026: "it says I'm still timing my hang. I'm not." ──────
const UPULL = [
  { id: 'circles', name: 'Arm Circles', sets: 1 },
  { id: 'hang', name: 'Lat Hang Stretch', sets: 1 },
  { id: 'slide', name: 'Wall Slide', sets: 2 },
  { id: 'dl', name: 'Conventional Deadlift', sets: 5 },
  { id: 'row', name: 'Barbell Row (Pendlay)', sets: 4 },
];
t('the hang just timed, card left open: the card moves on to the next exercise',
  name(pickExercise(UPULL, { circles: full(1), hang: [{ seconds: '42' }] }, { hang: true }, null, 'hang')) === 'Wall Slide');
t('a finished card left open no longer owns the display',
  name(pickExercise(UPULL, { circles: full(1), hang: [{ seconds: '42' }] }, { hang: true }, null, null)) !== 'Lat Hang Stretch');
t('deadlift opened after the hang: deadlift',
  name(pickExercise(UPULL, { hang: [{ seconds: '42' }] }, { hang: true, dl: true }, null, 'dl')) === 'Conventional Deadlift');
t('deadlift half done: still deadlift',
  name(pickExercise(UPULL, { dl: full(3) }, {}, null, 'dl')) === 'Conventional Deadlift');
t('deadlift finished: on to the row',
  name(pickExercise(UPULL, { dl: full(5) }, {}, null, 'dl')) === 'Barbell Row (Pendlay)');
t('the last exercise finished stays on it',
  name(pickExercise(UPULL, { row: full(4) }, {}, null, 'row')) === 'Barbell Row (Pendlay)');
t('an explicit id (rest timer) still beats the last touched',
  name(pickExercise(UPULL, {}, {}, 'dl', 'hang')) === 'Conventional Deadlift');

// The card is told about more than typing.
t('opening a card moves the Lock Screen', /if \(ST\.expanded\[id\]\) liveActivityNudge\(id\);/.test(lift('toggleEx')));
t('starting a stopwatch moves it', /liveActivityNudge\(exId\)/.test(lift('startStopwatch')));
t('stopping a stopwatch moves it', /liveActivityNudge\(exId\);\s*renderFlight/.test(lift('stopStopwatch')));
t('liveActivity uses the real picker with the last touched exercise', /laPickExercise\(all, ST\.sets, ST\.expanded, exId, _laTouched\)/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

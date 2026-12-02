// Which exercise the Lock Screen card should be showing.
//
// The bug this pins: the picker used to be "the first exercise with any
// logged set", so the FIRST exercise in a workout owned the Lock Screen for
// the whole session. Chad finished ankle circles and wall slides, was on the
// goblet squat, and his Lock Screen still read "Ankle Circles + Dorsiflexion,
// SET 1 OF 1". Once ankle circles had a rep in it, it matched forever.
//
// Copy of the real picker in app.js. Keep in step.

function setHasData(x) { return !!(x && (x.reps || x.weight || x.seconds || x.height || x.distance || x.seconds_left || x.seconds_right)); }

function pickCurrent(all, sets, exId) {
  const laLogged = x => (sets[x.id] || []).filter(setHasData).length;
  const laFinished = x => { const n = laLogged(x); return n > 0 && n >= Math.max(x.sets || 1, 1); };
  return all.find(x => x.id === exId)
      || all.find(x => !laFinished(x))
      || [...all].reverse().find(x => laLogged(x) > 0)
      || all[0];
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

// Chad's actual workout, from the screenshot
const workout = [
  { id: 'ankle',  name: 'Ankle Circles + Dorsiflexion', sets: 1 },
  { id: 'goblet', name: 'Kettlebell Goblet Squat (Warmup)', sets: 2 },
  { id: 'wall',   name: 'Wall Slide', sets: 2 },
  { id: 'squat',  name: 'Back Squat', sets: 5 },
];

t('nothing logged yet shows the first exercise',
  pickCurrent(workout, {}).id === 'ankle');

t('the reported bug: finished exercises no longer pin the card',
  pickCurrent(workout, {
    ankle: [{ reps: 20 }],
    wall:  [{ reps: 10 }, { reps: 10 }],
  }).id === 'goblet');

t('a part-finished exercise is still the current one',
  pickCurrent(workout, { ankle: [{ reps: 20 }], goblet: [{ reps: 10 }] }).id === 'goblet');

t('finishing it rolls on to the next',
  pickCurrent(workout, { ankle: [{ reps: 20 }], goblet: [{ reps: 10 }, { reps: 10 }] }).id === 'wall');

t('an explicit exercise always wins, so the rest timer still owns the card',
  pickCurrent(workout, { ankle: [{ reps: 20 }] }, 'squat').id === 'squat');

t('everything finished shows the last one worked, not the first',
  pickCurrent(workout, {
    ankle:  [{ reps: 20 }],
    goblet: [{ reps: 10 }, { reps: 10 }],
    wall:   [{ reps: 10 }, { reps: 10 }],
    squat:  [{ reps: 5 }, { reps: 5 }, { reps: 5 }, { reps: 5 }, { reps: 5 }],
  }).id === 'squat');

t('empty set rows do not count as logged',
  pickCurrent(workout, { ankle: [{}, {}] }).id === 'ankle');

t('a weight-only set counts',
  pickCurrent(workout, { ankle: [{ weight: 95 }] }).id === 'goblet');

t('a timed set counts',
  pickCurrent(workout, { ankle: [{ seconds: 30 }] }).id === 'goblet');

t('a one-sided timed set counts',
  pickCurrent(workout, { ankle: [{ seconds_left: 30 }] }).id === 'goblet');

t('an exercise with no planned count needs just one set to finish',
  pickCurrent([{ id: 'a' }, { id: 'b', sets: 1 }], { a: [{ reps: 5 }] }).id === 'b');

t('logging more sets than planned still counts as finished',
  pickCurrent(workout, { ankle: [{ reps: 20 }, { reps: 20 }, { reps: 20 }] }).id === 'goblet');

t('an unknown exercise id falls through instead of throwing',
  pickCurrent(workout, { ankle: [{ reps: 20 }] }, 'nope').id === 'goblet');

t('an empty workout does not throw',
  pickCurrent([], {}) === undefined);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

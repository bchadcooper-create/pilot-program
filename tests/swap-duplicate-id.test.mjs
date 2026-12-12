// Chad, Dec 12 2026: "I did a lat hang stretch in the beginning of the
// workout, and then I have it again at the end, but it pre-filled the time
// for me. It's like a duplicate with the same entries for both." He swapped
// the warm-up's Scapular Pullup for Lat Hang Stretch; the swap took the
// catalog id the cool-down's Lat Hang Stretch already had, and sets are kept
// per id. Runs the real functions out of app.js.
import { src, lift } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const toasts = [];
const ST = { workout: null, sets: {} };
const CATALOG = [{ id: 'c_ul_l1', name: 'Lat Hang Stretch', target: '45s', inputType: 'timed', timed: true }];
const env = {
  ST, buildExerciseCatalog: () => CATALOG, showBigToast: m => toasts.push(m), renderFlight: () => {}, persistWorkoutState: () => {},
  document: { getElementById: () => null }, withRepRange: e => e, parseTargetSeconds: x => /s$/.test(x) ? 45 : 0,
  blankSetsFor: e => Array.from({ length: e.sets || 1 }, () => ({})),
  ex: (id, name, target, sets, note, timed, inputType) => ({ id, name, target, sets, note, timed: !!timed, inputType: inputType || 'reps_weight' }),
};
const fns = ['slugify', 'workoutFreeExerciseId', 'dedupeWorkoutIds', 'exFromAlternate', 'swapExercise'];
const api = new Function(...Object.keys(env), fns.map(lift).join('\n') + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));

const fresh = () => ({
  taxi: [{ id: 'c_ul_t1', name: 'Arm Circles', sets: 1 }, { id: 'c_ul_t2', name: 'Scapular Pullup', sets: 2 }],
  takeoff: [], enroute: [],
  landing: [{ id: 'c_ul_l1', name: 'Lat Hang Stretch', sets: 1, timed: true, inputType: 'timed' }],
});

// The reported case.
ST.workout = fresh(); ST.sets = { c_ul_l1: [{}] };
api.swapExercise('c_ul_t2', { name: 'Lat Hang Stretch', target: '3×30s', note: 'Grip and decompression.', inputType: 'timed' });
const warm = ST.workout.taxi[1], cool = ST.workout.landing[0];
t('the warm-up slot is now Lat Hang Stretch', warm.name === 'Lat Hang Stretch');
t('it has its own id, not the cool-down one', warm.id !== cool.id, [warm.id, cool.id]);
ST.sets[warm.id][0].seconds = '42';
t('logging the warm-up hang leaves the cool-down hang empty', !(ST.sets[cool.id] && ST.sets[cool.id][0] && ST.sets[cool.id][0].seconds));
t('its history still links by name (numbered swap ids resolve to the name)', src.includes("replace(/^(swap\\d*|inj|jm)_/, '')") && src.includes("/^(swap\\d*|inj)_/.test(id)"));

// A swap into a slot that is free keeps the catalog id, so history links as before.
ST.workout = fresh(); ST.workout.landing = []; ST.sets = {};
api.swapExercise('c_ul_t2', { name: 'Lat Hang Stretch', target: '45s', inputType: 'timed' });
t('no clash: the catalog id is kept', ST.workout.taxi[1].id === 'c_ul_l1');
t('swapping a slot for itself keeps its id', api.workoutFreeExerciseId('c_ul_l1', 'Lat Hang Stretch', 'c_ul_l1', { landing: [{ id: 'c_ul_l1' }] }) === 'c_ul_l1');

// A third copy gets a third id.
const wk3 = { taxi: [{ id: 'a' }], takeoff: [], enroute: [], landing: [{ id: 'swap2_lat_hang_stretch' }, { id: 'c_ul_l1' }] };
t('a third copy gets a third id', api.workoutFreeExerciseId('c_ul_l1', 'Lat Hang Stretch', null, wk3) === 'swap3_lat_hang_stretch');

// Repairing Chad's saved workout: first copy keeps its id and its 42 s.
const saved = fresh(); saved.taxi[1] = { id: 'c_ul_l1', name: 'Lat Hang Stretch', sets: 1 };
const sets = { c_ul_l1: [{ seconds: '42' }] }, expanded = { c_ul_l1: true };
t('a saved workout with a shared id is repaired', api.dedupeWorkoutIds(saved, sets, expanded) === true);
t('the first copy keeps the id and the 42 s', saved.taxi[1].id === 'c_ul_l1' && sets.c_ul_l1[0].seconds === '42');
t('the later copy gets its own id and empty sets', saved.landing[0].id !== 'c_ul_l1' && sets[saved.landing[0].id] && !sets[saved.landing[0].id][0].seconds, saved.landing[0].id);
t('and starts folded', expanded[saved.landing[0].id] === false);
t('a clean workout is left alone', api.dedupeWorkoutIds(fresh(), {}, {}) === false);
t('restore repairs, then saves', /\/\/ Last, so the save below writes back everything restored above\.\n\s*if \(dedupeWorkoutIds\(ST\.workout, ST\.sets, ST\.expanded\)\) persistWorkoutState\(\);/.test(src));
t('a new workout is checked when it starts', /dedupeWorkoutIds\(wk, null, null\);\n\s*ST\.workout = wk;/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

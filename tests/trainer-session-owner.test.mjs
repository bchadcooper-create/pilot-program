// Self-contained: app.js is a browser script, not a module, so the logic
// under test is duplicated here. Keep in sync with app.js.
//
// Guards the Dec 2 2026 bug: a session logged for a client saved to the
// TRAINER's own account because ST.trainingFor lived only in memory while
// the workout was restored from localStorage.

const WORKOUT_STATE_KEY = 'fcf_inprogress_workout';
let store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};

function persist(ST) {
  if (!ST.workout) { localStorage.removeItem(WORKOUT_STATE_KEY); return; }
  localStorage.setItem(WORKOUT_STATE_KEY, JSON.stringify({
    workout: ST.workout, sets: ST.sets, muscleGroup: ST.muscleGroup,
    workoutStartedAt: ST.workoutStartedAt,
    trainingFor: ST.trainingFor || null,
    savedAt: Date.now(),
  }));
}

function restore(ST) {
  try {
    const raw = localStorage.getItem(WORKOUT_STATE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (Date.now() - saved.savedAt > 18 * 60 * 60 * 1000) { localStorage.removeItem(WORKOUT_STATE_KEY); return false; }
    ST.sets = saved.sets || {};
    ST.workout = saved.workout;
    ST.muscleGroup = saved.muscleGroup;
    ST.workoutStartedAt = saved.workoutStartedAt || saved.savedAt;
    ST.trainingFor = saved.trainingFor || null;
    return true;
  } catch (e) { return false; }
}

function storedWorkoutOwner() {
  try {
    const raw = localStorage.getItem(WORKOUT_STATE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const t = saved && saved.trainingFor;
    return (t && t.id) ? t : null;
  } catch (e) { return null; }
}

// Where setTheChocks sends the session: 'client' or 'self'.
function finishDestination(ST) {
  const owner = ST.trainingFor || storedWorkoutOwner();
  return owner ? { to: 'client', who: owner } : { to: 'self' };
}

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };
const CLIENT = { id: 'uuid-capt', name: 'Capt Coop' };
const reset = () => { store = {}; };

// --- the reported bug ---
reset();
let ST = { workout: { taxi: [] }, sets: { a: [{ reps: 5 }] }, muscleGroup: 'Upper Push', trainingFor: CLIENT };
persist(ST);
let reloaded = {};                             // a reload wipes memory entirely
restore(reloaded);
t('a reload keeps the client on the restored workout', reloaded.trainingFor && reloaded.trainingFor.id === 'uuid-capt');
t('a reloaded client session still goes to the client', finishDestination(reloaded).to === 'client');
t('the right client is named after a reload', finishDestination(reloaded).who.name === 'Capt Coop');
t('the workout itself still restores', reloaded.muscleGroup === 'Upper Push');
t('the logged sets still restore', reloaded.sets.a[0].reps === 5);

// --- the second guard: memory lost, storage intact ---
reset();
persist({ workout: { taxi: [] }, sets: {}, trainingFor: CLIENT });
t('an empty ST still routes to the client via storage', finishDestination({}).to === 'client');
t('a null trainingFor in memory still routes to the client', finishDestination({ trainingFor: null }).to === 'client');

// --- a solo workout must never be diverted ---
reset();
persist({ workout: { taxi: [] }, sets: {}, trainingFor: null });
t('a solo workout saves to self', finishDestination({}).to === 'self');
let solo = {};
restore(solo);
t('a restored solo workout has no owner', solo.trainingFor === null);
t('a restored solo workout saves to self', finishDestination(solo).to === 'self');

// --- stopping mid-session really stops ---
reset();
ST = { workout: { taxi: [] }, sets: {}, trainingFor: CLIENT };
persist(ST);
ST.trainingFor = null;                          // trainerExitSession
persist(ST);
t('stopping clears the owner from storage too', storedWorkoutOwner() === null);
t('stopping sends the rest to self', finishDestination(ST).to === 'self');

// --- edges ---
reset();
t('no stored workout has no owner', storedWorkoutOwner() === null);
t('no stored workout saves to self', finishDestination({}).to === 'self');
store[WORKOUT_STATE_KEY] = 'not json';
t('corrupt storage does not throw', storedWorkoutOwner() === null);
t('corrupt storage saves to self rather than failing', finishDestination({}).to === 'self');
t('corrupt storage does not restore', restore({}) === false);
store[WORKOUT_STATE_KEY] = JSON.stringify({ savedAt: Date.now(), trainingFor: { name: 'No id' } });
t('an owner with no id is not an owner', storedWorkoutOwner() === null);
store[WORKOUT_STATE_KEY] = JSON.stringify({ savedAt: Date.now(), trainingFor: {} });
t('an empty owner object is not an owner', storedWorkoutOwner() === null);
reset();
persist({ workout: { taxi: [] }, sets: {}, trainingFor: CLIENT });
store[WORKOUT_STATE_KEY] = JSON.stringify(Object.assign(JSON.parse(store[WORKOUT_STATE_KEY]), { savedAt: Date.now() - 19 * 3600 * 1000 }));
t('a stale workout does not restore', restore({}) === false);
t('a stale workout is cleared from storage', store[WORKOUT_STATE_KEY] === undefined);

// --- state written before this fix shipped ---
reset();
store[WORKOUT_STATE_KEY] = JSON.stringify({ workout: { taxi: [] }, sets: {}, muscleGroup: 'Legs', savedAt: Date.now() });
let old = {};
t('an older stored workout still restores', restore(old) === true);
t('an older stored workout has no owner and saves to self', finishDestination(old).to === 'self');

// --- memory wins when both are present and agree ---
reset();
persist({ workout: { taxi: [] }, sets: {}, trainingFor: CLIENT });
t('memory is used when present', finishDestination({ trainingFor: CLIENT }).who.id === 'uuid-capt');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

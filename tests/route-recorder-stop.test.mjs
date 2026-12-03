// Dec 3 2026. Chad, testing background location for the App Store rejection:
// "even after I removed the workout and discarded it, that it was still
// recording."
//
// He was right. RouteRecorder keeps the GPS running until it is told to
// stop, and there were two ways to leave it running with nothing on screen:
//
//  1. stopStopwatch only sent 'stop' inside `if (found && ... && startedTs)`.
//     Remove the exercise from the workout while its stopwatch runs and
//     findWorkoutEx returns null, so no stop was ever sent.
//  2. removeCatalogExercise and deleteCustomExercise filtered the exercise
//     out and never touched the recorder at all, leaving a timer running on
//     a card the member can no longer see to stop.
//
// A fitness app silently holding GPS with no workout on screen is a battery
// problem and a privacy problem, and would be a fair reason for App Review
// to object on its own.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

function harness({ exerciseStillInWorkout = true, inputType = 'timed_distance', startedTs = 1000 } = {}) {
  const sent = [];
  const ST = {
    workout: { taxi: [], takeoff: [], enroute: [], landing: [] },
    sets: {}, customExercises: [],
    stopwatch: { active: true, seconds: 11, exId: 'run1', side: null, interval: 42, startTs: startedTs },
  };
  if (exerciseStillInWorkout) ST.workout.enroute.push({ id: 'run1', name: 'Outdoor Run', inputType });
  const findWorkoutEx = id => {
    for (const ph of ['taxi','takeoff','enroute','landing']) {
      const e = ST.workout[ph].find(x => x.id === id);
      if (e) return { exItem: e, phase: ph };
    }
    return null;
  };
  const routeRecorderSend = (action, exId, discard) => { sent.push({ action, exId: exId || '', discard: !!discard }); return true; };

  // stopStopwatch, reduced to the branch under test.
  function stopStopwatch(exId) {
    const found = findWorkoutEx(exId);
    const ts = ST.stopwatch.startTs;
    if (found && found.exItem.inputType === 'timed_distance' && ts) {
      routeRecorderSend('stop', exId);
    } else {
      routeRecorderSend('stop', '', true);
    }
    ST.stopwatch = { active: false, seconds: 0, exId: null, side: null, interval: null, startTs: null };
  }
  function endRecordingForRemovedExercise(exId) {
    if (ST.stopwatch && ST.stopwatch.active && ST.stopwatch.exId === exId) {
      ST.stopwatch = { active: false, seconds: 0, exId: null, side: null, interval: null, startTs: null };
    }
    routeRecorderSend('stop', '', true);
  }
  function removeCatalogExercise(exId) {
    endRecordingForRemovedExercise(exId);
    for (const ph of ['taxi','takeoff','enroute','landing']) ST.workout[ph] = ST.workout[ph].filter(e => e.id !== exId);
    delete ST.sets[exId];
  }
  return { ST, sent, stopStopwatch, removeCatalogExercise, endRecordingForRemovedExercise,
           stops: () => sent.filter(m => m.action === 'stop') };
}

// ── The normal path still attaches the route to its exercise ─────────────
{
  const h = harness();
  h.stopStopwatch('run1');
  t('stopping a run sends exactly one stop', h.stops().length === 1);
  t('it names the exercise so the route attaches', h.stops()[0].exId === 'run1');
  t('it is not discarded', h.stops()[0].discard === false);
}

// ── The bug: exercise removed while the stopwatch was running ────────────
{
  const h = harness({ exerciseStillInWorkout: false });
  h.stopStopwatch('run1');
  t('a stop is still sent when the exercise is gone', h.stops().length === 1);
  t('and it is discarded, since there is nothing to attach to', h.stops()[0].discard === true);
  t('no orphan exercise id is sent', h.stops()[0].exId === '');
}

// ── Removing the exercise ends the recording there and then ──────────────
{
  const h = harness();
  h.removeCatalogExercise('run1');
  t('removing an exercise stops the recorder', h.stops().length === 1);
  t('the stop is a discard', h.stops()[0].discard === true);
  t('the running stopwatch is cleared too', h.ST.stopwatch.active === false);
  t('no stale exercise id is left on the stopwatch', h.ST.stopwatch.exId === null);
  t('the exercise really is gone from the workout', h.ST.workout.enroute.length === 0);
}

// ── Removing a DIFFERENT exercise must not clear the running stopwatch ───
{
  const h = harness();
  h.ST.workout.enroute.push({ id: 'other', name: 'Plank', inputType: 'timed' });
  h.removeCatalogExercise('other');
  t('the unrelated stopwatch keeps running', h.ST.stopwatch.active === true);
  t('and it still belongs to the run', h.ST.stopwatch.exId === 'run1');
}

// ── Other shapes that must not leave the GPS on ──────────────────────────
{
  const h = harness({ inputType: 'timed' }); // a plank, not a run
  h.stopStopwatch('run1');
  t('a non-distance exercise still sends a stop', h.stops().length === 1);
  t('and discards it', h.stops()[0].discard === true);
}
{
  const h = harness({ startedTs: null }); // restored session with no start time
  h.stopStopwatch('run1');
  t('a missing start time still sends a stop', h.stops().length === 1);
  t('and discards it', h.stops()[0].discard === true);
}

// ── Whatever happens, a stop is always sent ──────────────────────────────
{
  for (const inWorkout of [true, false]) {
    for (const it of ['timed_distance', 'timed', 'reps_only', undefined]) {
      for (const ts of [1000, null]) {
        const h = harness({ exerciseStillInWorkout: inWorkout, inputType: it, startedTs: ts });
        h.stopStopwatch('run1');
        t(`stop always sent (inWorkout=${inWorkout} type=${it} ts=${ts})`, h.stops().length === 1);
      }
    }
  }
}

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  const stopFn = src.slice(src.indexOf('function stopStopwatch'), src.indexOf('// ─── NSDR TIMER'));
  t('stopStopwatch was located', stopFn.length > 200);
  t('it has an else that still stops the recorder', /\} else \{\s*routeRecorderSend\('stop', '', true\);/.test(stopFn));
  t('the happy path still names the exercise', /routeRecorderSend\('stop', exId\)/.test(stopFn));

  t('there is a shared helper for removals', src.includes('function endRecordingForRemovedExercise'));
  const helper = src.slice(src.indexOf('function endRecordingForRemovedExercise'), src.indexOf('function removeCatalogExercise'));
  t('the helper discards the recording', /routeRecorderSend\('stop', '', true\)/.test(helper));
  t('the helper clears the interval', /clearInterval/.test(helper));
  t('the helper only clears the matching stopwatch', /ST\.stopwatch\.exId === exId/.test(helper));

  const rm = src.slice(src.indexOf('function removeCatalogExercise'), src.indexOf('function removeCatalogExercise') + 400);
  // Guard the -1 case: a missing call would make indexOf return -1, and
  // -1 < anything is true, so the ordering check alone would pass.
  const iEnd = rm.indexOf('endRecordingForRemovedExercise');
  const iFilter = rm.indexOf('ST.workout[k].filter');
  t('removeCatalogExercise calls the helper at all', iEnd >= 0);
  t('removeCatalogExercise calls it before gutting the workout', iEnd >= 0 && iFilter > iEnd);
  const del = src.slice(src.indexOf('async function deleteCustomExercise'), src.indexOf('async function deleteCustomExercise') + 400);
  t('deleteCustomExercise calls it too', del.includes('endRecordingForRemovedExercise'));

  // Discarding a whole workout already handled this; make sure it still does.
  const clear = src.slice(src.indexOf('function clearWorkoutState'), src.indexOf('function clearWorkoutState') + 400);
  t('discarding a workout still stops the recorder', /routeRecorderSend\('stop', '', true\)/.test(clear));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

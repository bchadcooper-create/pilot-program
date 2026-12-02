// Self-contained: app.js is a browser script, not a module, so the functions
// under test are duplicated here. Keep in sync with app.js.
function setHasData(x) { return !!(x && (x.reps || x.weight || x.seconds || x.height || x.distance || x.seconds_left || x.seconds_right)); }

function sessionNameIndex(sessions, catalogIdx) {
  const idx = Object.assign({}, catalogIdx || {});
  (sessions || []).forEach(sn => {
    const snap = (sn && sn.session_data && sn.session_data.workoutSnapshot) || {};
    ['taxi', 'takeoff', 'enroute', 'landing'].forEach(ph => {
      ((snap && snap[ph]) || []).forEach(e => {
        if (e && e.id && e.name && !idx[e.id]) idx[e.id] = e.name;
      });
    });
  });
  return idx;
}

function weekRecap(sessions, nowMs, nameIdx, unit) {
  const cut = nowMs - 7 * 24 * 3600 * 1000;
  const items = [];
  let minutes = 0, withTrainer = 0, lastSeen = null;
  (sessions || []).forEach(sn => {
    const t = Date.parse(sn && sn.started_at);
    if (!isFinite(t)) return;
    if (lastSeen === null || t > lastSeen) lastSeen = t;
    if (t <= cut) return;
    const d = (sn && sn.session_data) || {};
    const sets = d.sets || {};
    const names = [];
    let best = null;
    Object.keys(sets).forEach(exId => {
      const done = (sets[exId] || []).filter(setHasData);
      if (!done.length) return;
      names.push((nameIdx && nameIdx[exId]) || exId);
      done.forEach(x => {
        const w = Number(x.weight);
        if (w > 0 && (!best || w > best.weight)) {
          best = { weight: w, reps: x.reps, name: (nameIdx && nameIdx[exId]) || exId };
        }
      });
    });
    if (!names.length) return;
    const mins = Number(d.durationMinutes) || 0;
    minutes += mins;
    const logged = Object.prototype.hasOwnProperty.call(d, 'trainer_note');
    if (logged) withTrainer++;
    items.push({
      when: sn.started_at,
      group: d.muscle_group || 'Workout',
      minutes: mins,
      names,
      best: best ? best.name + ' ' + best.weight + ' ' + (unit || 'lb') + ' x ' + (best.reps || '?') : null,
      withTrainer: logged,
    });
  });
  return { items, count: items.length, minutes, withTrainer, lastSeen };
}

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };
const NOW = Date.parse('2026-12-02T16:00:00Z');
const ago = h => new Date(NOW - h * 3600 * 1000).toISOString();

// --- sessionNameIndex ---
const snapSessions = [
  { session_data: { workoutSnapshot: { taxi: [], enroute: [{ id: 'oura_yardwork', name: 'Yardwork (via Oura)' }], landing: [], takeoff: [] } } },
  { session_data: { workoutSnapshot: { taxi: [{ id: 'c_lb_t2', name: 'Ankle Circles + Dorsiflexion' }], enroute: [{ id: 'x_ellip', name: 'Elliptical Intervals' }] } } },
];
let idx = sessionNameIndex(snapSessions, { c_lb_t2: 'Ankle Circles + Dorsiflexion' });
t('snapshot names an Oura id the catalog never had', idx.oura_yardwork === 'Yardwork (via Oura)');
t('snapshot names a cardio id outside the WORKOUTS walk', idx.x_ellip === 'Elliptical Intervals');
t('catalog entry survives', idx.c_lb_t2 === 'Ankle Circles + Dorsiflexion');
t('catalog wins over a later snapshot for the same id',
  sessionNameIndex([{ session_data: { workoutSnapshot: { taxi: [{ id: 'a', name: 'Snapshot' }] } } }], { a: 'Catalog' }).a === 'Catalog');
t('newest session wins between two snapshots',
  sessionNameIndex([
    { session_data: { workoutSnapshot: { taxi: [{ id: 'a', name: 'New' }] } } },
    { session_data: { workoutSnapshot: { taxi: [{ id: 'a', name: 'Old' }] } } },
  ], {}).a === 'New');
t('no sessions is an empty index', Object.keys(sessionNameIndex([], {})).length === 0);
t('null sessions does not throw', Object.keys(sessionNameIndex(null, null)).length === 0);
t('a snapshot entry with no name is skipped', sessionNameIndex([{ session_data: { workoutSnapshot: { taxi: [{ id: 'z' }] } } }], {}).z === undefined);
t('a session with no snapshot does not throw', Object.keys(sessionNameIndex([{ session_data: {} }], {})).length === 0);

// --- weekRecap ---
const NAMES = { c_lb_to1: 'Back Squat', c_lb_e1: 'Leg Press', oura_yardwork: 'Yardwork (via Oura)' };
const sessions = [
  { started_at: ago(14), session_data: { muscle_group: 'Lower Body', durationMinutes: 38, trainer_note: 'good depth',
      sets: { c_lb_to1: [{ reps: 8, weight: 185 }, { reps: 6, weight: 205 }], c_lb_e1: [{ reps: 6, weight: 610 }] } } },
  { started_at: ago(26), session_data: { muscle_group: 'Cardio', durationMinutes: 19,
      sets: { oura_yardwork: [{ seconds: 1140 }] } } },
  { started_at: ago(200), session_data: { muscle_group: 'Push-ups', durationMinutes: 1,
      sets: { c_up_er10: [{ reps: 15 }] } } },   // 8 days ago, outside the window
];

let r = weekRecap(sessions, NOW, NAMES, 'lb');
t('only the last 7 days are counted', r.count === 2);
t('minutes are summed over the window only', r.minutes === 57);
t('a trainer-logged session is attributed', r.withTrainer === 1);
t('trainer_note present marks the session', r.items[0].withTrainer === true);
t('a client-logged session is not attributed', r.items[1].withTrainer === false);
t('the heaviest set across the session is the headline', r.items[0].best === 'Leg Press 610 lb x 6');
t('heaviest wins across exercises, not first seen', r.items[0].best.indexOf('Back Squat') === -1);
t('a session with no weights has no best line', r.items[1].best === null);
t('names resolve through the index', r.items[1].names[0] === 'Yardwork (via Oura)');
t('an unknown id falls back to the raw id',
  weekRecap([{ started_at: ago(1), session_data: { sets: { mystery: [{ reps: 5 }] } } }], NOW, {}, 'lb').items[0].names[0] === 'mystery');
t('lastSeen looks past the window', r.lastSeen === Date.parse(sessions[0].started_at));
t('order is preserved newest first', Date.parse(r.items[0].when) > Date.parse(r.items[1].when));

// Edges
const empty = weekRecap([], NOW, NAMES, 'lb');
t('no sessions is an empty recap', empty.count === 0 && empty.minutes === 0);
t('no sessions has no lastSeen', empty.lastSeen === null);
t('null sessions does not throw', weekRecap(null, NOW, NAMES, 'lb').count === 0);
t('an all-blank session is not a workout',
  weekRecap([{ started_at: ago(1), session_data: { muscle_group: 'X', durationMinutes: 40, sets: { a: [{}, {}] } } }], NOW, NAMES, 'lb').count === 0);
t('a blank session still counts for lastSeen',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{}] } } }], NOW, NAMES, 'lb').lastSeen !== null);
t('a blank session adds no minutes',
  weekRecap([{ started_at: ago(1), session_data: { durationMinutes: 40, sets: { a: [{}] } } }], NOW, NAMES, 'lb').minutes === 0);
t('a session with no sets key is skipped',
  weekRecap([{ started_at: ago(1), session_data: { muscle_group: 'X' } }], NOW, NAMES, 'lb').count === 0);
t('an unparseable date is skipped, not NaN',
  weekRecap([{ started_at: 'not a date', session_data: { sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').count === 0);
t('a missing muscle_group falls back to a label',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').items[0].group === 'Workout');
t('a missing duration is zero, not NaN',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').minutes === 0);
t('exactly 7 days old is outside the window',
  weekRecap([{ started_at: ago(168), session_data: { sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').count === 0);
t('just inside 7 days is counted',
  weekRecap([{ started_at: ago(167), session_data: { sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').count === 1);
t('a null trainer_note still means the trainer logged it',
  weekRecap([{ started_at: ago(1), session_data: { trainer_note: null, sets: { a: [{ reps: 1 }] } } }], NOW, NAMES, 'lb').withTrainer === 1);
t('the unit is carried into the best line',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ reps: 5, weight: 100 }] } } }], NOW, NAMES, 'kg').items[0].best.indexOf('kg') > -1);
t('a weighted set with no reps still reads',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ weight: 100 }] } } }], NOW, NAMES, 'lb').items[0].best.indexOf('x ?') > -1);
t('zero weight is not a best', weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ reps: 5, weight: 0 }] } } }], NOW, NAMES, 'lb').items[0].best === null);
t('a blank row inside a worked exercise is ignored',
  weekRecap([{ started_at: ago(1), session_data: { sets: { a: [{ reps: 5, weight: 100 }, {}] } } }], NOW, NAMES, 'lb').items[0].best === 'a 100 lb x 5');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

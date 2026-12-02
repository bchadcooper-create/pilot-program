// "What did he lift last time?" is the one thing a trainer needs mid-session,
// and it is harder than it looks.
//
// Sets are stored keyed by EXERCISE ID, not name, and the same lift has
// different ids in different templates: Back Squat is c_lb_to1 in the Lower
// Body workout and c_fb_to1 in Full Body. Matching on id would tell a trainer
// his client had never squatted when they squatted on Tuesday. So the lookup
// resolves ids to names first and groups on the name.
//
// Copies of the real helpers in app.js. Keep in step.

function setHasData(x) { return !!(x && (x.reps || x.weight || x.seconds || x.height || x.distance || x.seconds_left || x.seconds_right)); }

function buildExerciseNameIndex(workouts) {
  const idx = {};
  Object.values(workouts || {}).forEach(byGroup => {
    Object.values(byGroup || {}).forEach(w => {
      ['taxi', 'takeoff', 'enroute', 'landing'].forEach(phase => {
        (w && w[phase] || []).forEach(e => { if (e && e.id && e.name) idx[e.id] = e.name; });
      });
    });
  });
  return idx;
}

// sessions must arrive newest first
function lastPerformanceByName(sessions, nameIndex) {
  const out = {};
  (sessions || []).forEach(s => {
    const sets = (s && s.session_data && s.session_data.sets) || {};
    Object.keys(sets).forEach(exId => {
      const name = (nameIndex && nameIndex[exId]) || exId;
      if (out[name]) return;                       // a newer session already won
      const done = (sets[exId] || []).filter(setHasData);
      if (!done.length) return;                    // empty rows are not a performance
      out[name] = { when: s.started_at, sets: done };
    });
  });
  return out;
}

function formatLastPerformance(entry, unit) {
  if (!entry || !entry.sets || !entry.sets.length) return null;
  const weighted = entry.sets.filter(s => Number(s.weight) > 0);
  if (weighted.length) {
    const top = weighted.reduce((a, b) => (Number(b.weight) > Number(a.weight) ? b : a));
    return weighted.length + ' sets, best ' + top.weight + ' ' + (unit || 'lb') + ' x ' + (top.reps || '?');
  }
  const reps = entry.sets.filter(s => Number(s.reps) > 0);
  if (reps.length) return reps.length + ' sets, ' + reps.map(s => s.reps).join('/') + ' reps';
  const secs = entry.sets.filter(s => Number(s.seconds) > 0);
  if (secs.length) return secs.length + ' sets, ' + secs[0].seconds + 's';
  return null;
}

const WORKOUTS = {
  comm: {
    'Lower Body': { taxi: [{ id: 'c_lb_t2', name: 'Ankle Circles + Dorsiflexion' }],
                    takeoff: [{ id: 'c_lb_to1', name: 'Back Squat' }], enroute: [], landing: [] },
    'Full Body':  { taxi: [], takeoff: [{ id: 'c_fb_to1', name: 'Back Squat' }], enroute: [], landing: [] },
  },
  room: {
    'Lower Body': { taxi: [], takeoff: [], enroute: [{ id: 'r_lb_er1', name: 'Single Leg Split Squat' }], landing: [] },
  },
};

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const idx = buildExerciseNameIndex(WORKOUTS);

t('the index finds exercises in every phase', Object.keys(idx).length === 4);
t('ids resolve to names', idx['c_lb_to1'] === 'Back Squat');
t('an empty catalog does not throw', Object.keys(buildExerciseNameIndex(null)).length === 0);

// The whole reason this works by name.
t('the same lift under two different ids is one exercise',
  idx['c_lb_to1'] === idx['c_fb_to1']);

const sessions = [
  { started_at: '2026-11-28', session_data: { sets: { c_fb_to1: [{ reps: '5', weight: '225' }] } } },
  { started_at: '2026-11-20', session_data: { sets: { c_lb_to1: [{ reps: '5', weight: '205' }] } } },
  { started_at: '2026-09-02', session_data: { sets: { r_lb_er1: [{ reps: '12' }, { reps: '12' }] } } },
];

t('a Back Squat logged in Full Body counts as a Back Squat',
  lastPerformanceByName(sessions, idx)['Back Squat'].sets[0].weight === '225');

t('the most recent session wins',
  lastPerformanceByName(sessions, idx)['Back Squat'].when === '2026-11-28');

t('a lift from months ago is still found',
  lastPerformanceByName(sessions, idx)['Single Leg Split Squat'].when === '2026-09-02');

t('an exercise never done is simply absent',
  lastPerformanceByName(sessions, idx)['Deadlift'] === undefined);

t('blank set rows are not a performance',
  lastPerformanceByName([{ started_at: '2026-12-01', session_data: { sets: { c_lb_to1: [{ reps: '', weight: '' }] } } }].concat(sessions), idx)['Back Squat'].when === '2026-11-28');

t('an unknown id falls back to the id rather than vanishing',
  lastPerformanceByName([{ started_at: '2026-12-01', session_data: { sets: { mystery_x: [{ reps: '5' }] } } }], idx)['mystery_x'] !== undefined);

t('a session with no sets does not throw',
  Object.keys(lastPerformanceByName([{ started_at: '2026-12-01', session_data: {} }], idx)).length === 0);

t('no sessions at all does not throw',
  Object.keys(lastPerformanceByName(null, idx)).length === 0);

// Formatting
t('a weighted lift reports the heaviest set',
  formatLastPerformance({ sets: [{ reps: '5', weight: '205' }, { reps: '3', weight: '225' }] }, 'lb') === '2 sets, best 225 lb x 3');

t('a bodyweight lift reports reps',
  formatLastPerformance({ sets: [{ reps: '12' }, { reps: '10' }] }) === '2 sets, 12/10 reps');

t('a timed hold reports seconds',
  formatLastPerformance({ sets: [{ seconds: '45' }] }) === '1 sets, 45s');

t('nothing logged formats as nothing', formatLastPerformance({ sets: [] }) === null);
t('a missing entry formats as nothing', formatLastPerformance(null) === null);

t('kg is respected',
  formatLastPerformance({ sets: [{ reps: '5', weight: '100' }] }, 'kg') === '1 sets, best 100 kg x 5');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

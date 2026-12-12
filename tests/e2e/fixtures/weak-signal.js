// Data for the weak-signal browser run: a Pro member who has trained this
// week and deadlifted 315 on Nov 4, shaped like Chad's account on Dec 12
// 2026 when the slow-network bugs showed up. No real person's data.
function daysAgo(n, hour) { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(hour || 9, 0, 0, 0); return d.toISOString(); }
const USER_ID = '00000000-0000-4000-8000-00000000e2e1';
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'weak-signal@e2e.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: daysAgo(90) };

function session(n, key, workoutKey, sets, env) {
  const date = daysAgo(n, 17);
  return { user_id: USER_ID, session_key: key, started_at: date, workout_key: workoutKey,
    session_data: { env: env || 'comm', date, goal: 'strength', muscleGroup: workoutKey, sets } };
}

module.exports = {
  user,
  rpc: { is_trainer: false, my_trainer_invites: [], my_trainers: [] },
  tables: {
    user_profiles: [{ user_id: USER_ID, profile_data: {
      age: 44, sex: 'male', goal: 'muscle', level: 'intermediate', theme: 'dark', heightIn: 71, lastWeight: 188,
      homeBase: 'PHX', units: { water: 'L', weight: 'lb', distance: 'mi' }, injuries: [], medications: [], medsSkipped: true,
      trackHydration: true, trackNutrition: true, customExercises: [], textSize: 'medium',
      nutritionGoals: { mode: 'maintain', calories: 2600, protein: 180, carbs: 280, fat: 85 },
    } }],
    subscriptions: [{ user_id: USER_ID, tier: 'pro', status: 'active', current_period_end: '2031-01-01T00:00:00+00:00', source: 'promo' }],
    workout_sessions: [
      session(38, 'k-dl', 'Lower Body', { c_ul_to1: [{ reps: '6', weight: '225' }, { reps: '3', weight: '315' }, { reps: '3', weight: '295' }] }),
      session(2, 'k-up', 'Upper Push', { c_up_to1: [{ reps: '8', weight: '185' }, { reps: '8', weight: '185' }] }, 'room'),
      session(1, 'k-pull', 'Upper Pull', { c_ul_er1: [{ reps: '10', weight: '140' }] }),
    ],
    meal_logs: [],
    medication_logs: [],
    weight_log: [{ user_id: USER_ID, weight_lb: 188, logged_at: daysAgo(3) }],
    crew_profiles: [{ user_id: USER_ID, callsign: 'WEAKSIG', base: 'PHX', founding_crew: false }],
  },
};

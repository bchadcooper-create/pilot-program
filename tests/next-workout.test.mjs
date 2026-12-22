// The second visit (Dec 22 2026): half of everyone who logged a workout logged
// one. Lifts the real functions out of app.js.
import { src, lift, liftConst } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const NOW = new Date(2026, 11, 22, 12, 0);   // a Tuesday
const ago = (n, h) => new Date(2026, 11, 22 - n, h || 17, 0).toISOString();
const s = (n, mg, extra) => Object.assign({ date: ago(n), muscle_group: mg, env: 'room', sets: {} }, extra);
const fns = ['memberSessions', 'starterSessionsDone', 'nextFlightVisible', 'lastWorkoutWhen', 'isSessionOnLocalDay', 'localDateStr', 'isRotationStep', 'lastMajorSessions', 'getRecommendedNext', 'applyScheduleEnvironmentSuggestion', 'trainingWeekHtml', 'weekStartStr', 'shiftDateStr'];
function world(st, events) {
  const ST = Object.assign({ user: { id: 'u' }, sessionsKnown: true, sessionCache: [], goal: 'longevity', level: 'intermediate', env: 'comm' }, st);
  const env = { ST, localStorage: { getItem: () => null }, ENV_PIN_KEY: 'x', crewEsc: x => x, getActiveSchedule: () => ({ events: events || [] }), WORKOUTS: { comm: {}, hotel: {}, room: {}, band: {} },
    GOALS: { longevity: { order: ['Lower Body', 'Upper Pull'] }, chest: { order: ['Upper Push', 'Lower Body'] } }, walkingFirstNext: () => 'Walk', runnerNext: () => ({ group: 'Run' }), isRunner: () => ST.goal === 'runner',
    inferCurrentLayover: () => ({ airport: 'SEA' }) };
  const code = [liftConst('NON_ROTATING_GROUPS'), liftConst('NEXT_FLIGHT_MAX'), ...fns.map(lift)].join('\n');
  return { ST, ...new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env)) };
}
{
  const once = world({ sessionCache: [s(2, 'Starter Strength')] });
  t('trained once: asked where they are again', once.nextFlightVisible(NOW));
  t('and still offered the beginner session, not a leg day', once.getRecommendedNext() === 'Starter Strength', once.getRecommendedNext());
  t('trained today: left alone', !world({ sessionCache: [s(0, 'Starter Strength', { date: new Date(2026, 11, 22, 8).toISOString() })] }).nextFlightVisible(NOW));
  t('never trained: the first question, not this one', !world({}).nextFlightVisible(NOW));
  t('a failed read never shows it', !world({ sessionsKnown: false, sessionCache: [s(2, 'Starter Strength')] }).nextFlightVisible(NOW));
  t('someone who picked a goal gets their plan', !world({ goalPicked: true, sessionCache: [s(2, 'Starter Strength')] }).nextFlightVisible(NOW));
  t('someone already doing real sessions is not sent back', !world({ sessionCache: [s(4, 'Lower Body'), s(2, 'Starter Strength')] }).nextFlightVisible(NOW));
  t('it steps aside after ' + 6, !world({ sessionCache: [1, 2, 3, 4, 5, 6, 7].map(n => s(n, 'Walk')) }).nextFlightVisible(NOW));
  t('a ring import is not a workout they did here', !world({ sessionCache: [s(2, 'Cardio', { importedFromOura: true })] }).nextFlightVisible(NOW));
  t('nor for a trainer logging a client', !world({ trainingFor: { id: 'c' }, sessionCache: [s(2, 'Walk')] }).nextFlightVisible(NOW));
}
{
  t('no goal and no history: the short session', world({}).getRecommendedNext() === 'Starter Strength');
  t('a picked goal rotates as before', world({ goalPicked: true, goal: 'chest' }).getRecommendedNext() === 'Upper Push');
  t('history without a goal rotates as before', world({ sessionCache: [s(2, 'Lower Body')] }).getRecommendedNext() === 'Upper Pull');
}
{
  const w = world({ sessionCache: [s(9, 'Lower Body', { env: 'band' }), s(2, 'Walk', { env: 'comm' })] });
  w.applyScheduleEnvironmentSuggestion();
  t('no schedule: the place of the last strength session', w.ST.env === 'band', w.ST.env);
  const v = world({ sessionCache: [s(9, 'Lower Body', { env: 'band' })] }, [{ type: 'layover' }]);
  v.applyScheduleEnvironmentSuggestion();
  t('a schedule still decides when there is one', v.ST.env === 'hotel', v.ST.env);
}
{
  const w = world({});
  t('yesterday', w.lastWorkoutWhen(ago(1, 23), NOW) === 'yesterday');
  t('on Sunday', w.lastWorkoutWhen(ago(2), NOW) === 'on Sunday', w.lastWorkoutWhen(ago(2), NOW));
  t('a week or more is a date', w.lastWorkoutWhen(ago(20), NOW) === 'on Dec 2', w.lastWorkoutWhen(ago(20), NOW));
}
{
  const html = world({ sessionCache: [s(20, 'Lower Body'), s(1, 'Walk'), s(0, 'Lower Body', { date: new Date(2026, 11, 22, 8).toISOString() })] }).trainingWeekHtml(NOW);
  t('the week counts real workouts only', /2 workouts this week/.test(html) && (html.match(/✓/g) || []).length === 2, html.slice(0, 200));
  t('nobody without a workout sees an empty week', world({}).trainingWeekHtml(NOW) === '');
}
{
  const hyd = lift('applyProfileToState');
  t('a goal saved before the flag existed counts as picked', /profile\.goal && profile\.goal !== 'longevity'/.test(hyd) && /profile\.level && profile\.level !== 'intermediate'/.test(hyd));
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);

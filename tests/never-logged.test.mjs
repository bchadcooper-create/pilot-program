// Someone who never logged food or water is not told it "has gone quiet" or
// that they are in DEFICIT (Dec 22 2026: 11 of 78 had ever logged a drink).
import { lift } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const fns = ['waterUnknown', 'hydroStatus', 'hydroAdvice', 'hydroAdviceHtml', 'loadNeverLogged', 'computeTrackingNudges', 'buildTodayGaps'];
function world({ meals = [], water = [], error = null, joinedDays = 60 } = {}) {
  const ST = { user: { id: 'u', created_at: new Date(Date.now() - joinedDays * 864e5).toISOString() }, trackNutrition: true, trackHydration: true, waterIn: 0 };
  const cache = {};
  const SB = { from: tb => { let ever = false; const q = { select: () => q, eq: () => q, gte: () => q, gt: () => q, limit: () => { ever = true; return q; },
    then: r => Promise.resolve(error ? { data: null, error } : { data: (tb === 'meal_logs' ? meals : water).filter(x => ever || x.recent), error: null }).then(r) }; return q; } };
  const env = { ST, SB, netQuery: q => Promise.resolve(q), devCacheGet: k => cache[k], devCacheSet: (k, v) => { cache[k] = v; }, localDateStr: d => d.toISOString().slice(0, 10),
    hydroPacedTarget: () => 2, hydroTarget: () => 2.6, hydroPacedDeficit: () => 2 - ST.waterIn, waterStr: x => x + ' L', waterSip: x => x + ' L', isWalkingFirst: () => false, walkingFirstNext: () => '' };
  return { ST, cache, ...new Function(...Object.keys(env), fns.map(lift).join('\n') + '\nreturn {' + fns.join(',') + '};')(...Object.values(env)) };
}
const ctx = { nutrition: { mealCount: 0, goals: null }, training: { workoutToday: false }, hour: 15, now: new Date() };
{
  const w = world(); await w.computeTrackingNudges();
  t('never logged: no "gone quiet" card for food or water', !w.ST.nutritionNudge && !w.ST.hydrationNudge, w.ST);
  t('water reads NOT LOGGED, not DEFICIT', w.hydroStatus().label === 'NOT LOGGED');
  t('no advice about a number nobody gave, and no all-clear either', /Log a drink/.test(w.hydroAdviceHtml()) && !/behind pace|Cleared/.test(w.hydroAdviceHtml()));
  t('nothing nags under STILL OPEN', w.buildTodayGaps(ctx).length === 0, w.buildTodayGaps(ctx));
  t('not even with a protein target set', w.buildTodayGaps({ ...ctx, nutrition: { mealCount: 0, goals: {}, proteinPct: 0 } }).length === 0);
  w.ST.waterIn = 0.25;
  t('the first drink switches the pacing on', w.hydroStatus().label === 'DEFICIT' && /behind pace/.test(w.hydroAdviceHtml()));
}
{
  const w = world({ meals: [{ id: 1, logged_at: '2026-11-01' }], water: [{ date: '2026-11-01' }] }); await w.computeTrackingNudges();
  t('someone who used to log is still asked', w.ST.nutritionNudge === 'disable' && w.ST.hydrationNudge === 'disable');
  t('and still sees DEFICIT and the reminders', w.hydroStatus().label === 'DEFICIT' && w.buildTodayGaps(ctx).length === 2);
  t('remembered on the phone, so it is asked once', w.cache.ever_food === 1 && w.cache.ever_water === 1);
}
{
  const w = world({ error: { message: 'x' } }); await w.computeTrackingNudges();
  t('a failed read changes nothing', !w.ST.neverLogged.food && !w.ST.neverLogged.water && w.hydroStatus().label === 'DEFICIT');
}
{
  const w = world({ joinedDays: 1 }); await w.computeTrackingNudges();
  t('it applies from the first day', w.hydroStatus().label === 'NOT LOGGED');
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);

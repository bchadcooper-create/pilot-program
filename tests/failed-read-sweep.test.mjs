// Bug-class sweep, Dec 12 2026. The slow-network bugs Chad hit had one
// shape: a failed read was taken as "nothing there". These are the other
// places the same mistake was found and fixed. Source pins on the real
// functions, so a regression to "ignore the error" fails here.
import { lift } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const crew = lift('loadCrewProfile');
t('Crew profile: an error is thrown, not read as "never joined"', /const \{ data, error \} = await withTimeout\(SB\.from\('crew_profiles'\)[\s\S]{0,120}if \(error\) throw error;\s*ST\.crew\.profile = data/.test(crew));
const bio = lift('fetchBioRows');
t('Weigh-ins: an error falls back to the phone copy', /if \(error\) throw error;[\s\S]*devCacheSet\('bio_rows'[\s\S]*catch\(e\) \{ return devCacheGet\('bio_rows'\) \|\| \[\]; \}/.test(bio));
const tr = lift('loadTrainerState');
t('Trainer Mode: an error leaves it as it was', /if \(!error\) ST\.isTrainer = !!data;/.test(tr) && /if \(!error\) ST\.trainerInvites/.test(tr));
const mp = lift('loadMealPlan');
t('Meal plan: an error uses the last plan read', /if \(error\) throw error;[\s\S]*devCacheSet\('meal_plans'[\s\S]*catch \(e\) \{ rows = devCacheGet\('meal_plans'\) \|\| \[\]; \}/.test(mp));
const add = lift('addExistingCatalogExercise');
t('Add exercise: never reuses an id already in the workout', /workoutFreeExerciseId\(exDef\.id/.test(add));
import { src } from './lift-from-app.mjs';
t('Tracking nudges: a failed meals read is not "no meals this week"', /\.from\('meal_logs'\)\.select\('logged_at'\)[\s\S]{0,80}\n\s*if \(error\) throw error;/.test(src));
t('Tracking nudges: same for water', /\.gt\('water_in', 0\);\n\s*if \(error\) throw error;/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

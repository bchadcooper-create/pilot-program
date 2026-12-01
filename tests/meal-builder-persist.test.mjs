// Exercises the persist/restore pair in isolation against a fake localStorage.
const store = {};
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const MEAL_BUILDER_KEY = 'fcf_inprogress_meal';
const ST = { mealBuilder: null };
const autoMealTypeForTime = () => 'snack';

function persistMealBuilder() {
  try {
    const mb = ST.mealBuilder;
    if (!mb || !(mb.items || []).length) { localStorage.removeItem(MEAL_BUILDER_KEY); return; }
    localStorage.setItem(MEAL_BUILDER_KEY, JSON.stringify({
      mealType: mb.mealType, items: mb.items, editingId: mb.editingId,
      editingLoggedAt: mb.editingLoggedAt, savedAt: Date.now(),
    }));
  } catch (e) {}
}
function restoreMealBuilder() {
  try {
    const raw = localStorage.getItem(MEAL_BUILDER_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!saved || !(saved.items || []).length || Date.now() - saved.savedAt > 6 * 60 * 60 * 1000) {
      localStorage.removeItem(MEAL_BUILDER_KEY); return false;
    }
    ST.mealBuilder = {
      mealType: saved.mealType || autoMealTypeForTime(new Date()),
      items: saved.items, frequentFoods: null,
      editingId: saved.editingId || null, editingLoggedAt: saved.editingLoggedAt || null,
    };
    return true;
  } catch (e) { return false; }
}

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? (pass++, console.log('  ok   ' + name)) : (fail++, console.log('  FAIL ' + name)); };

// 1. a two-item meal survives a reload
ST.mealBuilder = { mealType: 'lunch', items: [{ name: 'Oats', grams: 80 }, { name: 'Milk', grams: 200 }], frequentFoods: ['stale'], editingId: null, editingLoggedAt: null };
persistMealBuilder();
ST.mealBuilder = null;                       // the reload
t('restores after reload', restoreMealBuilder() === true);
t('both items came back', ST.mealBuilder.items.length === 2);
t('second item intact', ST.mealBuilder.items[1].name === 'Milk');
t('meal type kept', ST.mealBuilder.mealType === 'lunch');
t('fetched list not resurrected', ST.mealBuilder.frequentFoods === null);

// 2. an empty builder is not worth restoring, and leaves no key behind
ST.mealBuilder = { mealType: 'snack', items: [], frequentFoods: null, editingId: null, editingLoggedAt: null };
persistMealBuilder();
ST.mealBuilder = null;
t('empty builder not restored', restoreMealBuilder() === false);
t('empty builder left no key', localStorage.getItem(MEAL_BUILDER_KEY) === null);

// 3. editing an existing meal keeps its identity, so a restore still updates
//    the right log rather than creating a duplicate
ST.mealBuilder = { mealType: 'dinner', items: [{ name: 'Rice' }], frequentFoods: null, editingId: 'meal-42', editingLoggedAt: '2026-12-01T18:00:00Z' };
persistMealBuilder();
ST.mealBuilder = null;
restoreMealBuilder();
t('edit target survives', ST.mealBuilder.editingId === 'meal-42');
t('edit timestamp survives', ST.mealBuilder.editingLoggedAt === '2026-12-01T18:00:00Z');

// 4. yesterday's abandoned entry must not reappear on today's date
const old = JSON.parse(localStorage.getItem(MEAL_BUILDER_KEY));
old.savedAt = Date.now() - 7 * 60 * 60 * 1000;
localStorage.setItem(MEAL_BUILDER_KEY, JSON.stringify(old));
ST.mealBuilder = null;
t('stale draft refused', restoreMealBuilder() === false);
t('stale draft cleared', localStorage.getItem(MEAL_BUILDER_KEY) === null);

// 5. just inside the window is still good
ST.mealBuilder = { mealType: 'breakfast', items: [{ name: 'Eggs' }], frequentFoods: null, editingId: null, editingLoggedAt: null };
persistMealBuilder();
const fresh = JSON.parse(localStorage.getItem(MEAL_BUILDER_KEY));
fresh.savedAt = Date.now() - 5.9 * 60 * 60 * 1000;
localStorage.setItem(MEAL_BUILDER_KEY, JSON.stringify(fresh));
ST.mealBuilder = null;
t('5h59m draft still restored', restoreMealBuilder() === true);

// 6. corrupt storage must not throw
localStorage.setItem(MEAL_BUILDER_KEY, '{not json');
ST.mealBuilder = null;
t('corrupt draft handled', restoreMealBuilder() === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

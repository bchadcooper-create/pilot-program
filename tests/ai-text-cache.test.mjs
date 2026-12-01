// The store behind the coach cards painting instantly on relaunch.
const store = {};
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const AI_TEXT_KEY = 'fcf_ai_last';
function aiTextAll() { try { return JSON.parse(localStorage.getItem(AI_TEXT_KEY) || '{}'); } catch (e) { return {}; } }
function aiTextGet(slot) {
  const hit = aiTextAll()[slot];
  if (!hit || !hit.text || Date.now() - (hit.at || 0) > 24 * 60 * 60 * 1000) return null;
  return hit.text;
}
function aiTextSet(slot, text) {
  try {
    if (!text) return;
    const all = aiTextAll();
    all[slot] = { text: String(text).slice(0, 4000), at: Date.now() };
    localStorage.setItem(AI_TEXT_KEY, JSON.stringify(all));
  } catch (e) {}
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

t('nothing stored yet', aiTextGet('weekly') === null);

aiTextSet('weekly', 'Solid work on upper body this week.');
t('survives a relaunch', aiTextGet('weekly') === 'Solid work on upper body this week.');

aiTextSet('fuel', 'Eat before the Friday leg.');
aiTextSet('trip', 'Day 1: hotel gym.');
t('cards do not collide: weekly', aiTextGet('weekly') === 'Solid work on upper body this week.');
t('cards do not collide: fuel', aiTextGet('fuel') === 'Eat before the Friday leg.');
t('cards do not collide: trip', aiTextGet('trip') === 'Day 1: hotel gym.');

aiTextSet('weekly', 'Updated after a new session.');
t('a newer answer replaces the old', aiTextGet('weekly') === 'Updated after a new session.');

// past a day it must stop being offered, or the card could describe last week
const all = JSON.parse(store[AI_TEXT_KEY]);
all.weekly.at = Date.now() - 25 * 60 * 60 * 1000;
store[AI_TEXT_KEY] = JSON.stringify(all);
t('a day-old answer is refused', aiTextGet('weekly') === null);
t('the others are untouched by that', aiTextGet('fuel') === 'Eat before the Friday leg.');

all.weekly.at = Date.now() - 23 * 60 * 60 * 1000;
store[AI_TEXT_KEY] = JSON.stringify(all);
t('23 hours old is still offered', aiTextGet('weekly') === 'Updated after a new session.');

aiTextSet('weekly', '');
t('an empty answer never overwrites a good one', aiTextGet('weekly') === 'Updated after a new session.');

store[AI_TEXT_KEY] = '{not json';
t('corrupt storage does not throw', aiTextGet('weekly') === null);
aiTextSet('weekly', 'recovered');
t('and recovers on the next write', aiTextGet('weekly') === 'recovered');

t('oversized text is capped', (aiTextSet('weekly', 'x'.repeat(9000)), aiTextGet('weekly').length === 4000));

// A card whose answer has become wrong, not merely old, must be forgettable.
// aiTextSet refuses empty text, so aiTextClear is the only way out.
function aiTextClear(slot) {
  try {
    const all = aiTextAll();
    if (!(slot in all)) return;
    delete all[slot];
    localStorage.setItem(AI_TEXT_KEY, JSON.stringify(all));
  } catch (e) {}
}
store[AI_TEXT_KEY] = JSON.stringify({
  fuel:   { text: 'a note about a trip that is not happening', at: Date.now() },
  weekly: { text: 'still perfectly good', at: Date.now() },
});
aiTextClear('fuel');
t('a wrong answer can be cleared', aiTextGet('fuel') === null);
t('clearing one leaves the others', aiTextGet('weekly') === 'still perfectly good');
aiTextClear('fuel');
t('clearing twice is harmless', aiTextGet('fuel') === null);
aiTextClear('neverSeen');
t('clearing an unknown card is harmless', aiTextGet('weekly') === 'still perfectly good');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

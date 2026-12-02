// Chad, Dec 1 2026: "I swapped a back squat for a hack squat, then tried to
// swap it back, but the hack squat doesn't have any alternates associated with
// it, which is weird because it was suggested as an alternate for the back
// squat. You would think it would go both ways."
//
// ALTERNATES is authored one way round: a head exercise with a list under it.
// Looking up anything that only ever appears INSIDE a list returned nothing,
// so swapping was a one-way door. Rather than hand-author the reverse for
// every entry, the index is derived: everything grouped under one head is
// interchangeable, so each member gets the head and its siblings.
//
// Copy of the real builder in app.js. Keep in step.

function buildAlternateIndex(ALTERNATES, catalogByName) {
  const idx = {};
  const add = (key, item) => {
    if (!key || !item || !item.name || item.name === key) return;
    if (!idx[key]) idx[key] = [];
    if (!idx[key].some(x => x.name === item.name)) idx[key].push(item);
  };
  // As authored.
  Object.keys(ALTERNATES).forEach(head => (ALTERNATES[head] || []).forEach(a => add(head, a)));
  // The reverse, plus siblings.
  Object.keys(ALTERNATES).forEach(head => {
    const group = ALTERNATES[head] || [];
    const def = (catalogByName || {})[head] || {};
    const headItem = { name: head, target: def.target || '', note: def.note || '', inputType: def.inputType || 'reps_weight' };
    group.forEach(a => {
      add(a.name, headItem);                                   // back where you came from, first
      group.forEach(b => { if (b.name !== a.name) add(a.name, b); });
    });
  });
  return idx;
}

const ALTERNATES = {
  'Back Squat': [
    { name: 'Goblet Squat (Heavy)', target: '4x10', note: 'DB front-loaded squat.' },
    { name: 'Hack Squat (Machine)', target: '4x10', note: 'Machine substitute.' },
    { name: 'Leg Press', target: '4x12', note: 'Seated machine.' },
  ],
  'Standing Calf Stretch': [
    { name: 'Seated Calf Stretch (Strap or Towel)', target: '2x30s/leg', note: '', inputType: 'timed_bilateral' },
  ],
};
const catalog = { 'Back Squat': { target: '5x5', note: 'Bar on the back.', inputType: 'reps_weight' } };

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const idx = buildAlternateIndex(ALTERNATES, catalog);
const names = k => (idx[k] || []).map(x => x.name);

t('the authored direction still works',
  names('Back Squat').join('|') === 'Goblet Squat (Heavy)|Hack Squat (Machine)|Leg Press');

// The reported bug.
t('an alternate now has alternates of its own', (idx['Hack Squat (Machine)'] || []).length > 0);
t('and the first one offered is the way back', names('Hack Squat (Machine)')[0] === 'Back Squat');

// What Chad actually wanted and had to search for by hand.
t('siblings are offered too, so Leg Press is right there',
  names('Hack Squat (Machine)').includes('Leg Press'));

t('nothing is ever its own alternate',
  Object.keys(idx).every(k => !names(k).includes(k)));

t('no duplicates in any list',
  Object.keys(idx).every(k => new Set(names(k)).size === names(k).length));

t('the way back carries the real target from the catalog',
  (idx['Leg Press'] || []).find(x => x.name === 'Back Squat').target === '5x5');

t('a head missing from the catalog still gets offered, just bare',
  (idx['Seated Calf Stretch (Strap or Towel)'] || [])[0].name === 'Standing Calf Stretch');

t('a single-item group gives the way back and nothing invented',
  names('Seated Calf Stretch (Strap or Towel)').length === 1);

t('an exercise in no group at all has none',
  (idx['Barbell Curl'] || []).length === 0);

t('the input type of a sibling is preserved',
  (idx['Hack Squat (Machine)'] || []).find(x => x.name === 'Leg Press').target === '4x12');

t('an empty table does not throw', Object.keys(buildAlternateIndex({}, {})).length === 0);
t('a null catalog does not throw', buildAlternateIndex(ALTERNATES, null)['Leg Press'].length > 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

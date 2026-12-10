// Chad, Dec 10 2026, mid-workout in a hotel room: "it says to do band pull
// aparts, I don't have a band, and when I choose alternate the only
// alternates that pop up are commercial gym alternates."
//
// Runs the real WORKOUTS, ALTERNATES and alternate functions out of app.js.
import { src, lift } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const wStart = src.indexOf('\nconst ex = ('), wEnd = src.indexOf('\nWORKOUTS.band');
const aStart = src.indexOf('\nconst ALTERNATES = {');
const aEnd = src.indexOf('\n}));', src.indexOf("[ALTERNATES_ADDED_2026_12_01, ALTERNATES_ROOM_2026_12_10].forEach")) + 5;
const roomExtra = /\nconst ROOM_OK_EXTRA = \[[\s\S]*?\n\];/.exec(src)[0];
const code = [
  src.slice(wStart, wEnd),
  src.slice(aStart, aEnd),
  'let _altIndex = null;',
  lift('exerciseCatalogByName'), lift('buildAlternateIndex'), lift('getAlternates'),
  roomExtra, 'let _roomOk = null;', lift('roomOkNames'), lift('alternatesFor'),
  'return { WORKOUTS, alternatesFor, getAlternates, roomOkNames };',
].join('\n');
const M = new Function(code)();

// Anything with these words needs kit a hotel room does not have.
const GEAR = /\b(band|banded|cable|machine|barbell|dumbbell|db|kettlebell|kb|ez|smith|sled|trx|landmine|plate|pulldown|leg press|bench|scapular pullup|lat hang)\b/i;

// 1. The room workouts themselves ask for no equipment.
const roomNames = [];
for (const [g, w] of Object.entries(M.WORKOUTS.room))
  for (const ph of ['taxi', 'takeoff', 'enroute', 'landing'])
    (w[ph] || []).forEach(e => { if (!e) t('room ' + g + ' ' + ph + ' has no empty slot', false); else roomNames.push(e.name); });
const geared = roomNames.filter(n => GEAR.test(n));
t('no room workout exercise needs equipment (' + (geared.join(', ') || 'none') + ')', geared.length === 0);
t('room Upper Push warm-up no longer has Band Pull-Apart', !M.WORKOUTS.room['Upper Push'].taxi.some(e => e.name === 'Band Pull-Apart'));
t('room Upper Push warm-up has Prone Y-T-W (Floor)', M.WORKOUTS.room['Upper Push'].taxi.some(e => e.name === 'Prone Y-T-W (Floor)'));
t('gym Upper Push warm-up still has Band Pull-Apart', M.WORKOUTS.comm['Upper Push'].taxi.some(e => e.name === 'Band Pull-Apart'));

// 2. Chad's exact case: Band Pull-Apart in a room.
const room = M.alternatesFor('Band Pull-Apart', 'room').map(a => a.name);
t('Band Pull-Apart in a room has alternates (' + room.join(', ') + ')', room.length > 0);
t('none of them need equipment', room.every(n => !GEAR.test(n)));
t('Prone Y-T-W (Floor) is offered', room.includes('Prone Y-T-W (Floor)'));
const gym = M.alternatesFor('Band Pull-Apart', 'comm').map(a => a.name);
t('the gym list is unchanged', JSON.stringify(gym) === JSON.stringify(M.getAlternates('Band Pull-Apart').map(a => a.name)));
t('the gym list still has gym options', gym.some(n => GEAR.test(n) || n === 'Face Pull'));

// 3. Every room exercise: whatever the sheet offers is equipment-free.
let leaks = [];
for (const n of new Set(roomNames)) M.alternatesFor(n, 'room').forEach(a => { if (!M.roomOkNames().has(a.name) || GEAR.test(a.name)) leaks.push(n + ' -> ' + a.name); });
t('no room alternate needs equipment (' + (leaks.slice(0, 5).join('; ') || 'none') + ')', leaks.length === 0);

const empty = [...new Set(roomNames)].filter(n => M.alternatesFor(n, 'room').length === 0);
t('every room exercise has a room alternate (' + (empty.join(', ') || 'none missing') + ')', empty.length === 0);

// 4. The allowlist itself names no gear.
const badOk = [...M.roomOkNames()].filter(n => GEAR.test(n));
t('room allowlist has no gear names (' + (badOk.join(', ') || 'none') + ')', badOk.length === 0);

// 5. Sheet and swap read the same list, so tapping row N swaps row N.
t('sheet uses alternatesFor', /function alternatesSheetHtml[\s\S]{0,120}alternatesFor\(exName, ST\.env\)/.test(src));
t('swap uses alternatesFor', /function swapCuratedAlternate[\s\S]{0,200}alternatesFor\(exItem\.name, ST\.env\)\[i\]/.test(src));
t('injury swaps in a room stay equipment-free', /function findInjurySafeSwap[\s\S]{0,400}roomOkNames\(\)\.has\(n\)/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

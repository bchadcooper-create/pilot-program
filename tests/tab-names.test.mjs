// Every tab name the app navigates to must be one renderPage() draws
// (Dec 7 2026: switchTab('fuel') left a blank page after a notification tap).
import { src, lift, liftConst } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const { resolveTab, KNOWN_TABS } = new Function(
  liftConst('TAB_ALIASES').replace(/^/, '') + '\n' +
  src.match(/\nconst KNOWN_TABS = \[[\s\S]*?\];/)[0] + '\n' + lift('resolveTab') +
  '\nreturn { resolveTab, KNOWN_TABS };')();

t('fuel opens the fuel log', resolveTab('fuel') === 'nutrition');
t('crew opens Crew', resolveTab('crew') === 'leaderboard');
t('biometrics opens Trends', resolveTab('biometrics') === 'trends');
t('an unknown name opens Today', resolveTab('nonsense') === 'today' && resolveTab(undefined) === 'today');
t('real tabs pass through', KNOWN_TABS.every(k => resolveTab(k) === k));

// Every known tab has a branch in renderPage (Today and Trends return early).
const rp = lift('renderPage');
const missing = KNOWN_TABS.filter(k => !rp.includes("ST.tab === '" + k + "'"));
t('renderPage draws every known tab', missing.length === 0, missing);

// Every literal switchTab('x') in the source, in code or inside HTML strings,
// resolves to a tab renderPage draws without falling back.
const names = new Set();
for (const m of src.matchAll(/switchTab\(\\?'([a-z_]+)\\?'\)/g)) names.add(m[1]);
const unresolved = [...names].filter(n => !KNOWN_TABS.includes(n) && !(n in { fuel: 1, crew: 1, biometrics: 1 }));
t('every switchTab name in app.js is a real tab or a known alias', unresolved.length === 0, unresolved);
const index = (await import('node:fs')).readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const navTabs = [...index.matchAll(/switchTab\('([a-z_]+)'\)/g)].map(m => m[1]);
t('every tab bar button is a real tab', navTabs.every(n => KNOWN_TABS.includes(n)), navTabs);

// switchTab resolves before anything else uses the name.
t('switchTab resolves the name first', /function switchTab\(tab\) \{\n  tab = resolveTab\(tab\);/.test(src));

// A notification tap that chose the first screen is not overridden by the
// half-entered-meal restore.
t('meal restore yields to a notification tap', /restoreMealBuilder\(\) && _bootTabFromTap\)/.test(src) && /_bootTabFromTap = true;\n    switchTab\(tapTab\);/.test(src));
t('meal restore otherwise opens the fuel log', /else if \(!restored && ST\.mealBuilder\) \{[\s\S]{0,400}switchTab\('nutrition'\);/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

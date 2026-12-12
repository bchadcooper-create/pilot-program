// Dec 12 2026: the app notes its own problems and sends them to app_diag
// so a daily check finds bugs before Chad does. Runs the real functions.
import { src, lift, liftConst } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const mem = {};
const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const inserted = [];
let insertError = null;
const SB = { from: tbl => ({ insert: row => { inserted.push({ tbl, row }); return Promise.resolve({ error: insertError }); } }) };
const ST = { user: { id: 'u1' }, tab: 'trends' };
const env = { localStorage, SB, ST, navigator: { onLine: true, userAgent: 'test' }, withTimeout: p => p, FCF_VERSION: 'fcf-vX', FCF_BUILD: 'b1', FCFBridge: undefined };
const fns = ['problemNote', 'sendProblems'];
const code = [liftConst('PROBLEM_KEY'), liftConst('PROBLEM_MAX'), 'let _problemSending = false;', ...fns.map(lift)].join('\n');
const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
const list = () => JSON.parse(mem.fcf_problems || '[]');

api.problemNote('blank_screen', { tab: 'trends', ms: 8000 });
t('a problem is kept on the phone', list().length === 1 && list()[0].kind === 'blank_screen' && list()[0].tab === 'trends');
api.problemNote('blank_screen', { tab: 'trends', ms: 8100 });
t('the same problem again is counted, not repeated', list().length === 1 && list()[0].n === 2);
api.problemNote('warning_shown', { msg: 'x'.repeat(1000) });
t('long text is trimmed', list()[1].d.msg.length === 300);
t('the app version rides along', list()[0].v === 'fcf-vX');
for (let i = 0; i < 80; i++) api.problemNote('js_error', { msg: 'e' + i });
t('capped at 60 on the phone', list().length === 60);

await api.sendProblems();
t('sent to app_diag as kind problems', inserted.length === 1 && inserted[0].tbl === 'app_diag' && inserted[0].row.kind === 'problems' && inserted[0].row.data.items.length === 60);
t('sent problems are cleared', list().length === 0);
insertError = { message: 'denied' };
api.problemNote('js_error', { msg: 'later' });
await api.sendProblems();
t('a failed send keeps them for next time', list().length === 1);
env.navigator.onLine = false;

t('every draw is watched for blank or slow screens', /function renderPage\(\) \{\n\s*const p = document\.getElementById\('mainPage'\);\n\s*if \(!p\) return;\n\s*watchScreenAfterRender\(\);/.test(src));
t('warnings shown to the member are noted', /function showBigToast\(msg, type\) \{\n\s*if \(type === 'warn' \|\| type === 'error'\) problemNote\('warning_shown'/.test(src));
t('reads stopped for an unrefreshed sign-in are noted', /problemNote\('signin_not_refreshed'/.test(lift('sbGuardedFetch')));
import { readFileSync } from 'fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
t('crashes are noted from the crash catcher', (html.match(/window\.fcfProblem\('js_error'/g) || []).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

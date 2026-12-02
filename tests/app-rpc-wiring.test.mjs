// Reads app.js and checks that it calls the database functions that are
// actually current.
//
// Twice on Dec 2 2026 a change I believed had shipped had not: an edit
// script asserted on a later hunk and exited before writing the file, so
// the earlier replacement in the same run was lost silently. Both times the
// symptom was the app quietly calling a superseded function and the new
// columns simply never arriving. Nothing else in the suite looks at how the
// app is wired to the database, so nothing caught it.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

// Each entry: the function the app must call, and the superseded one it
// must no longer call. Add a row whenever a database function is replaced
// by a differently named successor.
const SUPERSEDED = [
  { use: 'trainer_roster_v2', not: 'trainer_roster' },
];

const callsRpc = name => new RegExp("rpc\\(\\s*['\"]" + name + "['\"]").test(src);

SUPERSEDED.forEach(({ use, not }) => {
  t('app.js calls ' + use, callsRpc(use));
  t('app.js no longer calls ' + not, !callsRpc(not));
});

// Functions trainer mode cannot work without. A typo or a half-applied
// edit here is invisible until someone taps the screen it belongs to.
['trainer_client_history', 'trainer_save_session', 'trainer_set_label',
 'trainer_get_notes', 'trainer_set_notes',
 'my_trainers', 'my_trainer_invites', 'client_respond_invite'].forEach(fn => {
  t('app.js calls ' + fn, callsRpc(fn));
});

// The name helpers exist and nothing went back to splitting on a space.
t('trainerShortName is defined', /function trainerShortName\(/.test(src));
t('trainerFullName is defined', /function trainerFullName\(/.test(src));
t('no trainer label is built by splitting a name on a space',
  !/trainingFor\.name\.split\(' '\)/.test(src));
t('the client page does not split the roster name on a space',
  !/name\.split\(' '\)\[0\]/.test(src));

// Setup prefill runs on the page whose fields it fills.
//
// Dec 2 2026: prefillSetupFromHealth was only ever called from the TRENDS
// render, while every element it writes to (bmSex, bmFt, bmIn, bmDob,
// bmWeight) lives on Profile. It ran where the targets do not exist and
// never ran where they do, so Health prefill could not have worked in any
// build. Nothing failed, nothing logged; the fields were simply blank.
{
  const profile = src.slice(src.indexOf('function renderProfile('));
  const body = profile.slice(0, profile.indexOf('\n}\n'));
  t('renderProfile calls the setup prefill', body.indexOf('prefillSetupFromHealth') > -1);
  t('renderProfile asks for the Health reading', body.indexOf('requestHealthBody') > -1);
  t('the fields it fills are rendered on this page',
    ['bmSex', 'bmFt', 'bmIn', 'bmDob'].every(id => body.indexOf('id="' + id + '"') > -1));
  t('a late Health reading refills Profile in place',
    /ST\.tab === 'profile'[\s\S]{0,200}prefillSetupFromHealth/.test(src));
  t('the Save button the Health hint attaches to is rendered',
    body.indexOf('id="bmSaveBtn"') > -1);
  t('a Health prefill says so in words, not only a border colour',
    /bmHealthHint[\s\S]{0,400}Apple Health/.test(src));
  t('no setup field is prefilled into an element that is never rendered',
    !/getElementById\('bmAge'\)[\s\S]{0,120}\.value = /.test(src));
}

// The owner of an in-progress workout is persisted, not held in memory only.
t('the in-progress workout stores whose session it is', /trainingFor: ST\.trainingFor \|\| null/.test(src));
t('the finish path re-reads the stored owner', /storedWorkoutOwner\(\)/.test(src));

// The version line and the constants agree with each other.
const header = (src.match(/Version\/build: (fcf-v[\d.]+) \/ (\d+_\d+)/) || []);
const vConst = (src.match(/const FCF_VERSION = '([^']+)'/) || [])[1];
const bConst = (src.match(/const FCF_BUILD\s+= '([^']+)'/) || [])[1];
t('the header version matches FCF_VERSION', header[1] && header[1] === vConst);
t('the header build matches FCF_BUILD', header[2] && header[2] === bConst);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

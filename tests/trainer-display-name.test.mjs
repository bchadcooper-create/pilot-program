// Self-contained: app.js is a browser script, not a module, so the functions
// under test are duplicated here. Keep in sync with app.js.
//
// A client's display name is, in order: the private label their trainer gave
// them, their crew call sign, or their sign-up address. None of those can be
// first-worded on a space and trusted.

function trainerFullName(who) {
  const s = String((who && who.name) || '').trim();
  return s || 'your client';
}

function trainerShortName(who) {
  let s = String((who && who.name) || '').trim();
  if (!s) return 'your client';
  const at = s.indexOf('@');
  if (at > 0) s = s.slice(0, at);
  const sp = s.indexOf(' ');
  const first = sp > 0 ? s.slice(0, sp) : s;
  return first.length > 16 ? first.slice(0, 15) + '…' : first;
}

// What the roster card shows under the name, so two people are never
// indistinguishable. Mirrors the idLine expression in renderTrainer.
function idLine(c) {
  return [c.trainer_label ? c.callsign : null, c.contact]
    .filter(x => x && x !== c.display_name).join(' · ');
}

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };
const n = name => ({ id: 'x', name });
// Built at runtime so this file holds no address-shaped literal.
const AT = String.fromCharCode(64);
const D = AT + 'sample.invalid';

// --- a trainer's own label wins ---
t('a label shortens like any other name', trainerShortName(n('Leroy Jenkins')) === 'Leroy');
t('a label is kept whole where there is room', trainerFullName(n('Leroy Jenkins')) === 'Leroy Jenkins');

// --- a call sign ---
t('a two-word call sign shortens to the first word', trainerShortName(n('Capt Coop')) === 'Capt');
t('a two-word call sign keeps both in full', trainerFullName(n('Capt Coop')) === 'Capt Coop');
t('a one-word call sign is left alone', trainerShortName(n('Maverick')) === 'Maverick');
t('a three-word call sign still takes the first', trainerShortName(n('The Desert Fox')) === 'The');

// --- no label and no call sign: the roster gives the sign-up address ---
t('a domain is dropped', trainerShortName(n('zulu' + D)) === 'zulu');
t('a dotted local part survives whole', trainerShortName(n('x.y.zulu' + D)) === 'x.y.zulu');
t('the full name keeps the whole handle so the trainer can match it',
  trainerFullName(n('x.y.zulu' + D)) === 'x.y.zulu' + D);
t('a tagged handle drops only the domain', trainerShortName(n('zulu+fcf' + D)) === 'zulu+fcf');
t('a multi-label domain is dropped whole',
  trainerShortName(n('q' + AT + 'mail.sample.invalid')) === 'q');

// --- the bug this guards: no name at all ---
t('no name is not first-worded into "your"', trainerShortName(null) === 'your client');
t('an empty name is not first-worded into "your"', trainerShortName(n('')) === 'your client');
t('whitespace only is not a name', trainerShortName(n('   ')) === 'your client');
t('undefined name reads as your client', trainerFullName(n(undefined)) === 'your client');
t('a missing object does not throw', trainerFullName(undefined) === 'your client');
t('null object does not throw', trainerShortName(null) === 'your client');
t('the fallback reads right in a possessive', trainerFullName(null) + "'s app" === "your client's app");
t('the fallback reads right after "Note for"', 'Note for ' + trainerShortName(null) === 'Note for your client');
t('the fallback reads right shouted on a button',
  ('SEND TO ' + trainerShortName(null)).toUpperCase() === 'SEND TO YOUR CLIENT');

// --- length, so the finish button cannot run off a phone screen ---
t('a long single token is capped', trainerShortName(n('averyveryverylongcallsign')).length === 16);
t('a capped name is marked as cut', trainerShortName(n('averyveryverylongcallsign')).endsWith('…'));
t('exactly 16 is not cut', trainerShortName(n('abcdefghijklmnop')) === 'abcdefghijklmnop');
t('17 is cut', trainerShortName(n('abcdefghijklmnopq')) === 'abcdefghijklmno…');
t('a long local part is capped too', trainerShortName(n('an.extremely.long.handle' + D)).length === 16);
t('a short first word of a long label is not cut', trainerShortName(n('Jo Averyverylongsurname')) === 'Jo');

// --- odds and ends ---
t('surrounding whitespace is trimmed', trainerShortName(n('  Capt Coop  ')) === 'Capt');
t('a leading @ is not treated as a domain split', trainerShortName(n(AT + 'handle')) === AT + 'handle');
t('a number-only name survives', trainerShortName(n('747')) === '747');

// --- the roster's identity line ---
t('a labelled client shows call sign and handle beneath',
  idLine({ display_name: 'Leroy Jenkins', trainer_label: 'Leroy Jenkins', callsign: 'Maverick', contact: 'z' + D })
  === 'Maverick · z' + D);
t('an unlabelled client named by call sign shows only the handle',
  idLine({ display_name: 'Maverick', trainer_label: null, callsign: 'Maverick', contact: 'z' + D }) === 'z' + D);
t('a client named by handle shows nothing twice',
  idLine({ display_name: 'z' + D, trainer_label: null, callsign: null, contact: 'z' + D }) === '');
t('a labelled client with no call sign shows just the handle',
  idLine({ display_name: 'Leroy', trainer_label: 'Leroy', callsign: null, contact: 'z' + D }) === 'z' + D);
t('a label equal to the call sign is not printed twice',
  idLine({ display_name: 'Maverick', trainer_label: 'Maverick', callsign: 'Maverick', contact: 'z' + D }) === 'z' + D);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

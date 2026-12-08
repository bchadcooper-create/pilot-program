// In-app change password (Dec 6 2026).
//
// No copies here: every function under test is lifted straight out of app.js
// on disk and run, so the test cannot pass against a stale duplicate.

import { src, lift } from './lift-from-app.mjs';

const names = ['passwordAccountKind', 'changePasswordProblem', 'changePasswordErrorText', 'changePasswordCardHtml', 'submitChangePassword'];
const code = names.map(lift).join('\n\n');

// A tiny world for the functions to run in.
function world({ user, signIn, update }) {
  const calls = [];
  const els = {};
  const el = id => (els[id] ||= { id, value: '', textContent: '', disabled: false });
  const env = {
    ST: { user, pwOpen: true },
    SB: { auth: {
      signInWithPassword: async a => { calls.push(['signIn', a]); return signIn ? signIn(a) : { data: { user }, error: null }; },
      updateUser: async a => { calls.push(['update', a]); return update ? update(a) : { data: { user: { ...user, updated: true } }, error: null }; },
    } },
    document: { getElementById: el, body: { contains: () => true } },
    withTimeout: (p) => p,
    haptic: () => {},
    showToast: t => calls.push(['toast', t]),
    renderPage: () => calls.push(['render']),
    sanitizeUserText: s => String(s).replace(/[<>&"']/g, ''),
  };
  const f = new Function(...Object.keys(env), code + '\nlet _pwBusy = false;\nreturn { ' + names.join(', ') + ' };');
  // _pwBusy is declared after the functions; hoisting of let inside the same
  // function body makes it visible to them at call time.
  const api = f(...Object.values(env));
  return { api, env, calls, el };
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

// ── Pinned to the source ──
t('app.js declares the _pwBusy guard', /let _pwBusy = false;/.test(src));
t('the card is placed in App Settings', /parts\.push\(renderUnitsControl\(\)\);\s*parts\.push\(changePasswordCardHtml\(\)\);/.test(src));
t('the current password is checked before updateUser',
  lift('submitChangePassword').indexOf('signInWithPassword') > 0 &&
  lift('submitChangePassword').indexOf('signInWithPassword') < lift('submitChangePassword').indexOf('updateUser'));

// ── Who gets the form ──
{
  const { api } = world({ user: null });
  const K = api.passwordAccountKind;
  t('email account', K({ email: 'a@b.c', app_metadata: { provider: 'email', providers: ['email'] } }) === 'email');
  t('Apple only', K({ email: 'x@privaterelay.appleid.com', app_metadata: { provider: 'apple', providers: ['apple'] } }) === 'oauth');
  t('Apple plus email gets the form', K({ email: 'a@b.c', app_metadata: { providers: ['apple', 'email'] } }) === 'email');
  t('identities alone are enough', K({ email: 'a@b.c', identities: [{ provider: 'apple' }] }) === 'oauth');
  t('unknown providers fall back to email', K({ email: 'a@b.c' }) === 'email');
  t('no user', K(null) === 'none');
}

// ── Field checks ──
{
  const { api } = world({ user: null });
  const P = api.changePasswordProblem;
  t('current required', /current/i.test(P('', 'abcdef', 'abcdef')));
  t('too short', /6 characters/.test(P('old', 'abc', 'abc')));
  t('mismatch', /do not match/.test(P('old', 'abcdef', 'abcdeg')));
  t('same as current is not judged before the server check', P('abcdef', 'abcdef', 'abcdef') === '');
  t('good', P('oldpass', 'newpass1', 'newpass1') === '');
}

// ── Error wording ──
{
  const { api } = world({ user: null });
  const E = api.changePasswordErrorText;
  t('wrong current', E({ message: 'Invalid login credentials' }, 'verify') === 'Current password is incorrect.');
  t('offline from withTimeout', /No connection/.test(E(new Error('offline'), 'update')));
  t('timeout', /No connection/.test(E(new Error('timeout'), 'verify')));
  t('rate limited', /Too many/.test(E({ status: 429, message: 'x' }, 'verify')));
  t('same password from server', /same/.test(E({ code: 'same_password', message: 'New password should be different from the old password.' }, 'update')));
  t('weak password', /too weak/.test(E({ code: 'weak_password', message: 'Password should be at least 6 characters' }, 'update')));
  t('reauth needed points to reset', /Forgot password/.test(E({ code: 'reauthentication_needed' }, 'update')));
  t('unknown error says nothing changed', /not changed/.test(E({ message: 'boom' }, 'update')));
}

// ── Card ──
{
  const apple = world({ user: { email: 'x@privaterelay.appleid.com', app_metadata: { providers: ['apple'] } } });
  const h = apple.api.changePasswordCardHtml();
  t('Apple member sees no form', !/pw_current/.test(h) && /Sign in with Apple|sign in with Apple/i.test(h));
  const em = world({ user: { email: 'a@b.c', app_metadata: { providers: ['email'] } } });
  const open = em.api.changePasswordCardHtml();
  t('form has the three fields', /pw_current/.test(open) && /pw_new"/.test(open) && /pw_new2/.test(open));
  t('form names the account for the keychain', /autocomplete="username" value="a@b.c"/.test(open));
  t('current field asks for current-password', /id="pw_current" autocomplete="current-password"/.test(open));
  em.env.ST.pwOpen = false;
  t('closed card shows a button only', /Change Password/.test(em.api.changePasswordCardHtml()) && !/<input/.test(em.api.changePasswordCardHtml()));
}

// ── Submit ──
const user = { email: 'a@b.c', app_metadata: { providers: ['email'] } };
{
  const w = world({ user });
  w.el('pw_current').value = 'oldpass'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  await w.api.submitChangePassword();
  t('happy path checks current with the account email', w.calls[0][0] === 'signIn' && w.calls[0][1].email === 'a@b.c' && w.calls[0][1].password === 'oldpass');
  t('happy path sets the new password', w.calls[1][0] === 'update' && w.calls[1][1].password === 'newpass1');
  t('happy path closes the form and confirms', w.env.ST.pwOpen === false && w.calls.some(c => c[0] === 'toast' && /changed/.test(c[1])));
  t('button is re-enabled', w.el('pw_save').disabled === false);
}
{
  const w = world({ user, signIn: () => ({ data: {}, error: { message: 'Invalid login credentials', status: 400 } }) });
  w.el('pw_current').value = 'wrong'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  await w.api.submitChangePassword();
  t('wrong current password never reaches updateUser', !w.calls.some(c => c[0] === 'update'));
  t('wrong current password is said in the card', w.el('pw_msg').textContent === 'Current password is incorrect.');
  t('form stays open, nothing redrawn', w.env.ST.pwOpen === true && !w.calls.some(c => c[0] === 'render'));
}
{
  const w = world({ user });
  w.el('pw_current').value = 'oldpass'; w.el('pw_new').value = 'abc'; w.el('pw_new2').value = 'abc';
  await w.api.submitChangePassword();
  t('a short password never reaches the server', w.calls.length === 0 && /6 characters/.test(w.el('pw_msg').textContent));
}
{
  const w = world({ user, update: () => ({ data: {}, error: { code: 'same_password', message: 'New password should be different from the old password.' } }) });
  w.el('pw_current').value = 'oldpass'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  await w.api.submitChangePassword();
  t('server refusal is shown and the form stays open', /same/.test(w.el('pw_msg').textContent) && w.env.ST.pwOpen === true);
}
{
  // Dec 7 2026: the same text in every box, current password wrong. Must say
  // "incorrect", not "same as the current one".
  const w = world({ user, signIn: () => ({ data: {}, error: { message: 'Invalid login credentials', status: 400 } }) });
  w.el('pw_current').value = 'newpass1'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  await w.api.submitChangePassword();
  t('same text everywhere with a wrong current password says incorrect', w.el('pw_msg').textContent === 'Current password is incorrect.');
}
{
  const w = world({ user });
  w.el('pw_current').value = 'oldpass1'; w.el('pw_new').value = 'oldpass1'; w.el('pw_new2').value = 'oldpass1';
  await w.api.submitChangePassword();
  t('a verified current password reused says same, and is never sent', /same/.test(w.el('pw_msg').textContent) && !w.calls.some(c => c[0] === 'update'));
}
{
  const w = world({ user, signIn: () => { throw new Error('offline'); } });
  w.el('pw_current').value = 'oldpass'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  await w.api.submitChangePassword();
  t('offline says so', /No connection/.test(w.el('pw_msg').textContent) && w.el('pw_save').disabled === false);
}
{
  let release;
  const w = world({ user, signIn: () => new Promise(r => { release = () => r({ data: {}, error: null }); }) });
  w.el('pw_current').value = 'oldpass'; w.el('pw_new').value = 'newpass1'; w.el('pw_new2').value = 'newpass1';
  const first = w.api.submitChangePassword();
  await w.api.submitChangePassword();
  t('a double tap sends one request', w.calls.filter(c => c[0] === 'signIn').length === 1);
  release(); await first;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

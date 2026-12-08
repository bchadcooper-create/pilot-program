// Chad, Dec 2 2026: "I put testy@flightcrew.fit and the forgot password. It
// emailed me a link to reset the password, but it didn't ask for a new
// password, it just logged me straight into the app."
//
// The recovery screen was built and correct. The trigger was not: the app
// decided it was a recovery by reading 'type=recovery' out of the URL hash,
// and supabase-js's own detectSessionInUrl consumes and CLEARS that hash while
// establishing the session. Whichever got there first decided what the member
// saw, so a real member who forgot their password got signed in once and never
// got to set a new one.
//
// The fix listens for the PASSWORD_RECOVERY auth event, which does not depend
// on the URL surviving, and keeps the hash check as a second signal.
//
// Copy of the real helper in app.js. Keep in step.

function shouldShowRecovery(recoveryEventSeen, hash, marked) {
  return !!recoveryEventSeen || !!marked || String(hash || '').includes('type=recovery');
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

// The reported bug: supabase-js won the race and wiped the hash.
t('the auth event alone is enough, even with the hash already cleared',
  shouldShowRecovery(true, '') === true);

// The old path must keep working where the hash survives.
t('the hash alone is still enough, if the event has not landed yet',
  shouldShowRecovery(false, '#access_token=abc&type=recovery') === true);

t('both signals together is still recovery',
  shouldShowRecovery(true, '#access_token=abc&type=recovery') === true);

// An ordinary sign-in must not be mistaken for one.
t('a normal boot is not a recovery', shouldShowRecovery(false, '') === false);
t('an empty hash marker is not a recovery', shouldShowRecovery(false, '#') === false);
t('a magic-link style hash is not a recovery',
  shouldShowRecovery(false, '#access_token=abc&type=magiclink') === false);
t('a signup confirmation is not a recovery',
  shouldShowRecovery(false, '#access_token=abc&type=signup') === false);

// The Oura callback uses ?code= in the QUERY, never the hash, so it cannot
// collide with this.
t('an Oura callback is not a recovery', shouldShowRecovery(false, '') === false);

t('undefined hash does not throw', shouldShowRecovery(false, undefined) === false);
t('null hash does not throw', shouldShowRecovery(false, null) === false);
t('a non-string hash does not throw', shouldShowRecovery(false, 12345) === false);

// Dec 7 2026: a service-worker update reloaded the page after supabase-js had
// cleared the hash and before the event landed. The tab's own mark covers it.
t('after a reload with no hash and no event, the tab mark is enough',
  shouldShowRecovery(false, '', true) === true);
t('no mark, no hash, no event is still a normal boot',
  shouldShowRecovery(false, '', false) === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

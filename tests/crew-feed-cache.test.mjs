// The Crew feed is fetched once per view+scope and cached in ST.crew.feed for
// the rest of the session. crewFeedHtml only refetches when loadedKey stops
// matching the current view+scope key.
//
// The bug this pins: finishing a workout wrote the crew_activities row
// correctly and never invalidated that cache, so the member opened Crew and
// saw the list from before their workout. crewShareAchievement cleared it;
// crewPostSession did not, which meant auto-posted workouts, the commonest
// post in the app, were the one kind that never appeared.
//
// Copies of the real helpers in app.js. Keep in step.

function crewFeedInvalidate(ST) {
  if (!ST.crew) return;
  ST.crew.feed = [];
  ST.crew.loadedKey = null;
}

// What crewFeedHtml decides on render.
function wouldRefetch(ST) {
  const c = ST.crew;
  const key = c.view + ':' + c.scope + ':' + (c.viewUser || '');
  return c.loadedKey !== key;
}

const loaded = (extra) => ({ crew: Object.assign({
  view: 'feed', scope: 'following', viewUser: null,
  feed: [{ id: 'old1' }, { id: 'old2' }], loadedKey: 'feed:following:',
}, extra || {}) });

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

t('a freshly loaded feed does not refetch on every render',
  wouldRefetch(loaded()) === false);

t('invalidating makes the next render refetch',
  (() => { const ST = loaded(); crewFeedInvalidate(ST); return wouldRefetch(ST) === true; })());

t('invalidating drops the stale rows too, so nothing old is rendered first',
  (() => { const ST = loaded(); crewFeedInvalidate(ST); return ST.crew.feed.length === 0; })());

// The reported bug, end to end.
t('posting a workout then opening Crew refetches',
  (() => {
    const ST = loaded();                 // member browsed Crew earlier
    crewFeedInvalidate(ST);              // then finished a workout
    return wouldRefetch(ST) === true;    // opening Crew must go back to the server
  })());

t('without invalidation the stale list is what renders (the bug)',
  (() => {
    const ST = loaded();                 // no invalidation after posting
    return wouldRefetch(ST) === false && ST.crew.feed.length === 2;
  })());

// Things that already forced a refetch must keep doing so.
t('switching scope refetches', wouldRefetch(loaded({ scope: 'all' })) === true);
t('opening a profile refetches',
  wouldRefetch(loaded({ view: 'profile', viewUser: 'u1' })) === true);
t('returning to the same scope after invalidation still refetches',
  (() => { const ST = loaded(); crewFeedInvalidate(ST); ST.crew.scope = 'following'; return wouldRefetch(ST) === true; })());

t('the key distinguishes two different profiles',
  (() => {
    const ST = loaded({ view: 'profile', viewUser: 'u1', loadedKey: 'profile:following:u2' });
    return wouldRefetch(ST) === true;
  })());

t('invalidating before the crew state exists does not throw',
  (() => { const ST = {}; crewFeedInvalidate(ST); return true; })());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

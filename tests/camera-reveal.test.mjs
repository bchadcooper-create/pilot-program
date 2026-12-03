// Dec 3 2026, third attempt. Chad: "still not perfect."
//
// Attempt 1 revealed as soon as videoWidth went non-zero, which is the very
// start of the bad window. Attempt 2 waited for the element's box to fill
// the viewport, but frame-by-frame of the retest shows the reveal still
// firing mid-glitch: the shutter brightens one frame AFTER the narrow video
// appears, and both happen in the same function. The box was already full
// width; the picture painted inside it was not.
//
// Two wrong guesses about which signal means "ready" was enough. The cover
// now simply stays up for a fixed settle period after the first frame, so
// the window is closed by construction rather than by predicting WebKit.
// These tests pin that behaviour and the crossfade that replaced the hard
// display:none swap.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

const SETTLE = 420;

function harness() {
  let now = 0, live = false, revealPending = false, revealedAt = null;
  const timers = [];
  const videoEl = { videoWidth: 0, videoHeight: 0, style: { opacity: '0' } };
  const warm = { style: { display: 'flex', opacity: '1' } };
  const shutter = { style: { opacity: '0.4' } };
  const setTimeoutShim = (fn, ms) => timers.push({ at: now + ms, fn });
  const advance = ms => {
    const target = now + ms;
    for (;;) {
      const next = timers.filter(x => !x.done && x.at <= target).sort((a,b)=>a.at-b.at)[0];
      if (!next) break;
      now = next.at; next.done = true; next.fn();
    }
    now = target;
  };
  const reveal = () => {
    live = true; videoEl.style.opacity = '1'; revealedAt = now;
    warm.style.opacity = '0';
    setTimeoutShim(() => { if (live) warm.style.display = 'none'; }, 260);
    shutter.style.opacity = '1';
  };
  function markLive() {
    if (live || !videoEl || revealPending) return;
    if (!videoEl.videoWidth || !videoEl.videoHeight) return;
    revealPending = true;
    setTimeoutShim(() => {
      revealPending = false;
      if (!videoEl || live) return;
      if (!videoEl.videoWidth) return;
      reveal();
    }, SETTLE);
  }
  function markWarming() {
    live = false; revealPending = false; videoEl.style.opacity = '0';
    warm.style.display = 'flex'; warm.style.opacity = '1';
    shutter.style.opacity = '0.4';
  }
  return { videoEl, warm, shutter, markLive, markWarming, advance,
           state: () => ({ live, revealedAt, now, revealPending }) };
}

// ── Nothing before a frame ───────────────────────────────────────────────
{
  const h = harness();
  h.markLive(); h.advance(2000);
  t('no reveal without a frame', h.state().live === false);
  t('the spinner is still up', h.warm.style.display === 'flex');
  t('the shutter is still dim', h.shutter.style.opacity === '0.4');
}

// ── The settle period covers the whole glitch ────────────────────────────
{
  const h = harness();
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  h.markLive();
  // Chad's recording: the narrow phase ran about 330ms after the first frame.
  h.advance(330);
  t('still covered while the picture is narrow', h.state().live === false);
  t('the video is still transparent', h.videoEl.style.opacity === '0');
  t('the cover is still opaque', h.warm.style.opacity === '1');
  h.advance(100);
  t('revealed once the settle period is up', h.state().live === true);
  t('at the settle time, not before', h.state().revealedAt === SETTLE);
  t('the settle period outlasts the measured glitch', SETTLE > 330);
}

// ── Crossfade, not a hard swap ───────────────────────────────────────────
{
  const h = harness();
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  h.markLive(); h.advance(SETTLE);
  t('the video goes opaque first', h.videoEl.style.opacity === '1');
  t('the cover fades rather than vanishing', h.warm.style.opacity === '0');
  t('and is still in the layout mid-fade', h.warm.style.display === 'flex');
  h.advance(300);
  t('it is taken out of the layout after the fade', h.warm.style.display === 'none');
}

// ── Repeated events must not stack timers ────────────────────────────────
{
  const h = harness();
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  for (let i = 0; i < 20; i++) h.markLive();   // every stream event firing
  h.advance(SETTLE);
  t('many events still reveal exactly once', h.state().revealedAt === SETTLE);
  const before = h.state().revealedAt;
  h.advance(1000); h.markLive();
  t('and a later event changes nothing', h.state().revealedAt === before);
}

// ── A stream that drops during the settle must not reveal ────────────────
{
  const h = harness();
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  h.markLive();
  h.advance(200);
  h.videoEl.videoWidth = 0;            // stream died mid-wait
  h.advance(400);
  t('a dropped stream is not revealed', h.state().live === false);
  t('the cover stays up', h.warm.style.display === 'flex');
}

// ── Flipping the camera re-arms everything ───────────────────────────────
{
  const h = harness();
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  h.markLive(); h.advance(SETTLE + 400);
  t('revealed after the first stream', h.state().live === true);
  h.markWarming();
  t('flipping hides the video again', h.videoEl.style.opacity === '0');
  t('and brings the cover back fully opaque', h.warm.style.opacity === '1' && h.warm.style.display === 'flex');
  t('and disarms the shutter', h.shutter.style.opacity === '0.4');
  t('and clears any pending reveal', h.state().revealPending === false);
  h.markLive(); h.advance(SETTLE);
  t('the new stream reveals on its own settle', h.state().live === true);
}

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  const live = src.slice(src.indexOf('const REVEAL_SETTLE_MS'), src.indexOf('function _markVideoWarming'));
  t('the settle constant exists', /REVEAL_SETTLE_MS = \d+/.test(src));
  const ms = +(src.match(/REVEAL_SETTLE_MS = (\d+)/)||[])[1];
  t('the settle period outlasts the 330ms glitch measured on device', ms > 330);
  t('but is not so long the camera feels broken', ms < 900);
  t('a frame is still required first', /videoWidth/.test(live));
  t('the reveal is deferred, not immediate', /setTimeout\(/.test(live));
  t('it waits the settle period', /REVEAL_SETTLE_MS\)/.test(live));
  // Both halves are needed: the guard alone still mentions the flag, so a
  // missing assignment would slip past a test that only greps for the name.
  t('a second call is refused while one is pending', /\|\| _revealPending\) return/.test(live));
  t('and the flag is actually set before the wait', /_revealPending = true;/.test(live));
  t('and cleared when the timer runs', /_revealPending = false;/.test(live));
  t('a stream that drops mid-wait is not revealed', /if \(!_videoEl\.videoWidth\) return/.test(live));

  const rev = src.slice(src.indexOf('function _revealVideo'), src.indexOf('const REVEAL_SETTLE_MS'));
  t('the video is made opaque', /opacity = '1'/.test(rev));
  t('the cover fades rather than vanishing', /warm\.style\.opacity = '0'/.test(rev));
  t('and is removed only after the fade', /display = 'none'/.test(rev) && /setTimeout/.test(rev));
  t('the shutter is armed', /fcfCamShutter/.test(rev));

  const warming = src.slice(src.indexOf('function _markVideoWarming'), src.indexOf('function _markVideoWarming') + 400);
  t('re-warming resets the wait counter', /_fillWaits = 0/.test(warming));

  // The barcode tab Chad asked for yesterday must survive this edit.
  t('the Barcode tab is still there', />Barcode</.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

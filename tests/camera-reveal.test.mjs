// Dec 3 2026. Chad, after v5.100.0 supposedly fixed this: "the camera still
// does a snap to frame, or the overlay or something's not right."
//
// He was right. The first fix held the video hidden until videoWidth was
// non-zero, assuming a frame existing meant the element was ready to show.
// Frame-by-frame of his recording at 15fps says otherwise:
//
//   frames 1-7   black, "Starting camera" spinner   (the first fix working)
//   frames 8-12  video visible but laid out NARROW and centred  <-- the snap
//   frames 13+   full-bleed
//
// For about a third of a second after the first frame lands, WebKit still
// lays the element out at the video's own size. Revealing on videoWidth
// revealed straight into that window. The gate is now the rendered width
// against the viewport, which is what "full-bleed" means for an overlay
// pinned with position:fixed inset 0.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

function harness({ innerWidth = 390, frames = [] } = {}) {
  // frames: per animation frame, the width the element reports.
  let tick = 0, live = false, fillWaits = 0, revealedAt = null, rafCalls = 0;
  const videoEl = { videoWidth: 0, videoHeight: 0, style: { opacity: '0' },
                    getBoundingClientRect: () => ({ width: frames[Math.min(tick, frames.length - 1)] || 0 }) };
  const warm = { style: { display: 'flex' } }, shutter = { style: { opacity: '0.4' } };

  const fills = () => {
    const w = videoEl.getBoundingClientRect().width;
    return w > 0 && w >= innerWidth * 0.95;
  };
  const reveal = () => {
    live = true; videoEl.style.opacity = '1';
    warm.style.display = 'none'; shutter.style.opacity = '1';
    revealedAt = tick;
  };
  function markLive() {
    if (live || !videoEl) return;
    if (!videoEl.videoWidth || !videoEl.videoHeight) return;
    if (fills()) { fillWaits = 0; reveal(); return; }
    if (fillWaits++ < 60) { rafCalls++; return 'waiting'; }
    fillWaits = 0; reveal();
  }
  // Drive it like requestAnimationFrame would.
  const run = (ticks = 90) => {
    for (let i = 0; i < ticks && !live; i++) { markLive(); if (!live) tick++; }
    return { live, revealedAt, rafCalls, opacity: videoEl.style.opacity,
             warm: warm.style.display, shutter: shutter.style.opacity };
  };
  return { videoEl, markLive, run, state: () => ({ live, revealedAt, rafCalls }) };
}

// ── Nothing shows before a frame exists ──────────────────────────────────
{
  const h = harness({ frames: [390] });
  h.markLive();
  t('no reveal without videoWidth', h.state().live === false);
  t('and no animation frames burned waiting', h.state().rafCalls === 0);
}

// ── The bug: a frame exists but the element is still narrow ──────────────
{
  // Chad's recording: ~5 frames narrow (about 130px of a 390pt screen), then full.
  const h = harness({ innerWidth: 390, frames: [130, 130, 130, 130, 130, 390, 390] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  const r = h.run();
  t('it is revealed eventually', r.live === true);
  t('it is NOT revealed while narrow', r.revealedAt >= 5);
  t('it waited across the narrow frames', r.rafCalls === 5);
  t('the warm-up panel covers the narrow window', r.warm === 'none');
  t('the shutter arms at the same moment', r.shutter === '1');
  t('the video ends up opaque', r.opacity === '1');
}

// ── Already full-bleed on the first frame: no delay at all ───────────────
{
  const h = harness({ innerWidth: 390, frames: [390] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  const r = h.run();
  t('a correct first frame reveals immediately', r.revealedAt === 0);
  t('with no waiting', r.rafCalls === 0);
}

// ── Slightly under full width still counts (rounding, safe areas) ────────
{
  const h = harness({ innerWidth: 390, frames: [385] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  t('98% of the viewport counts as full-bleed', h.run().revealedAt === 0);
}
{
  const h = harness({ innerWidth: 390, frames: [300, 390] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  t('77% does not count', h.run().revealedAt === 1);
}

// ── It must never hang on "Starting camera" forever ──────────────────────
{
  const h = harness({ innerWidth: 390, frames: [130] }); // never widens
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  const r = h.run(200);
  t('a never-widening element is still revealed', r.live === true);
  t('after the capped wait, not sooner', r.revealedAt === 60);
  t('and the spinner is cleared', r.warm === 'none');
  t('and the shutter is armed', r.shutter === '1');
}

// ── A zero-width element (detached, hidden tab) does not count as full ───
{
  const h = harness({ innerWidth: 390, frames: [0, 0, 390] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  t('zero width is not full-bleed', h.run().revealedAt === 2);
}
{
  const h = harness({ innerWidth: 0, frames: [0] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  t('a zero viewport does not reveal a zero-width video', h.run(5).live === false || h.state().revealedAt === null);
}

// ── Revealing twice must not happen ──────────────────────────────────────
{
  const h = harness({ innerWidth: 390, frames: [390] });
  h.videoEl.videoWidth = 1080; h.videoEl.videoHeight = 1920;
  h.run();
  const before = h.state().revealedAt;
  h.markLive(); h.markLive();
  t('a second call is a no-op', h.state().revealedAt === before);
}

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  t('the width test exists', src.includes('function _videoFillsFrame'));
  const fills = src.slice(src.indexOf('function _videoFillsFrame'), src.indexOf('function _revealVideo'));
  t('it measures the rendered box', /getBoundingClientRect\(\)\.width/.test(fills));
  t('it compares against the viewport', /window\.innerWidth/.test(fills));
  t('it rejects a zero-width element', /w > 0/.test(fills));

  const live = src.slice(src.indexOf('function _markVideoLive'), src.indexOf('function _markVideoWarming'));
  t('a frame is still required first', /videoWidth/.test(live));
  t('the layout check gates the reveal', /_videoFillsFrame\(\)/.test(live));
  t('it retries on an animation frame', /requestAnimationFrame\(_markVideoLive\)/.test(live));
  t('the retry is capped', /_fillWaits\+\+ < 60/.test(live));
  t('it reveals anyway once capped', /_fillWaits = 0;\s*_revealVideo\(\);/.test(live));

  const warming = src.slice(src.indexOf('function _markVideoWarming'), src.indexOf('function _markVideoWarming') + 400);
  t('re-warming resets the wait counter', /_fillWaits = 0/.test(warming));

  // The barcode tab Chad asked for yesterday must survive this edit.
  t('the Barcode tab is still there', />Barcode</.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

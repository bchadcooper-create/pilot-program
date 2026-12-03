// Dec 2 2026. Chad turned on his food-log share and watched it switch itself
// back off about half a second later, twice, before it stuck.
//
// The toggle is drawn from ST.myTrainers, but setTrainerShare only wrote the
// new value into ST.myTrainers AFTER the database round trip. Any re-render
// in that window repainted the old value. The model below is the real
// function with the network call replaced, so the ordering is what is tested.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

function makeHarness({ failWrite = false, latencyTicks = 1 } = {}) {
  const ST = { user: { id: 'client-1' }, myTrainers: [
    { trainer_id: 'tr-1', share_body: true, share_food: false, share_sleep: false },
  ] };
  const toasts = [];
  let reloaded = 0, rendered = 0;
  // What the screen would show if it repainted right now.
  const painted = () => {
    const x = ST.myTrainers.find(r => r.trainer_id === 'tr-1');
    return { body: x.share_body, food: x.share_food, sleep: x.share_sleep };
  };
  const update = () => new Promise((res, rej) => {
    let n = latencyTicks;
    const step = () => (--n <= 0
      ? (failWrite ? rej(new Error('nope')) : res({ error: null }))
      : setTimeout(step, 0));
    setTimeout(step, 0);
  });
  // The shipped function, verbatim apart from the await and the helpers.
  async function setTrainerShare(trainerId, field, on) {
    const row = (ST.myTrainers || []).find(x => x.trainer_id === trainerId);
    const prev = row ? row[field] : null;
    if (row) row[field] = !!on;
    try {
      const { error } = await update();
      if (error) throw error;
      toasts.push(on ? 'Shared.' : 'No longer shared.');
    } catch (e) {
      if (row) row[field] = prev;
      toasts.push('Could not change that.');
      reloaded++; rendered++;
    }
  }
  return { ST, toasts, painted, setTrainerShare,
           counts: () => ({ reloaded, rendered }) };
}

// ── The bug itself: what the screen shows while the write is in flight ──
{
  const h = makeHarness({ latencyTicks: 4 });
  const p = h.setTrainerShare('tr-1', 'share_food', true);
  // Not awaited: this is the half-second window Chad was looking at.
  t('the tick holds immediately after the tap', h.painted().food === true);
  t('a repaint mid-flight still shows it on', h.painted().food === true);
  await p;
  t('and it is still on once the write lands', h.painted().food === true);
  t('the confirmation toast is the sharing one', h.toasts[0] === 'Shared.');
  t('no reload or forced re-render on success', h.counts().reloaded === 0 && h.counts().rendered === 0);
}

// ── Turning something off reads the same way ──
{
  const h = makeHarness({ latencyTicks: 3 });
  const p = h.setTrainerShare('tr-1', 'share_body', false);
  t('un-ticking holds immediately too', h.painted().body === false);
  await p;
  t('un-ticking survives the write', h.painted().body === false);
  t('the toast says it is no longer shared', h.toasts[0] === 'No longer shared.');
}

// ── A write that genuinely fails must NOT leave a false promise on screen ──
{
  const h = makeHarness({ failWrite: true, latencyTicks: 2 });
  const p = h.setTrainerShare('tr-1', 'share_sleep', true);
  t('it shows on optimistically', h.painted().sleep === true);
  await p;
  t('a failed write rolls the tick back off', h.painted().sleep === false);
  t('the failure is reported, not swallowed', h.toasts[0] === 'Could not change that.');
  t('a failure re-reads the real state from the server', h.counts().reloaded === 1);
}

// ── Rollback restores the previous value, not a hardcoded false ──
{
  const h = makeHarness({ failWrite: true });
  await h.setTrainerShare('tr-1', 'share_body', false); // was true
  t('a failed un-tick goes back to on, not off', h.painted().body === true);
}

// ── Only the field tapped moves ──
{
  const h = makeHarness();
  await h.setTrainerShare('tr-1', 'share_food', true);
  t('the untouched body flag is unchanged', h.painted().body === true);
  t('the untouched sleep flag is unchanged', h.painted().sleep === false);
}

// ── An unknown trainer must not throw ──
{
  const h = makeHarness();
  let threw = false;
  try { await h.setTrainerShare('nope', 'share_food', true); } catch (e) { threw = true; }
  t('an unknown trainer id does not throw', !threw);
}

// ── The summary line and the boxes read the same state ──
{
  const h = makeHarness({ latencyTicks: 4 });
  const summary = () => {
    const x = h.ST.myTrainers[0];
    return [x.share_body && 'weight', x.share_food && 'food', x.share_sleep && 'sleep'].filter(Boolean);
  };
  const p = h.setTrainerShare('tr-1', 'share_food', true);
  t('the summary includes food mid-flight, like the box', summary().includes('food'));
  await p;
  t('the summary still agrees after the write', summary().includes('food'));
}

// ── The shipped source must keep the optimistic ordering ──
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function setTrainerShare'),
                       src.indexOf('async function disconnectTrainer'));
  t('setTrainerShare was located in app.js', fn.length > 100);
  // Must match the write into ST.myTrainers, not the `patch[field] = !!on`
  // line that also sits above the await and would pass this trivially.
  const iLocal = fn.indexOf('if (t) t[field] = !!on');
  const iAwait = fn.indexOf('await withTimeout');
  const iPatch = fn.indexOf('patch[field] = !!on');
  t('the state write was found, distinct from the patch object', iLocal > 0 && iPatch > 0 && iLocal !== iPatch);
  t('the local value is set BEFORE the network call', iLocal > 0 && iAwait > 0 && iLocal < iAwait);
  t('a previous value is captured for rollback', /const prev =/.test(fn));
  t('the rollback restores that previous value', /\[field\] = prev/.test(fn));
  t('failures still re-read from the server', /loadMyTrainers\(true\)/.test(fn));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

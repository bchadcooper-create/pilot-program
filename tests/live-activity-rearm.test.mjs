// Replays the exact failure from Chad's phone against the re-arm logic:
// an update arrives for an activity that was never started.
let sent = [];
const ST = { workout: { taxi: [], takeoff: [], enroute: [], landing: [] }, sets: {}, muscleGroup: 'Upper Push' };
let _laLastExtra = null, _laReArming = false;
const fcfDiag = () => {};
const listeners = [];
const addEventListener = (n, f) => listeners.push(f);
const fire = detail => listeners.forEach(f => f({ detail }));

// native stub: no activity until a start arrives
let nativeHasActivity = false;
function nativePost(_h, body) {
  sent.push(body);
  let res;
  if (body.action === 'start') { nativeHasActivity = true; res = { success: true, status: 'started' }; }
  else if (body.action === 'update') res = nativeHasActivity ? { success: true, status: 'updated' } : { success: false, code: 'not_started' };
  else if (body.action === 'end') { nativeHasActivity = false; res = { success: true, status: 'ended' }; }
  setTimeout(() => fire(res), 0);
}

function liveActivity(action, extra) {
  const wk = ST.workout; if (!wk && action !== 'end') return;
  if (action === 'end') _laLastExtra = null; else if (extra) _laLastExtra = extra;
  nativePost('liveActivity', { action, mode: (extra && extra.mode) || 'workout', restEndsAtMs: (extra && extra.restEndsAtMs) || null });
}

addEventListener('fcf:liveActivity', (e) => {
  const d = e.detail || {};
  if (d.code === 'not_started' && ST.workout && !_laReArming) {
    _laReArming = true;
    const last = _laLastExtra;
    liveActivity('start');
    if (last) setTimeout(() => { try { liveActivity('update', last); } catch (err) {} }, 150);
    setTimeout(() => { _laReArming = false; }, 5000);
  }
});

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const endTs = Date.now() + 90000;
liveActivity('update', { exId: 'ex1', mode: 'rest', restEndsAtMs: endTs });  // the exact call from the log

setTimeout(() => {
  const actions = sent.map(s => s.action);
  t('the original update was attempted', actions[0] === 'update');
  t('a start was issued after not_started', actions.includes('start'));
  t('the rest state was replayed after the start', actions.length >= 3 && actions[actions.length - 1] === 'update');
  t('final update still carries rest mode', sent[sent.length - 1].mode === 'rest');
  t('final update still carries the countdown', sent[sent.length - 1].restEndsAtMs === endTs);
  t('exactly one start, no loop', actions.filter(a => a === 'start').length === 1);

  // a second, genuine update must not trigger another start
  const before = sent.length;
  liveActivity('update', { exId: 'ex1', mode: 'workout' });
  setTimeout(() => {
    t('healthy update adds no extra start', sent.slice(before).filter(s => s.action === 'start').length === 0);
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }, 300);
}, 400);

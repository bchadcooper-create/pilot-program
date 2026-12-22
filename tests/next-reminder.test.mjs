// The reminder a member picks after a workout, and the tone of an early
// debrief (Dec 22 2026). Lifts the real code out of app.js.
import { src, lift } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const fns = ['nextReminderKey', 'nextReminderAt', 'nextReminderTime', 'nextReminderHtml', 'nextReminderRedraw', 'nextReminderSet', 'nextReminderClear'];
function world(supported = true, n = 1) {
  const mem = {}, sent = [], ST = { user: { id: 'u' } };
  const env = { ST, localStorage: { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } }, document: { getElementById: () => null }, haptic() {}, showToast() {},
    memberSessions: () => Array(n), timerAlertsSupported: () => supported, scheduleTimerAlert: (...a) => { sent.push(['set', ...a]); return supported; }, cancelTimerAlert: id => { sent.push(['cancel', id]); return true; } };
  const consts = /const NEXT_REMINDER_ID = [^;]+;/.exec(src)[0];
  return { ST, mem, sent, ...new Function(...Object.keys(env), consts + fns.map(lift).join('\n') + '\nreturn {' + fns.join(',') + '};')(...Object.values(env)) };
}
const at = (h, m) => new Date(2026, 11, 22, h, m || 0).getTime();
const w = world();
t('same time of day', w.nextReminderTime(2, at(17, 30)).getTime() === new Date(2026, 11, 24, 17, 30).getTime());
t('a late workout is not a late alarm', w.nextReminderTime(1, at(23)).getHours() === 20 && w.nextReminderTime(1, at(23)).getDate() === 23);
t('nor an early one', w.nextReminderTime(1, at(4)).getHours() === 8);
t('asked after a workout', /When is the next one/.test(w.nextReminderHtml()));
w.nextReminderSet(2);
const secs = w.sent[0][2];
t('the phone is asked to ring then', w.sent[0][1] === 'next_workout' && secs > 86400 && secs < 3 * 86400, w.sent);
t('and the card says when', /Reminder set/.test(w.nextReminderHtml()));
w.nextReminderClear();
t('training again cancels it', w.sent[1][0] === 'cancel' && !w.nextReminderAt() && /nextReminderClear\(\)/.test(lift('setTheChocks')));
w.nextReminderClear();
t('nothing to cancel, nothing sent', w.sent.length === 2);
t('not offered where the phone cannot ring', world(false).nextReminderHtml() === '');
t('not offered to someone well past the habit', world(true, 13).nextReminderHtml() === '');
{
  const build = new Function('wtStr', lift('buildDebriefMessages') + '\nreturn buildDebriefMessages;')(x => x);
  const s = { completionPct: 40, completedExCount: 2, totalPlanned: 5, prHits: [], sessionsThisWeek: 1, targetDays: 3, landingLogged: false };
  const early = build(s, true), later = build(s, false);
  t('an early short workout is not scolded', !early.some(m => m.type === 'warn') && /2 of 5 moves done/.test(early[0].text), early);
  t('a regular still gets the full debrief', later.filter(m => m.type === 'warn').length === 2);
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);

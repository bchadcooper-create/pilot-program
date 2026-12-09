// One "Flight tomorrow" notification per flying day (Dec 8 2026).
import { src, lift } from './lift-from-app.mjs';
const f = new Function(lift('preflightNotifyFlights') + '\nreturn preflightNotifyFlights;')();
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const now = Date.parse('2026-12-08T12:00:00-07:00');
const L = (start, o, d) => ({ type: 'flight', start, origin: o, destination: d });
{
  const r = f([L('2026-12-09T08:03:00-07:00', 'PHX', 'RDM'), L('2026-12-09T11:40:00-07:00', 'RDM', 'PHX')], now);
  t('out and back is one notification', r.length === 1, r);
  t('it carries the whole route', r[0].origin === 'PHX' && r[0].destination === 'RDM → PHX', r[0]);
  t('it fires for the first leg', r[0].start === '2026-12-09T08:03:00-07:00');
}
{
  const r = f([L('2026-12-10T06:00:00-07:00', 'SEA', 'PHX'), L('2026-12-09T15:00:00-07:00', 'PHX', 'SEA')], now);
  t('two days give two notifications, in order', r.length === 2 && r[0].destination === 'SEA' && r[1].origin === 'SEA', r);
}
{
  const r = f([L('2026-12-09T07:00:00-07:00', 'PHX', 'DFW'), L('2026-12-09T12:00:00-07:00', 'DFW', 'ORD'), L('2026-12-09T16:00:00-07:00', 'ORD', 'DFW')], now);
  t('three legs read PHX → DFW → ORD → DFW', r.length === 1 && r[0].origin === 'PHX' && r[0].destination === 'DFW → ORD → DFW', r[0]);
}
{
  const r = f([L('2026-12-07T08:00:00-07:00', 'PHX', 'SEA'), { type: 'layover', start: '2026-12-09T08:00:00-07:00' }, L('bad', 'X', 'Y')], now);
  t('past legs, non-flights and bad dates are ignored', r.length === 0, r);
}
{
  const r = f([L('2026-12-09T08:00:00-07:00', '', '')], now);
  t('a leg with no route still gives one notice, route keys left out', r.length === 1 && !('origin' in r[0]) && !('destination' in r[0]), r);
}
t('scheduleNotifications uses it', /const upcomingFlights = preflightNotifyFlights\(/.test(src));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

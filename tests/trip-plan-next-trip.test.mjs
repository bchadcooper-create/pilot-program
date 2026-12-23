// Chad, Dec 20 2026, on a duty-free day: "Duty free yet it's giving me a plan
// for 3 days." and his schedule read "01:00-00:59 Duty free period". His real
// schedule from that day, run through the real functions.
process.env.TZ = 'America/Phoenix';
import { lift } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const fns = ['airportTimezone', 'flightRoute', 'eventTz', 'clock24', 'tripDayDuty', 'getTripBounds', 'fmtLocalForAI', 'tripDayLabel', 'tripPlanTitle', 'tripPlanRelabel', 'isDutyFreeRow', 'scheduleRowAllDay', 'nextScheduleEvent', 'scheduleGapLabel', 'nextDutyLabel'];
const have = fns.filter(f => { try { lift(f); return true; } catch (e) { return false; } });
const appSrc = (await import('node:fs')).readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const consts = [/^const AIRPORT_TZ_PACKED = .*$/m, /^const ROUTE_RE = .*$/m, /^const TURN_MAX_MIN = .*$/m].map(r => r.exec(appSrc)[0]).join('\n') + '\nlet _airportTzMap = null;\n';
const api = new Function(consts + have.map(lift).join('\n') + '\nreturn {' + have.join(',') + '};')();

const ev = (type, summary, start, end) => ({ type, summary, title: summary, start, end });
const sched = [
  ev('dutyfree', 'Duty free period', '2026-12-20T08:00:00.000Z', '2026-12-21T07:59:59.000Z'),
  ev('flight', 'FLT 3495', '2026-12-22T00:45:00.000Z', '2026-12-22T02:04:00.000Z'),
  ev('flight', 'FLT 4226', '2026-12-22T02:34:00.000Z', '2026-12-22T03:58:00.000Z'),
  ev('flight', 'FLT 4154', '2026-12-22T04:39:00.000Z', '2026-12-22T05:59:00.000Z'),
  ev('layover', 'Layover in CLD', '2026-12-22T05:59:00.000Z', '2026-12-23T01:34:00.000Z'),
  ev('flight', 'FLT 4226', '2026-12-23T02:34:00.000Z', '2026-12-23T03:58:00.000Z'),
  ev('flight', 'FLT 3629', '2026-12-23T05:19:00.000Z', '2026-12-23T07:59:00.000Z'),
  ev('layover', 'Layover in RDM', '2026-12-23T07:59:00.000Z', '2026-12-23T20:32:00.000Z'),
  ev('flight', 'FLT 3687', '2026-12-23T21:32:00.000Z', '2026-12-24T00:07:00.000Z'),
  ev('flight', 'FLT 3582', '2026-12-24T03:24:00.000Z', '2026-12-24T05:20:00.000Z'),
];
const now = new Date('2026-12-20T23:51:00Z');   // Sun Dec 20, 4:51 PM in Phoenix
const b = api.getTripBounds(sched, now);
t('the next trip is found (it reports tomorrow)', b && b.days.length === 3, b && b.days.map(d => d.date));
t('a trip that has not started is titled as the next trip, with its dates', api.tripPlanTitle(b, now) === 'AI COACH · NEXT TRIP · MON, DEC 21 TO WED, DEC 23', api.tripPlanTitle(b, now));
t('once it has started it is the trip plan again', api.tripPlanTitle(b, new Date('2026-12-22T03:00:00Z')) === 'AI COACH · TRIP PLAN');
t('"Day 2:" becomes its date', api.tripPlanRelabel('Day 2: your best day, go heavy here.', b) === 'Tue, Dec 22: your best day, go heavy here.', api.tripPlanRelabel('Day 2: your best day, go heavy here.', b));
t('a line without a day number is left alone', api.tripPlanRelabel('Keep it light.', b) === 'Keep it light.');
t('a duty-free day reads All day, not 01:00-00:59', api.scheduleRowAllDay(sched[0]) === true);
t('a flight never reads All day', api.scheduleRowAllDay(sched[1]) === false);
t('a long layover never reads All day', api.scheduleRowAllDay(ev('layover', 'Layover', '2026-12-22T00:00:00Z', '2026-12-23T02:00:00Z')) === false);
t('the day off says what is next', api.nextDutyLabel(sched, now.getTime()) === 'FLT 3495, tomorrow at 17:45', api.nextDutyLabel(sched, now.getTime()));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

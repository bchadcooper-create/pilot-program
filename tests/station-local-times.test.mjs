// Chad, Dec 23 2026, on a layover in Redmond (Pacific), home base Phoenix:
// "We're an hour off somewhere". His real day, checked against the airline app.
process.env.TZ = 'America/Los_Angeles';
import { lift, src as maybeSrc } from './lift-from-app.mjs';
import fs from 'node:fs';
const src = maybeSrc || fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const fns = ['airportTimezone', 'flightRoute', 'tzOffsetHours', 'eventTz', 'clock24', 'clock12', 'eventClockRange', 'stationTz', 'stationTimeNote', 'isDutyFreeRow', 'scheduleRowAllDay', 'fmtLocalForAI', 'fmtDutyEnd', 'tripDayDuty', 'getTripBounds'];
const line = re => re.exec(src)[0];
const F = (n, o, d, s, e, x) => ({ type: 'flight', summary: 'FLT ' + n, origin: o, destination: d, start: s, end: e, ...x });
const day = [
  F(3629, 'PHX', 'RDM', '2026-12-23T05:19:00.000Z', '2026-12-23T07:59:00.000Z'),
  { type: 'layover', summary: 'Layover in RDM', airport: 'RDM', origin: '', destination: '', start: '2026-12-23T07:59:00.000Z', end: '2026-12-23T20:32:00.000Z' },
  F(3687, 'RDM', 'PHX', '2026-12-23T21:32:00.000Z', '2026-12-24T00:07:00.000Z'),
  F(4032, 'PHX', 'MRY', '2026-12-24T00:47:00.000Z', '2026-12-24T02:54:00.000Z'),
  F(3582, 'MRY', 'PHX', '2026-12-24T03:24:00.000Z', '2026-12-24T05:20:00.000Z'),
];
const a = new Function('getActiveSchedule', line(/^const AIRPORT_TZ_PACKED = .*$/m) + '\nlet _airportTzMap = null;\n' + line(/^const ROUTE_RE = .*$/m) + '\n' + line(/^const TURN_MAX_MIN = .*$/m) + '\n' + fns.map(lift).join('\n') + '\nreturn {' + fns.join(',') + '};')(() => ({ events: day }));
const rows = day.slice(1).map(a.eventClockRange);
t('every row matches the airline app', JSON.stringify(rows) === JSON.stringify(['23:59–12:32', '13:32–17:07', '17:47–18:54', '19:24–22:20']), rows);
t('mixed clocks are explained', /local to its airport/.test(a.stationTimeNote(day)));
t('one clock needs no note', a.stationTimeNote([day[1]]) === '');
t('an unknown airport falls back to the phone', a.eventClockRange(F(1, '', '', day[2].start, day[2].end)) === '13:32–16:07');
t('wall-clock-only files are not shifted twice', a.eventClockRange({ ...day[2], localFromDescription: true }) === '13:32–16:07');
t('the last landing is 10:20 PM in Phoenix', /10:20 PM$/.test(a.fmtDutyEnd(new Date(day[4].end).getTime())), a.fmtDutyEnd(new Date(day[4].end).getTime()));
const d = a.getTripBounds(day, new Date('2026-12-23T18:05:00Z')).days.pop();
t('duty runs from report to the last arrival', d.dutyHours === 8.8 && d.flightHours === 6.6, d);
t('the coach gets named local times', /12:32 PM PST/.test(d.firstReportLocal) && /1:32 PM PST/.test(d.firstDepartureLocal) && /10:20 PM MST/.test(d.lastDutyEndLocal), d);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

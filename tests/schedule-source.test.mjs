// getActiveSchedule must honour the member's Schedule source setting, so the
// AI coaches can never describe a trip the member's own schedule denies.
let ST = {};
function autoScheduleSource(now, calendarEvents, icsEvents) {
  const cal = calendarEvents || [], ics = icsEvents || [];
  if (!cal.length) return 'ics';
  if (!ics.length) return 'calendar';
  return 'calendar';
}
function getActiveScheduleInner() {
  if (ST.scheduleSource === 'ics') return { source: 'ics', events: ST.flightSchedule || [] };
  if (ST.scheduleSource === 'calendar') return { source: 'calendar', events: ST.calendarEvents || [] };
  return { source: autoScheduleSource(new Date(), ST.calendarEvents, ST.flightSchedule), events: null };
}
function getActiveSchedule() {
  const r = getActiveScheduleInner();
  if (r.events === null) r.events = r.source === 'ics' ? (ST.flightSchedule || []) : (ST.calendarEvents || []);
  return r;
}

// Chad's real shape on Dec 1 2026: a stale trip in the device calendar, an
// uploaded file that correctly shows no trip.
const staleTrip = { type: 'trip', title: '10027 (Historical)', start: '2026-12-01T21:40:00Z', end: '2026-12-05T02:57:00Z' };
const icsQuietDay = { type: 'dutyfree', summary: 'Duty free period', start: '2026-11-30T07:00:00.000Z', end: '2026-12-01T06:59:59.000Z' };

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

ST = { scheduleSource: 'ics', calendarEvents: [staleTrip], flightSchedule: [icsQuietDay] };
let r = getActiveSchedule();
t("'ics' uses the uploaded file", r.source === 'ics' && r.events[0] === icsQuietDay);
t("'ics' ignores a stale calendar trip", !r.events.includes(staleTrip));

ST = { scheduleSource: 'calendar', calendarEvents: [staleTrip], flightSchedule: [icsQuietDay] };
r = getActiveSchedule();
t("'calendar' uses the device calendar", r.source === 'calendar' && r.events[0] === staleTrip);

ST = { scheduleSource: 'auto', calendarEvents: [staleTrip], flightSchedule: [icsQuietDay] };
r = getActiveSchedule();
t("'auto' still prefers the calendar when both have data", r.events[0] === staleTrip);

ST = { scheduleSource: 'auto', calendarEvents: [], flightSchedule: [icsQuietDay] };
t("'auto' falls back to the file when the calendar is empty", getActiveSchedule().events[0] === icsQuietDay);

ST = { scheduleSource: 'ics', calendarEvents: [staleTrip], flightSchedule: [] };
r = getActiveSchedule();
t("'ics' with no file gives nothing, never the calendar", r.events.length === 0);

ST = { scheduleSource: 'calendar', calendarEvents: undefined, flightSchedule: undefined };
t('missing data never throws', Array.isArray(getActiveSchedule().events));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

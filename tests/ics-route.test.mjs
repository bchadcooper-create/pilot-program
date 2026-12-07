// Routes from an uploaded MobileCCI schedule (Dec 7 2026).
//
// Chad: "Previously the schedule would provide the route. PHX-SEA. Can we
// bring that back?" MobileCCI writes the route as "Stations: PHX→SEA" in the
// description, and the route pattern had no "→". Loads the whole real app.js
// in a sandbox, the same way tests/ics-parser.test.js does.

import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const qb = () => { const q = {}; ['select','insert','update','upsert','delete','eq','gte','lte','lt','gt','order','limit','maybeSingle','single'].forEach(m => { q[m] = () => q; }); q.then = r => r({ data: null, error: null }); return q; };
const sb = {
  console, addEventListener: () => {},
  document: { addEventListener: () => {}, getElementById: () => null, createElement: () => ({ style: {}, addEventListener: () => {} }), querySelector: () => null },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 },
  navigator: { userAgent: '', onLine: true, serviceWorker: { register: () => Promise.resolve({ addEventListener: () => {} }), addEventListener: () => {}, controller: null } },
  fetch: () => Promise.reject(new Error('no network')),
  supabase: { createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: null } }), getUser: () => Promise.resolve({ data: { user: null } }) }, from: () => qb() }) },
  setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams,
};
sb.window = sb; sb.globalThis = sb;
const ctx = vm.createContext(sb);
const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
vm.runInContext(src, ctx, { filename: 'app.js' });
vm.runInContext('this.ST = ST;', ctx);

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

// Two legs of FLT 4078, exactly as MobileCCI wrote them in Chad's file,
// folded lines and escaped commas included.
const ics = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:FLT-1794582600@mobilecci',
  'DTSTART:20261113T151000Z',
  'DTEND:20261113T181200Z',
  'SUMMARY:FLT 4078',
  'DESCRIPTION:SEQ#: 11103\\nFlight#: 4078\\nStations: PHX→SEA\\nLocal Time: Fr',
  ' i\\, Nov 13\\, 2026 08:10 - Fri\\, Nov 13\\, 2026 10:12',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:FLT-1794597420@mobilecci',
  'DTSTART:20261113T191700Z',
  'DTEND:20261113T221800Z',
  'SUMMARY:FLT 4078',
  'DESCRIPTION:SEQ#: 11103\\nFlight#: 4078\\nStations: SEA→PHX\\nLocal Time: Fr',
  ' i\\, Nov 13\\, 2026 11:17 - Fri\\, Nov 13\\, 2026 15:18',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:Duty-free-period-1@mobilecci',
  'DTSTART:20261111T070000Z',
  'DTEND:20261112T065959Z',
  'SUMMARY:Duty free period',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const parsed = ctx.parseFlightScheduleICS(ics);
const legs = parsed.filter(e => e.type === 'flight');
t('a fresh upload reads the route from "Stations: PHX→SEA"', legs[0]?.origin === 'PHX' && legs[0]?.destination === 'SEA', legs[0]);
t('and the return leg', legs[1]?.origin === 'SEA' && legs[1]?.destination === 'PHX', legs[1]);

// A schedule stored before the fix: parsed, routes empty.
const stored = parsed.map(e => ({ ...e, origin: '', destination: '' }));
const before = JSON.stringify(stored.map(e => [e.start, e.end]));
ctx.backfillIcsRoutes(stored, ics);
t('a stored schedule gets its routes back from the raw file', stored[0].origin === 'PHX' && stored[1].destination === 'PHX', stored.slice(0, 2));
t('times are left exactly as parsed', JSON.stringify(stored.map(e => [e.start, e.end])) === before);
t('a non-flight event is left alone', !stored.find(e => e.type === 'dutyfree').origin);
t('no raw file is harmless', ctx.backfillIcsRoutes([{ type: 'flight', uid: 'x' }], '')[0].origin === undefined);

// A fold can land in the middle of the route ("PHX→SE" / " A").
{
  const folded = 'BEGIN:VEVENT\r\nUID:F1\r\nSUMMARY:FLT 3631\r\nDESCRIPTION:Flight#: 3631\\nStations: PHX→SM\r\n F\\nLocal Time: x\r\nEND:VEVENT';
  const ev = [{ uid: 'F1', type: 'flight', summary: 'FLT 3631', origin: '' }];
  ctx.backfillIcsRoutes(ev, folded);
  t('a route split across a folded line is still found', ev[0].origin === 'PHX' && ev[0].destination === 'SMF', ev[0]);
}

// Loading the profile fills them in.
ctx.applyProfileToState({ flightSchedule: parsed.map(e => ({ ...e, origin: '', destination: '' })), flightScheduleRaw: ics, scheduleSource: 'ics' });
t('loading the profile fills routes in', ctx.ST.flightSchedule.find(e => e.type === 'flight').origin === 'PHX');

// The Today row.
const label = ctx.icsTodayLabel(legs[0]);
t('Today row reads "✈️ 4078 · PHX → SEA"', label === '✈️ 4078 · PHX → SEA', label);
t('a flight without a route keeps its summary', ctx.icsTodayLabel({ type: 'flight', summary: 'FLT 4078' }) === 'FLT 4078');
t('other events keep their summary', ctx.icsTodayLabel({ type: 'dutyfree', summary: 'Duty free period' }) === 'Duty free period');

// Two legs of one flight number, back to back, stay two rows.
const a = { uid: 'a', type: 'flight', summary: 'FLT 4078', origin: 'PHX', destination: 'SEA', start: '2026-12-07T15:30:00Z', end: '2026-12-07T19:01:00Z' };
const b = { uid: 'b', type: 'flight', summary: 'FLT 4078', origin: 'SEA', destination: 'PHX', start: '2026-12-07T19:03:00Z', end: '2026-12-07T22:45:00Z' };
t('two legs of one flight number never merge', ctx.mergeAdjacentEvents([a, b], ctx.icsTodayLabel).length === 2);

// Other spellings still work.
for (const [txt, o, d] of [['FLT 4033 PHX-XNA', 'PHX', 'XNA'], ['PHX > DFW', 'PHX', 'DFW'], ['ORD to LGA', 'ORD', 'LGA'], ['SEA–PHX', 'SEA', 'PHX']]) {
  const r = ctx.flightRoute({ summary: txt });
  t('route from "' + txt + '"', r.origin === o && r.destination === d, r);
}

// Pinned: the uploaded-file branch of Today's Schedule uses the new label.
t('Today card uses icsTodayLabel for upload rows', /mergeAdjacentEvents\(todayScheduleTidy\(ctx\.sched\.todayEvents\), icsTodayLabel\)/.test(src) && /crewEsc\(icsTodayLabel\(e\)\)/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

// Dec 12 2026, Chad: "I want the social crew to be more active." What was
// built, run against the real functions: the post-workout invite, the Today
// invite, the weekly challenge, and the FCF Team account's posts.
import { src, lift, liftConst } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const mem = {};
const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
const ST = { user: { id: 'u1', email: 'chad.c@example.com' }, crew: { loaded: true, profile: null }, username: '', trainingFor: null };
const env = { localStorage, ST, crewIsMember: () => !!(ST.crew && ST.crew.profile), crewEsc: x => String(x), CREW_RULES: 'rules', BADGES: [] };
const fns = ['crewMembersWord', 'crewWeekStart', 'crewChallengeForWeek', 'crewChallengeCounts', 'crewChallengeMine', 'crewChallengeCrewLine',
  'crewInviteSkips', 'crewDebriefInviteVisible', 'crewSuggestedCallsign', 'crewDebriefInviteHtml', 'todayCrewInviteVisible', 'crewPostFace', 'crewStatLine', 'officialChip'];
const code = [/\nconst CREW_CHALLENGES = \[[\s\S]*?\n\];/.exec(src)[0], liftConst('CREW_INVITE_SKIPS_KEY'), liftConst('CREW_INVITE_MAX_SKIPS'), liftConst('TODAY_CREW_INVITE_KEY'), liftConst('FCF_TEAM_ID'),
  'const CREW_ENV_WORD = {};', ...fns.map(lift)].join('\n');
const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));

// Week and rotation
const sat = new Date(2026, 11, 12, 12);                // Sat Dec 12 2026
const ws = api.crewWeekStart(sat);
t('the week starts Monday', ws.getDay() === 1 && ws.getDate() === 7, ws.toString());
const seen = new Set(); for (let w = 0; w < 4; w++) seen.add(api.crewChallengeForWeek(new Date(2026, 11, 7 + w * 7, 12)).kind);
t('four weeks give four different challenges', seen.size === 4, [...seen]);
t('the same week always gives the same challenge', api.crewChallengeForWeek(new Date(2026, 11, 8)).kind === api.crewChallengeForWeek(new Date(2026, 11, 13, 20)).kind);

// My progress
const sessions = [
  { date: new Date(2026, 11, 8, 9).toISOString(), env: 'room', muscle_group: 'Upper Push' },
  { date: new Date(2026, 11, 10, 9).toISOString(), env: 'comm', muscle_group: 'Walk' },
  { date: new Date(2026, 11, 11, 9).toISOString(), env: 'comm', muscle_group: 'Cardio', ouraActivity: 'yardwork' },
  { date: new Date(2026, 11, 5, 9).toISOString(), env: 'room', muscle_group: 'Lower Body' },   // last week
];
t('any: this week only, yardwork left out', api.crewChallengeMine({ kind: 'any' }, sessions, sat) === 2);
t('away: hotel room counts', api.crewChallengeMine({ kind: 'away' }, sessions, sat) === 1);
t('cardio: the walk counts, the yardwork does not', api.crewChallengeMine({ kind: 'cardio' }, sessions, sat) === 1);
const L = x => api.crewChallengeCrewLine(x);
t('the crew line never invents people', L({ active: 0, done: 0 }) === 'Nobody on the crew has started it yet. Be the first.');
t('grammar (Chad, Dec 15): one member, finished', L({ active: 1, done: 1 }) === '1 crew member has finished it this week.', L({ active: 1, done: 1 }));
t('grammar: one member, not finished', L({ active: 1, done: 0 }) === '1 crew member is on it this week.', L({ active: 1, done: 0 }));
t('grammar: several, some finished', L({ active: 3, done: 1 }) === '3 crew members are on it this week. 1 has finished.' && L({ active: 3, done: 2 }) === '3 crew members are on it this week. 2 have finished.', [L({ active: 3, done: 1 }), L({ active: 3, done: 2 })]);
t('grammar: several, all finished', L({ active: 2, done: 2 }) === '2 crew members have finished it this week.');

// Post-workout invite
t('a non-member sees the invite after a workout', api.crewDebriefInviteVisible() === true);
t('the call sign is suggested from the email when there is no name', /value="chadc"/.test(api.crewDebriefInviteHtml()));
t('the rules still have to be agreed to', /id="crewRules" type="checkbox"/.test(api.crewDebriefInviteHtml()));
ST.trainingFor = { id: 'client' };
t('not shown to a trainer logging for a client', api.crewDebriefInviteVisible() === false);
ST.trainingFor = null;
mem.fcf_crew_invite_skips = '3';
t('three "Not now"s and it stops asking', api.crewDebriefInviteVisible() === false);
delete mem.fcf_crew_invite_skips;
ST.crew.profile = { callsign: 'X' };
t('members never see it', api.crewDebriefInviteVisible() === false && api.todayCrewInviteVisible() === false);
ST.crew.profile = null;

// Today invite
t('Today invite shows for non-members', api.todayCrewInviteVisible(Date.now()) === true);
mem.fcf_today_crew_invite_hidden_until = String(Date.now() + 1000);
t('"Not now" hides it until the date', api.todayCrewInviteVisible(Date.now()) === false && api.todayCrewInviteVisible(Date.now() + 2000) === true);

// FCF Team posts
const team = { kind: 'team', title: 'Tip: walk the layover', user_id: '0fc7ea30-0000-4000-8000-0000000fc7ea', env: 'room', seconds: 60 };
t('team posts read as a tip', api.crewPostFace(team).icon === '💡' && api.crewPostFace(team).title === team.title);
t('team posts carry no workout stats', api.crewStatLine(team) === '');
t('the team account is labeled OFFICIAL', /OFFICIAL/.test(api.officialChip(team.user_id)) && api.officialChip('someone') === '');
t('team posts have no comment button (nobody answers them)', /a\.kind === 'team' \? '' : '<button[^\n]*crewToggleComments/.test(lift('crewCardHtml')));
t('the debrief shows the invite', /parts\.push\(crewDebriefInviteHtml\(\)\);/.test(lift('renderDebrief')));
t('Today shows the invite', /parts\.push\(todayCrewInviteHtml\(\)\);/.test(lift('renderToday')));
t('joining from the debrief posts the workout just finished', /ST\.lastDebrief\.session && ST\.lastDebrief\.key[\s\S]{0,120}crewPostSession\(ST\.lastDebrief\.session, ST\.lastDebrief\.key, \{ force: true \}\)/.test(lift('crewJoin')));
t('a member following nobody opens on Everyone', /c\.scope === 'following' && c\.followingSet && c\.followingSet\.size === 0 && !c\.scopePicked\) c\.scope = 'all';/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

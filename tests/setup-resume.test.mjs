// Setup progress must be readable from the data alone, so an interrupted
// member can be picked back up on any launch and any device.
let ST = {};
function setupSteps() {
  return [
    { key: 'body',     label: 'Body metrics: sex, height, age, weight', done: !!(ST.sex && ST.lastWeight) },
    { key: 'training', label: 'Mission objective and fitness level',    done: !!ST.goalPicked },
    { key: 'schedule', label: 'Your flight schedule',                   done: !!(ST.flightSchedule?.length || ST.calendarEvents?.length) },
  ];
}
const setupRemaining = () => setupSteps().filter(s => !s.done).length;
const setupIncomplete = () => setupRemaining() > 0;

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

ST = {};
t('a brand new member has all three left', setupRemaining() === 3 && setupIncomplete());

// the exact case that used to be lost: interrupted after body metrics
ST = { sex: 'male', lastWeight: 198 };
t('after body metrics, two left', setupRemaining() === 2);
t('and setup is still open', setupIncomplete() === true);

ST = { sex: 'male', lastWeight: 198, goalPicked: true };
t('after picking a goal, one left', setupRemaining() === 1);

ST = { sex: 'male', lastWeight: 198, goalPicked: true, flightSchedule: [{ start: '2026-12-05' }] };
t('an uploaded schedule finishes it', setupRemaining() === 0 && !setupIncomplete());

ST = { sex: 'male', lastWeight: 198, goalPicked: true, calendarEvents: [{ start: '2026-12-05' }] };
t('a synced calendar finishes it too', setupIncomplete() === false);

// half-entered body metrics must not count as done
ST = { sex: 'male' };
t('sex without weight is not done', setupSteps()[0].done === false);
ST = { lastWeight: 198 };
t('weight without sex is not done', setupSteps()[0].done === false);

// goal and level both have defaults, so only the explicit flag can say
ST = { goal: 'longevity', level: 'intermediate' };
t('defaults alone never count as picked', setupSteps()[1].done === false);

// an empty schedule array is not a schedule
ST = { sex: 'male', lastWeight: 198, goalPicked: true, flightSchedule: [] };
t('an empty schedule leaves it open', setupIncomplete() === true);

// finishing on one device must read as finished on the next
const fromProfile = { sex: 'female', lastWeight: 141, goalPicked: true, flightSchedule: [{ start: 'x' }] };
ST = { ...fromProfile };
t('a profile hydrated on another device reads as done', setupIncomplete() === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

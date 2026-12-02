// Self-contained: app.js is a browser script, not a module, so the logic
// under test is duplicated here. Keep in sync with app.js.
//
// Guards two Dec 2 2026 reports:
//   "Ensure if the trainer has oura that his personal data isn't populating
//    these fields" — the condition card described the trainer, not the
//    client, and the sleep field wrote to the trainer's own daily inputs.
//   "After each update, it kicks the trainer out of whatever they were
//    doing" — the service worker reload was unconditional.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

// ── whose numbers the condition card is showing ──────────────────────────
let persisted = 0;
const persistDailyInputs = () => { persisted++; };

function setReadiness(ST, n) {
  ST.readiness = n;
  if (!ST.trainingFor) persistDailyInputs();
  ST.fatigue = n <= 2 ? 'nogo' : n === 3 ? 'marginal' : 'go';
  ST.fatigueTouched = true;
}
function setSleepHours(ST, v) {
  ST.sleepHours = parseFloat(v) || null;
  if (!ST.trainingFor) persistDailyInputs();
}
// Which branch the card renders. The trainer's ring must never speak for a client.
const usesOuraPath = ST => !!(ST.ouraConnected && ST.ouraRowIsToday && !ST.trainingFor);

const CLIENT = { id: 'uuid-capt', name: 'Capt Coop' };

// A trainer with a connected ring, logging for someone else.
let ST = { ouraConnected: true, ouraRowIsToday: true, trainingFor: CLIENT };
t("a connected trainer's ring does not drive a client's condition", usesOuraPath(ST) === false);
ST = { ouraConnected: true, ouraRowIsToday: true, trainingFor: null };
t('the same trainer still gets the Oura path for their own workout', usesOuraPath(ST) === true);
ST = { ouraConnected: false, ouraRowIsToday: false, trainingFor: null };
t('a member with no ring gets the manual path', usesOuraPath(ST) === false);

persisted = 0;
ST = { trainingFor: CLIENT };
setReadiness(ST, 4);
setSleepHours(ST, '6.5');
t("a client's self-check never writes the trainer's daily inputs", persisted === 0);
t("the client's self-check still rides into the session", ST.readiness === 4);
t("the client's sleep still rides into the session", ST.sleepHours === 6.5);
t('the self-check still suggests a condition', ST.fatigue === 'go');

persisted = 0;
ST = { trainingFor: null };
setReadiness(ST, 2);
setSleepHours(ST, '5');
t('a member logging for themselves still persists', persisted === 2);
t('a low self-check still maps to NO-GO', ST.fatigue === 'nogo');
setReadiness(ST, 3);
t('a middling self-check maps to MARGINAL', ST.fatigue === 'marginal');

// ── the trainer's own day is put away and handed back ────────────────────
function startTrainerSession(ST, client) {
  ST.trainingFor = client;
  ST.trainerSelfInputs = {
    sleepHours: ST.sleepHours, readiness: ST.readiness,
    fatigue: ST.fatigue, fatigueTouched: ST.fatigueTouched,
  };
  ST.sleepHours = null; ST.readiness = null; ST.fatigue = 'go'; ST.fatigueTouched = false;
}
function restoreTrainerSelfInputs(ST) {
  const self = ST.trainerSelfInputs;
  ST.trainerSelfInputs = null;
  if (!self) return;
  ST.sleepHours = self.sleepHours; ST.readiness = self.readiness;
  ST.fatigue = self.fatigue; ST.fatigueTouched = self.fatigueTouched;
}

ST = { sleepHours: 7.5, readiness: 5, fatigue: 'go', fatigueTouched: true, trainingFor: null };
startTrainerSession(ST, CLIENT);
t("the trainer's own sleep is cleared off the client's card", ST.sleepHours === null);
t("the trainer's own self-check is cleared", ST.readiness === null);
t('the condition starts un-touched for the client', ST.fatigueTouched === false);
setReadiness(ST, 2);
t("the client's own low self-check applies", ST.fatigue === 'nogo');
ST.trainingFor = null;
restoreTrainerSelfInputs(ST);
t("the trainer's sleep comes back after the session", ST.sleepHours === 7.5);
t("the trainer's self-check comes back", ST.readiness === 5);
t("the trainer's own condition comes back, not the client's", ST.fatigue === 'go');
t("the trainer's touched flag comes back", ST.fatigueTouched === true);
t('restoring twice does not throw', (restoreTrainerSelfInputs(ST), true));
t('restoring with nothing stashed leaves values alone', ST.sleepHours === 7.5);

// ── prefill from what the client shared ──────────────────────────────────
function applySharedSleep(ST, row) {
  if (!row) return;
  if (ST.sleepHours == null && row.sleep_hours != null) ST.sleepHours = Number(row.sleep_hours);
  if (ST.readiness == null && row.readiness != null) {
    ST.readiness = row.readiness;
    if (!ST.fatigueTouched) ST.fatigue = row.readiness <= 2 ? 'nogo' : row.readiness === 3 ? 'marginal' : 'go';
  }
}
ST = { sleepHours: null, readiness: null, fatigue: 'go', fatigueTouched: false };
applySharedSleep(ST, { sleep_hours: '6.25', readiness: 3, day: '2026-12-02' });
t('shared sleep prefills the field', ST.sleepHours === 6.25);
t('shared sleep arrives as a number, not a string', typeof ST.sleepHours === 'number');
t('a shared self-check prefills', ST.readiness === 3);
t('a shared self-check sets the condition it maps to', ST.fatigue === 'marginal');

ST = { sleepHours: 8, readiness: 5, fatigue: 'go', fatigueTouched: true };
applySharedSleep(ST, { sleep_hours: '6.25', readiness: 1 });
t('what the trainer already typed is not overwritten', ST.sleepHours === 8);
t('a self-check the trainer already set is not overwritten', ST.readiness === 5);
t('a condition the trainer already chose is not overwritten', ST.fatigue === 'go');

ST = { sleepHours: null, readiness: null, fatigue: 'go', fatigueTouched: false };
applySharedSleep(ST, null);
t('nothing shared leaves the card empty', ST.sleepHours === null && ST.readiness === null);
applySharedSleep(ST, { sleep_hours: null, readiness: null });
t('an empty shared row leaves the card empty', ST.sleepHours === null);
applySharedSleep(ST, { sleep_hours: '7', readiness: null });
t('sleep shared without a self-check still prefills', ST.sleepHours === 7 && ST.readiness === null);

// ── the update reload waits for a safe moment ────────────────────────────
let reloads = 0;
function makeReloader() {
  let done = false, pending = false;
  const busy = ST => !!(ST && (ST.workout || ST.trainingFor));
  return {
    fire(ST) {
      if (done) return;
      if (busy(ST)) { pending = true; return; }
      done = true; reloads++;
    },
    get pending() { return pending; },
    tick(ST) { if (pending) this.fire(ST); },
  };
}

reloads = 0;
let r = makeReloader();
r.fire({ workout: { taxi: [] }, trainingFor: CLIENT });
t('an update mid trainer session does not reload', reloads === 0);
t('the reload is remembered as pending', r.pending === true);
r.tick({ workout: { taxi: [] }, trainingFor: CLIENT });
t('it keeps waiting while the session runs', reloads === 0);
r.tick({ workout: null, trainingFor: null });
t('it reloads once the session is over', reloads === 1);
r.tick({ workout: null, trainingFor: null });
t('it does not reload a second time', reloads === 1);

reloads = 0;
r = makeReloader();
r.fire({ workout: null, trainingFor: null });
t('an update with nothing in progress reloads immediately', reloads === 1);

reloads = 0;
r = makeReloader();
r.fire({ workout: { taxi: [] }, trainingFor: null });
t("a member's own workout also holds the reload", reloads === 0);
r.tick({ workout: null, trainingFor: null });
t('and reloads when they finish', reloads === 1);

reloads = 0;
r = makeReloader();
r.fire(null);
t('no state at all is not treated as busy', reloads === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

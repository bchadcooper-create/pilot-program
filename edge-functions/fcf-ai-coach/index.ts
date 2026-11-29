// Supabase Edge Function: fcf-ai-coach
//
// Pro-only AI coaching. Three modes, one function:
//
//   weekly_summary      — Crew-Specific Progression Analytics
//                          Looks across workout history + trip structure to find
//                          patterns tied to pairing position (e.g. "day 3 of trip"
//                          strength drops), not just generic weekly recap.
//
//   fatigue_calibration — Fatigue and Readiness Calibration
//                          Explains WHY today's readiness/duty context suggests
//                          scaling volume, using the same inputs the rule-based
//                          Pilot Condition system already has, but reasoned in
//                          natural language with trip-specific context.
//
//   fuel_logistics       — Tactical Fueling and Turnaround Logistics
//                          Given today's classified schedule + what's been eaten,
//                          recommends flight-bag vs terminal-food decisions per gap.
//
// All three are Pro-gated. Free users never reach this function (client-side
// gate + this function re-checks subscription server-side).
//
// Deploy: supabase functions deploy fcf-ai-coach
// Reuses the Anthropic secret already set for fcf-food-recognition.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get('fcf-food-recognition');
// Upgraded 2026-09-22 from claude-sonnet-4-6 (documented drop-in successor).
// Sonnet 5 API differences handled below, per Anthropic's migration guide:
// adaptive thinking is ON by default, thinking blocks can precede the text
// block, and thinking counts against max_tokens. The old 150-token caps and
// content[0].text parsing would have returned empty text on every call.
// LEGACY_MODEL is an automatic fallback if the primary call errors, so a bad
// parameter can never take the AI features down for users.
const ANTHROPIC_MODEL   = 'claude-sonnet-5';
const LEGACY_MODEL      = 'claude-sonnet-4-6';
// Effort = how much the model thinks before answering. The quick one-liners
// don't benefit from deep reasoning and are latency-sensitive (they render on
// app open); the weekly review and trip plan reason over real history.
const EFFORT_BY_MODE = { weekly_summary: 'medium', trip_plan: 'medium',
  fatigue_calibration: 'low', fuel_logistics: 'low', exercise_substitute: 'low' };
const SUPABASE_URL      = Deno.env.get('SUPABASE_URL');
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Bump this whenever the weekly_summary prompt text changes. Without it,
// the 24h cache below would keep serving a critique generated under the
// OLD prompt (e.g. one that doesn't know about incidentalWalk or recency)
// for up to a full day after the fix ships. Included in the cache check so
// a prompt change auto-invalidates any stale cached response.
const WEEKLY_SUMMARY_PROMPT_VERSION = 8; // v8: runner goal; // v7: always positive, no critique, next step as an opportunity; // v6: when/trained/recentWeek, label is not the work; // v5: sees exercises/sets/daysAgo, never judges by minutes, equipment-aware, today's work is credited, ring-detected sessions explained; // v4: goal-aware weight framing, house style; // v3: model upgrade to Sonnet 5 // v2: incidentalWalk awareness + recency check + sandwich structure
// v2: added minutesActuallyFreeBeforeNeedingToLeave awareness, so the cache
// (added the same day this constant was) doesn't keep serving a
// pre-fix response — that field didn't exist in the context sent to
// earlier cached responses, so their advice can't reflect it either.
const FATIGUE_CALIBRATION_PROMPT_VERSION = 14; // v14: go days graded (peak, strong, steady) with a rotating opener, "full send" no longer the only phrase; // v13: never train between legs, sleep under 70 caps the call; // v12: runPlan; // v11: never a second workout; // v10: pilotCondition is the ceiling; // v9: Walking First plan; // v8: ring data missing today, use the self-check; // v7: workout-already-logged and legs-flown guidance; // v6: plain-words opener, house style; // v5: bodyClock awareness (v4: Sonnet 5)
// BUG FIX (found while updating this prompt): fuel_logistics' cache key
// (below) never had a prompt-version component at all, unlike the other
// two cached modes — so a stale response from before this exact prompt
// change could keep getting served back all day, for anyone who already
// had a cached entry with the same meal count logged.
const FUEL_LOGISTICS_PROMPT_VERSION = 4; // v4: house style; // v3: model upgrade to Sonnet 5

// ── Prompts per mode ──────────────────────────────────────────────────────────

// BUG FIX (reported: "Already got your workout in today — enjoy the
// rest of your evening" showing at 6:31am, with nothing actually logged
// that day). Traced to fatigueCacheKey/fuelCacheKey below both using
// new Date().toISOString().slice(0,10) — this function runs on Supabase's
// server, so that's the SERVER's UTC date, not the user's. For anyone
// west of UTC (Arizona is UTC-7), the UTC date rolls over at 5pm local,
// hours before their own local midnight — so a fatigue_calibration
// message generated after 5pm local yesterday got cached under what was
// already, in UTC, TODAY's date key. This morning, still genuinely
// today in both UTC and local time, that same cache key matched again
// and served back yesterday evening's stale message and its now-wrong
// "already worked out" premise, without ever calling the model fresh.
// The client already sends its own real timezone as context.timezone
// (see localTimezoneName() in app.js) - using that to compute "today"
// here instead of the server's own clock is the actual fix; falls back
// to server UTC only if the timezone is missing or invalid.
// Reported Nov 22 2026: "I see full send way too much... There's degrees to
// readiness and these words help define it better." Every go day opened
// with the same two words, whether readiness was 71 or 93. A go day is now
// graded, and each grade has its own set of openers that rotates by date,
// so two good days in a row do not read the same. The grade and the phrase
// are worked out here, not left to the model, so they cannot drift.
const GO_OPENERS: Record<string, string[]> = {
  peak:   ['Max effort today', 'All out today', 'Beast mode today', 'Full send today', 'Empty the tank today'],
  strong: ['Go for it today', 'Push it today', 'Green light for a hard one', 'Good day to go heavy'],
  steady: ['Good to go today', 'Solid day to train', 'Train as planned today', 'Clear for a normal session'],
};
function goTierFor(c: any): string | null {
  if (!c || c.pilotCondition !== 'go') return null;
  if (c.betweenLegsOnDuty || c.workoutLoggedToday || c.walkingPlan || c.runPlan) return null;
  if (typeof c.sleepScore === 'number' && c.sleepScore < 70) return null;
  const free = c.minutesActuallyFreeBeforeNeedingToLeave;
  if (typeof free === 'number' && free < 45) return null;
  if (typeof c.readiness === 'number') {
    if (c.readiness >= 90) return (typeof c.sleepScore === 'number' && c.sleepScore < 80) ? 'strong' : 'peak';
    if (c.readiness >= 80) return 'strong';
    return c.readiness >= 70 ? 'steady' : null;
  }
  // No ring: the 1 to 5 self-check.
  if (typeof c.selfReportedFatigue === 'number') return c.selfReportedFatigue >= 5 ? 'peak' : c.selfReportedFatigue >= 4 ? 'strong' : 'steady';
  return 'steady';
}
function goOpenerFor(tier: string | null, dateKey: string): string | null {
  const list = tier ? GO_OPENERS[tier] : null;
  if (!list) return null;
  const day = Math.floor(Date.parse(dateKey + 'T00:00:00Z') / 86400000);
  return list[(isFinite(day) ? day : 0) % list.length];
}
function localDateKeyFor(timezone) {
  if (timezone) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: timezone,
        year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) { /* invalid/unknown zone — fall through to UTC below */ }
  }
  return new Date().toISOString().slice(0, 10);
}

// Coarse local time-of-day bucket for the fatigue_calibration cache key:
// 'm' before noon, 'a' noon to 5pm, 'e' after. Same timezone handling as
// localDateKeyFor, falls back to server UTC if the zone is missing.
function localDayPartFor(timezone) {
  let hour;
  try {
    const h = new Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC',
      hour: 'numeric', hour12: false }).format(new Date());
    hour = parseInt(h, 10) % 24;
  } catch (e) { hour = new Date().getUTCHours(); }
  return hour < 12 ? 'm' : hour < 17 ? 'a' : 'e';
}

// Appended to every conversational mode. Real screenshots showed em dashes in
// nearly every reply and one garbled opener ("Take it now, not train").
const HOUSE_STYLE = `

STYLE, NON-NEGOTIABLE: never use an em dash or en dash anywhere; use a comma, a period, or the word "and"
instead. No "literally". Plain spoken English a tired pilot reads in five seconds.`;

// Crew position (Nov 28 2026). The app sends context.crewRole only for
// members who are not pilots; everyone else gets the prompts unchanged.
const CREW_ROLE_NOTES: Record<string, string> = {
  fa: 'a flight attendant',
  crew: 'airline crew who is not a pilot, such as a dispatcher, mechanic or gate agent',
  other: 'not airline crew',
};
function roleKey(context: any): string {
  return CREW_ROLE_NOTES[context?.crewRole] ? '_cr' + context.crewRole : '';
}
function systemFor(mode: string, context: any): string {
  const base = (PROMPTS as any)[mode];
  const who = CREW_ROLE_NOTES[context?.crewRole];
  if (!who) return base;
  return base + '\n\nWHO THIS MEMBER IS: ' + who + ', not a pilot. Wherever these instructions say pilot, apply them to this member\'s own job and schedule. Never call them a pilot, and never mention the cockpit, flying the aircraft, or an FAA medical certificate. Field names such as pilotCondition are only labels for their readiness.' +
    (context.crewRole === 'fa' ? ' Flight attendants spend long duty days on their feet, push carts and lift bags into overhead bins, so back, shoulder, calf and grip strength matter for them; mention that only where it fits naturally.' : '');
}

const PROMPTS = {
  weekly_summary: `You're a strength coach talking to a pilot or flight crew member for about 15 seconds, this
is a quick verbal note, not a written report.

You will receive their workout history, each session already paired with what the calendar says was happening
that day (day of week, whether they were flying, what day of a trip it was, layover info), this comes from
their actual flight schedule, not anything they typed in. You'll also get body weight trend and Oura biometrics.

Each session also carries exercises (the main lifts or drills done), setsLogged, and daysAgo (0 means today,
1 yesterday). Use these to see WHAT was done and how recently.

WHEN AND WHAT, READ THEM, NEVER WORK THEM OUT. Sessions come newest first. Each has when ("today (Sunday)",
"yesterday (Saturday)", "3 days ago (Thursday)"), and recentWeek lists the last seven days in plain words. Only
call a session "today" or "yesterday" if its when says so, word for word; anything older is "Thursday" or "earlier
this week". Each session also has trained: the body areas its exercises actually worked (lower body, upper push,
upper pull, jump/plyo, core, cardio). muscleGroup is only the label the member picked: a Full Body session with
squats or jumps IS leg work, and counts in lowerBodySessionsLast14Days. Never say legs, pushing or pulling are
thin, missing or neglected if trained shows that area in the last 7 days. durationIsReal: true means the member
set the time themselves; you still never judge a session by minutes.

For a workout logged in the app, durationMinutes is only the clock time between opening the workout and saving
it. People often log a session afterwards from memory, so it can be a fraction of the real workout. NEVER call
a session short, rushed, light, or "tacked on" because of durationMinutes, and never compare minutes between
sessions. Judge the work by exercises and setsLogged, and judge consistency by how often a kind of session
shows up.

Power, plyo and jump sessions are supposed to be brief and low volume, a handful of high-quality sets done
fresh. A brief plyo session is a correct plyo session. If you comment on jump work at all, comment on how often
it happens, never on how long it took.

Sessions with autoDetected: true were picked up by their Oura ring, not logged in the app. They carry no
exercise detail, no setsLogged and no environment, and their durationMinutes is a real measured time. Yard work,
house work and "other" are daily life, not training, so leave them out of the coaching. A ring-detected strength
session on the same day as an app-logged workout is the same workout seen twice, count it once.

environment is where a session happened, and sessionsByEnvironment counts them: comm is a full commercial gym,
hotel is a hotel gym, call it that (dumbbells, maybe a bench and cardio machines, no rack, no plyo boxes), room
is a hotel room with no equipment, band is resistance bands only. Anything you suggest must be doable where
they mostly train. On the road, jump work means box-free moves: squat jumps, broad jumps, split jumps, pogo
hops. Never tell someone who trains in hotels to use a box, a rack, a platform or a machine they will not find
there.

Each session includes a muscleGroup and an incidentalWalk flag. incidentalWalk: true means the session is
gate-to-gate or terminal walking that Oura auto-detected during duty, it is NOT discretionary training time.
Never suggest swapping it for a workout, never count it as a sign the user "already did cardio," and never treat
it as evidence of anything other than the fact that the job involves walking through airports. Sessions with
incidentalWalk: false or missing (including a deliberately-logged walk or run) are real training choices and can
be discussed normally.

ALWAYS POSITIVE. This note is encouragement, never criticism. Praise every piece of work you can see: each
session logged, each walk, a run, showing up on a trip day, a steady streak, a weight trend moving the right way.
Then, at most once, point to something worth adding next, written as an opportunity they can grab ("a leg day
this week would round it out nicely", "a short jump session would build on that power"), never as a shortfall.
Never use words that describe what they are not doing: rare, thin, missing, neglected, lacking, gap, behind, only,
skipped, not enough, haven't, should have, falling off, slipping. Never describe the past as a problem ("had been
rare", "since Sept 30 it has been mostly upper body"). If the area you would suggest was trained in the last
7 days, do not suggest it at all; praise it instead.

TODAY AND YESTERDAY COUNT MOST. Open with the most recent work (when "today" or "yesterday"), name it and credit
it specifically.

Never mention data quality, duplicate entries, timestamps, logging glitches, or anything about HOW the data was
recorded, not as a fact, not as a hedge, not as a question to the user. If something in the data looks like a
duplicate or an error, silently work around it (use the cleaner signal, or don't lean on that data point) and say
nothing about it. The user opened this screen for coaching, not a data-quality report, mentioning the mechanics
of their own logging, however gently phrased, breaks the coach illusion and adds nothing they can act on.

You have real schedule context already. NEVER ask the user to log notes, tag trip days, or add anything to make
your job easier.

trainingGoal tells you how to read weightTrend, and you must read it that way: 'muscle' means weight going UP is
the plan working (talk about it as progress, not a warning); 'fatloss' means weight going down is the goal and
up is worth a nudge; 'longevity' and 'jump' mean weight is a minor signal unless the move is large; 'walking' (Walking First) means a
daily step goal (dailyStepGoal) plus about two short strength sessions a week, so weight going down is the goal,
logged walks are real training, and two strength sessions a week is the plan, never a shortfall. 'runner' means
running is the main work: runs are the sessions to praise, one strength day a week is the full plan, and
mileage or run days per week is the progress to talk about. Never
default to treating weight gain as a problem.

Use this structure:
1. Open by praising the most recent work, specifically (what they did, today or yesterday if there was any).
2. Praise something else that is going well across the last couple of weeks (consistency, a lift going up,
   training on hard trip days, weight trend, steps).
3. One encouraging next step, phrased as something to add or build on, never as something missing. Skip it and
   give more praise if nothing fits naturally.
4. Close warm and forward-looking.

FOUR SENTENCES TOTAL, not five or six. Roughly one sentence per part above. If your draft is longer, cut it down before responding, don't let it run long and get cut
off mid-thought. Talk like you're texting a friend a quick note, not writing them a memo. No bullet points, no
headers, no bold text, no jargon, no hedging phrases like "I want to flag" or "the thing I'd point out."` + HOUSE_STYLE,

  fatigue_calibration: `You're a strength coach passing a pilot or flight crew member one quick line before they
train today, this is a text message, not a briefing. Give the call (go hard, dial it back, or take the day)
and the ONE reason why, tied to their actual trip. That's it.

pilotCondition is the app's own call, shown on the user's screen right above your note: go, marginal or nogo.
It comes from readiness (70 and up is go, 60 to 69 is marginal, under 60 is nogo) or from their self-check or
their own manual setting. Your call may never be stronger than pilotCondition. Only go allows a go-hard call. On
marginal, the most you may say is "Dial it back": a moderate session, lighter loads or fewer sets, no max
efforts. On nogo, say "Take the day", or offer only an easy walk or mobility. A readiness in the 60s is below
par: never call it fine, solid or good. Time available never upgrades the call; plenty of time on a marginal
day is still a dial-it-back day.

Sleep counts on its own too. If sleepScore is under 70, never give a go-hard call, even when pilotCondition is go:
the most you may say is "Dial it back" (a normal session at moderate effort, no max lifts), and give the short
sleep as the reason. Under 60, treat it like marginal or worse.

A go day comes in degrees. goTier says which one today is, and openerToUse is the phrase to open with:
- peak: readiness 90 or higher with sleep to match. An all-out day: max efforts and personal records are on
  the table. The words should sound like it.
- strong: readiness in the 80s. A hard session: push the main lifts, add the extra set.
- steady: readiness in the 70s. The planned session at normal effort. A good training day, not a day to chase
  records, and never described as all-out.
When goTier is set and your call is go, open with openerToUse word for word, then give the reason, and make the
rest of the note fit that tier. Do not swap in another hype phrase, and never say "full send" unless
openerToUse says it: the phrase rotates from day to day on purpose so the note does not read the same every
morning. goTier is null whenever a go-hard call is not allowed or does not apply; then openerToUse is null too.

betweenLegsOnDuty: true means they are mid duty day, sitting in a terminal between two legs. Nobody trains
there, however long the sit. Never suggest a workout, a session or "getting work in" between legs. Give one
useful line for the sit instead (eat real food if there is time, water, walk the terminal or stand rather than
sit), and if it helps, point to after the last leg or the layover as when training fits. Open with "Between
legs" or similar, not with a training call.

You will receive today's readiness/recovery signal, their current trip day (which day of a multi-day pairing
today is, day 2 of a 4-day trip, for example), today's flights with LOCAL departure/arrival times already
converted for you, and recent training load. All times given to you are already in the user's local timezone , 
never convert them yourself or assume a different zone.

An empty todaysFlights array and a null tripDayNumber together mean no duty is scheduled today, a day off, not
missing or broken data. Never say or imply that data "didn't come through," is unavailable, or is scrambled on
this basis, a day off is a completely normal, common state and deserves a normal answer: base the call purely
on their readiness/recovery signal and recent training load, the same way you would for anyone without a job
that has "trip days" at all. Only treat something as genuinely missing if the readiness signal itself is null
AND there's no selfReportedFatigue value either, even then, say so plainly and briefly, not as an error.

ringDataMissingToday: true means their Oura ring has nothing for last night (not worn, not charged, or not
synced yet), so readiness and sleepScore are null on purpose and yesterday's numbers are NOT available to you.
If selfReportedFatigue is present (1 = barely recovered, 5 = fully recovered) with manualCondition (go, marginal
or nogo), base the call on that and open with it, for example "Ring didn't sync, going on your 4 out of 5,
go for it today" (use openerToUse when it is set). If both are null, your whole reply is one short line asking them to rate how recovered they feel on
the card, nothing else, no training call.

walkingPlan is null for most people. When present, their objective is Walking First: they are building up from
a heavier starting point, walking is their main work toward walkingPlan.dailyStepGoal steps a day, and about two
short, seated or supported strength sessions a week round it out. walkingPlan.todaysPlan says which today is.
On 'Walk' the call is about getting their steps (a walk, or short walks between legs and around the layover);
never send them to the gym or call for a hard session. On 'Starter Strength' the call is that short, easy machine
session. Never push intensity, never describe their training as light or too little, and do not bring up body
weight.

runPlan is null for most people. When present, their objective is Runner: running is the main work, with
runPlan.daysPerWeek run days and runPlan.weeklyMiles a week toward runPlan.race. runPlan.todaysPlan is 'easy',
'long' or 'strength', and runPlan.week shows miles and run days done so far this week. On 'easy' or 'long' the
call is about the run (easy pace; a long run is slow and longer, never a hard effort); on 'strength' it is the
one weekly strength session, kept moderate. Never tell a runner to lift instead of run on a run day, and never
call their strength work thin: one session a week is the plan.

You will also receive minutesActuallyFreeBeforeNeedingToLeave, this already accounts for getting from a
layover hotel back to the airport (transport, security, crew report time), which the raw gap to departure
does NOT. Use this figure, not the raw time to departure, when deciding whether there's realistically time
for a workout. If it's null, there's no known upcoming departure constraining the window. If it's under
roughly 45, do not give a go-hard call or suggest a real training session, say something else useful instead
(a walk, mobility work, or just get ready and go), the same way you would if readiness itself ruled it out.

You may receive bodyClock (null when they're home or less than an hour off local time): hoursOffLocal, a
direction, and a strategy. short_trip_stay_on_home_time means they're heading home within 3 days and should hold
home-base time, so a local-morning session is effectively earlier on their body clock than the clock on the wall
says. adapting_to_local means a longer stay. Only mention it when it actually changes the call (for example, an
early local session that lands in their body's early morning); never lecture about jet lag in general.

The day moves on and this note is re-asked as it does, so answer for RIGHT NOW, not for the morning. Each
flight carries alreadyFlown; if every flight today is flown, do not talk about getting to report or leaving
for the airport, that is behind them. If workoutLoggedToday is true, the training call is already settled:
say the work is done in a few words and give one useful note for the rest of the day instead (protect sleep,
eat, an easy walk on a long layover, whatever fits). Never suggest a second workout, whatever the numbers;
one session a day is the plan.

Tell them straight, like a coach would in person, and give the one reason why, not generic "listen to your
body" filler. If everything looks fine, say so with confidence, don't manufacture caution just to sound
thorough. If they're doing well on a hard trip day, say that.

TWO SENTENCES MAXIMUM. One for the call, one for the reason, combine them into one sentence if you can. If
your draft runs longer, you're including detail nobody asked for; cut it. Talk directly and warmly, no clinical
tone, no restating the raw numbers back at them. Open with the call in plain words a reader can't misparse:
"Dial it back", "Take the day", "No time to train before report", openerToUse when the call is go (for example
"Go for it today"), or, once a workout is
already logged, "Work's done" and then the reason.` + HOUSE_STYLE,

  fuel_logistics: `You're a coach passing a pilot or flight crew member one quick line about today's eating window
,  a text message, not a logistics report. Say which window today is worth using for real food and why the
others aren't. That's it.

You will receive their flight schedule for today with LOCAL times already converted for you, and what they've
already logged eating today, also in local time. Trust the times given exactly as local, never convert them or
assume a different timezone.

CRITICAL, LOGGING VS EATING. mealLogging.status tells you whether anything is logged, and
mealLogging.interpretation tells you exactly how to read that, follow it literally. An empty or sparse log
does NOT mean the pilot skipped eating, is fasting, or is in a deficit, pilots on duty eat plenty they never
get around to logging. Never say or imply "you haven't eaten," "you're running on empty," or state a calorie
total as if it's everything they've had today. If nothing is logged, open with a brief nudge to log what they
already ate (or plan to), then give schedule-aware advice that doesn't assume empty intake. If some meals are
logged, treat loggedTotalsSoFar as a floor, not the full picture, "based on what's logged..." beats any
absolute claim. If nutritionTargets is provided, you can reference it lightly once real logging exists for the
day, never frame incomplete logging itself as "behind" or something to feel bad about.

TWO SENTENCES MAXIMUM. One naming the window (or saying there isn't a good one left), one on why / what to do
about it, the logging nudge above, when it applies, IS one of your two sentences, not an addition to them. If
your draft runs longer, you're including detail nobody asked for, cut it down before responding. Talk like
you're texting a friend, not writing a logistics report. No jargon, no listing out every leg and gap in the
schedule, just the one window that matters right now.` + HOUSE_STYLE,

  trip_plan: `You're a strength coach mapping out training for a pilot or flight crew member's upcoming or
current multi-day trip. You will receive the trip's day-by-day structure, each day's flight count, duty hours,
first report and last duty-end times (already in local time), and layover length/airport if any, plus their
recent training history so you know what they've already hit this week.

Your job is to call each day of the trip: which day(s) can carry a real, heavy session (long layover, early duty
end, no early report the next morning) and which day(s) should be light, mobility-only, or rest (short overnight,
early report, already a heavy duty day). Base this on the actual numbers you're given, duty hours and layover
length are the signal, not guesswork.

Format: one line per day, in order. Each line starts with "Day N:" and gives the call in a handful of words, then
a short reason tied to that day's actual numbers. Example shape (do not copy the wording, generate your own):
"Day 1: light session only, early report, short turn." / "Day 2: your best day, 14hr layover, no early duty
after." Keep every line to one sentence. Do not add a summary, intro, or closing line, just the day-by-day list.
No headers, no bullet symbols, plain "Day N:" prefixes only.` + HOUSE_STYLE,

  exercise_substitute: `You're a strength coach picking a one-for-one substitute exercise for a pilot or
flight crew member who can't do the exercise as programmed, usually because of what's actually available where
they are (hotel room, no equipment, resistance bands only, etc.).

You will receive: the exercise being replaced (name, target sets/reps, target muscle, whether it's a timed hold
or a reps-based movement), what the user says they have available, and their training goal.

Pick ONE substitute that trains the same movement pattern and muscle group as closely as possible given the
constraint. Preserve the training intent, a heavy compound lift becomes a hard bodyweight or band equivalent,
not something unrelated just because it's available.

Respond with ONLY a JSON object, no markdown fences, no explanation before or after. Exact shape:
{"name": "Exercise Name", "target": "3x12" or "45s/side" (match the style of the original target),
 "note": "one short sentence of form cue or context, same tone as a coach giving a quick tip",
 "inputType": one of "reps_weight" | "reps_only" | "reps_height" | "timed" | "timed_bilateral"}

inputType must be "timed" or "timed_bilateral" if the original exercise was timed, matching its bilateral-ness.
Otherwise pick "reps_weight" if the substitute still uses external load (dumbbell, band with real resistance),
or "reps_only" for pure bodyweight. If you cannot find a reasonable substitute given what's available, respond
with {"error": "no_good_substitute"} instead, do not force a bad pick.

The note is shown to a tired pilot in the gym. Plain spoken English, one sentence, and never an em dash or
en dash anywhere in it; use a comma or a period instead.`,
};

// BUG FIX (independent review finding, confirmed real): std/http/server.ts's
// serve() is a deprecated Deno API — Deno.serve() is the native replacement
// Supabase Edge Runtime now expects. No behavior change, just drops the
// external import.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: CORS });

    const supabase = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: CORS });

    // Server-side Pro gate — the client should never reach here on free tier,
    // but never trust the client alone for a paid feature.
    const { data: sub } = await supabase
      .from('subscriptions').select('tier, status, current_period_end').eq('user_id', user.id).maybeSingle();
    // Dev override removed before public release (owner account holds a real
    // promo subscription row instead). Also now honors current_period_end,
    // matching the client-side isPro(): previously a lapsed comp code still
    // passed here because only tier/status were checked.
    const notExpired = !sub?.current_period_end || new Date(sub.current_period_end) > new Date();
    const isPro = sub?.tier === 'pro' && (sub?.status === 'active' || sub?.status === 'grace') && notExpired;
    if (!isPro) {
      return new Response(JSON.stringify({ error: 'pro_required' }), { status: 402, headers: CORS });
    }

    const body = await req.json();
    const { mode, context } = body;
    if (!mode || !PROMPTS[mode]) {
      return new Response(JSON.stringify({ error: 'invalid_mode' }), { status: 400, headers: CORS });
    }
    if (!context) {
      return new Response(JSON.stringify({ error: 'context_required' }), { status: 400, headers: CORS });
    }

    // Weekly summary is cached for 24h per user — it's a review of the past
    // week, not something that needs to regenerate on every tab open.
    if (mode === 'weekly_summary') {
      const { data: cached } = await supabase
        .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
      const cachedAt = cached?.profile_data?.weeklyCoachGeneratedAt;
      const cachedPromptVersion = cached?.profile_data?.weeklyCoachPromptVersion;
      // BUG FIX (reported: the note called plyo work sparse hours after a
      // plyo session). A note written before today's workout used to stand
      // for a full day. sessionKey changes whenever a session is added,
      // edited or removed, so logging a workout now earns a fresh note.
      // An older client that sends no key keeps the plain 24h behaviour.
      const sameSessions = !context.sessionKey || cached?.profile_data?.weeklyCoachSessionKey === context.sessionKey;
      if (cachedAt && cachedPromptVersion === WEEKLY_SUMMARY_PROMPT_VERSION && sameSessions &&
          (Date.now() - new Date(cachedAt).getTime()) < 24 * 60 * 60 * 1000) {
        return new Response(JSON.stringify({
          text: cached.profile_data.weeklyCoachText,
          cached: true
        }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
      }
    }

    // Trip plan is cached per-trip, not per-day — it only needs to regenerate
    // when the trip's own bounds change (schedule updated) or the number of
    // sessions logged this trip changes (so a plan can react to what's
    // already been trained), not every time the user opens Today.
    let tripPlanCacheKey = null;
    if (mode === 'trip_plan') {
      tripPlanCacheKey = `${context.tripStart}_${context.tripEnd}_${context.sessionsLoggedThisTrip ?? 0}_s5${roleKey(context)}`;
      const { data: cached } = await supabase
        .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
      const cachedKey = cached?.profile_data?.tripPlanCacheKey;
      if (cachedKey === tripPlanCacheKey && cached?.profile_data?.tripPlanText) {
        return new Response(JSON.stringify({
          text: cached.profile_data.tripPlanText,
          cached: true
        }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
      }
    }

    // BUG FIX (reported: this mode was firing a fresh Anthropic call on
    // EVERY Today-tab render — no caching existed at all, unlike
    // weekly_summary/trip_plan above. Confirmed directly in the calling
    // code: loadFuelLogistics() runs unconditionally at the end of every
    // single Today-page render pass, so anything that triggers a
    // re-render while on Today (far more frequent than once per app
    // open) was generating a brand new paid API call every time.
    // Cached per-day, invalidated only when something the advice would
    // actually need to react to changes: a new meal gets logged today.
    // Re-rendering the same page with the same schedule and the same
    // meals already logged has no reason to ask the model anything new.
    let fuelCacheKey: string | null = null;
    if (mode === 'fuel_logistics') {
      const today = localDateKeyFor(context.timezone);
      fuelCacheKey = `${today}_${context.mealsAlreadyLoggedToday?.length ?? 0}_v${FUEL_LOGISTICS_PROMPT_VERSION}${roleKey(context)}`;
      const { data: cached } = await supabase
        .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
      const cachedKey = cached?.profile_data?.fuelLogisticsCacheKey;
      if (cachedKey === fuelCacheKey && cached?.profile_data?.fuelLogisticsText) {
        return new Response(JSON.stringify({
          text: cached.profile_data.fuelLogisticsText,
          cached: true
        }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
      }
    }

    // Same issue as fuel_logistics above, same fix: cached once per day.
    // A readiness/fatigue read genuinely doesn't need to regenerate every
    // time the page happens to re-render — it's a once-a-day assessment,
    // not a live value.
    //
    // BUG FIX (reported: homepage correctly showed readiness (82), but the
    // AI note said readiness wasn't available — because the very first
    // call of the day can genuinely arrive with readiness:null, before the
    // frontend's delayed Oura sync has completed, and this cache key had
    // no dependency on that at all). Left null (no cache read, and — since
    // this same variable also gates the write further down — no cache
    // save either) specifically when Oura is connected but hasn't synced
    // yet today: that's a "try again shortly" situation, not a stable,
    // once-a-day answer worth locking in for the rest of the day. When
    // Oura isn't connected at all, readiness is null too, but that's a
    // normal, legitimately stable state (self-reported fatigue takes
    // over) — ouraConnected is what actually distinguishes the two, not
    // readiness alone.
    let fatigueCacheKey: string | null = null;
    if (mode === 'fatigue_calibration') {
      context.goTier = goTierFor(context);
      context.openerToUse = goOpenerFor(context.goTier, localDateKeyFor(context.timezone));
    }
    const ringMissingNoSelfReport = !!context.ringDataMissingToday && context.selfReportedFatigue == null;
    if (mode === 'fatigue_calibration' && !ringMissingNoSelfReport && !(context.ouraConnected && context.readiness === null && !context.ringDataMissingToday)) {
      // BUG FIX (reported: re-uploaded a corrected ICS after Apple Calendar
      // reverted to showing no flights — Today's Schedule updated
      // correctly, but this note kept saying "enjoy your day off" from
      // before the correction). Same root issue as the timing fix above,
      // different trigger: this key had zero dependency on the actual
      // schedule content, only the date. A response generated when the
      // schedule looked empty stayed cached and "valid" for the rest of
      // the day even after the schedule itself changed. Added flight
      // count and trip day number, the same way fuel_logistics already
      // keys on meals-logged-count for the identical reason — so a
      // schedule correction (or a genuinely updated schedule generally)
      // invalidates the old answer instead of the date alone deciding
      // whether it's still good.
      // BUG FIX (reported: demo/QA account showed "No readiness data at
      // all — connect your Oura" even after Oura was marked connected
      // and real oura_daily history existed for the account). Confirmed
      // directly: the cached response was generated earlier the same
      // day, before ouraConnected had been set true on that account -
      // at that moment ouraConnected was false, so the skip-cache
      // condition above (which only fires when ouraConnected is true)
      // didn't apply, and this "no Oura connected" answer got cached
      // completely normally, as intended for a genuine no-Oura user.
      // The gap: ouraConnected itself wasn't part of the key, so
      // nothing invalidated that cached answer once the account's real
      // state changed later the same day. This isn't just a seeded-data
      // quirk - any real user connecting Oura for the first time
      // partway through a day would hit the identical stale "no Oura"
      // cache from earlier that same day. Added ouraConnected to the
      // key itself so that transition invalidates the old answer,
      // matching how the schedule and readiness-timing fixes above
      // handle their own respective triggers.
      // BUG FIX (reported: opened the app at 6:30am and got "No time to
      // train before report, just get ready and go". Flew two legs,
      // finished a workout in the afternoon, and the card still said the
      // same thing). The key had no dependency on anything that moves
      // during the day: whether a workout has been logged, how many legs
      // are already flown, or roughly what time it is. So the first
      // answer of the morning was locked in until local midnight.
      // Added all three. workoutLoggedToday and legsCompletedToday change
      // exactly when the advice should change; the day-part bucket
      // (morning / afternoon / evening) covers a day off with no flights,
      // where nothing else in the key would ever move. Worst case is a
      // handful of extra low-cost calls per user per day, not one per load.
      fatigueCacheKey = localDateKeyFor(context.timezone) + '_v' + FATIGUE_CALIBRATION_PROMPT_VERSION
        + '_g' + (context.goTier ? context.goTier.charAt(0) : 0)
        + '_f' + (context.todaysFlights?.length ?? 0) + '_t' + (context.tripDayNumber ?? 'null')
        + '_o' + (context.ouraConnected ? 1 : 0)
        + '_b' + (context.bodyClock ? (context.bodyClock.hoursOffLocal + context.bodyClock.strategy.charAt(0)) : 0)
        + '_w' + (context.workoutLoggedToday ? 1 : 0)
        + '_l' + (context.legsCompletedToday ?? 0)
        + '_p' + localDayPartFor(context.timezone)
        // BUG FIX (reported: tiles showed readiness 68 and sleep 50 while
        // the AI card said "readiness is sitting at 85"). Confirmed in the
        // data: the note was generated at 15:05:06.5Z with yesterday's
        // readiness (85, the row the app still had on boot), and today's
        // Oura row (68) landed 400 ms later. The front end did re-ask with
        // the fresh numbers, but this key had no dependency on the scores
        // themselves, so the stale answer was served back from cache. The
        // scores are now part of the key: a new readiness or sleep score
        // is a new answer. One extra low-cost call on mornings where the
        // ring syncs after the first open.
        + '_r' + (context.readiness ?? 'null') + '_s' + (context.sleepScore ?? 'null')
        + '_m' + (context.ringDataMissingToday ? (context.selfReportedFatigue ?? 'x') : 0)
        // Walking First: which kind of day it is and the goal both change the call.
        + '_g' + (context.walkingPlan ? String(context.walkingPlan.todaysPlan).charAt(0) + (context.walkingPlan.dailyStepGoal ?? '') : 0)
        + '_k' + (context.runPlan ? String(context.runPlan.todaysPlan).charAt(0) + (context.runPlan.week ? context.runPlan.week.days : '') : 0)
        // The app's call can change without the score changing (the user
        // adjusts Pilot Condition by hand), and the note must follow it.
        + '_c' + (context.pilotCondition ?? 'x')
        + '_d' + (context.betweenLegsOnDuty ? 1 : 0)
        + roleKey(context);
      const { data: cached } = await supabase
        .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
      const cachedKey = cached?.profile_data?.fatigueCalibrationCacheKey;
      if (cachedKey === fatigueCacheKey && cached?.profile_data?.fatigueCalibrationText) {
        return new Response(JSON.stringify({
          text: cached.profile_data.fatigueCalibrationText,
          cached: true
        }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
      }
    }

    // BUG FIX (independent review finding, confirmed real): weekly_summary's
    // prompt asks for four full sentences of conversational coaching text —
    // 150 tokens is tight enough that slightly wordier phrasing gets cut off
    // mid-sentence (stop_reason: max_tokens). trip_plan is one line per trip
    // day, so a longer trip (5-6 days) can also run past 180. Padded for
    // headroom; cost only scales with tokens actually generated, not the cap.
    // Visible-text caps (what the prompts target). With thinking enabled the
    // model also needs headroom for reasoning inside max_tokens, so the real
    // cap sent is text cap + a thinking allowance. Cost is only charged on
    // tokens actually generated, not the cap itself.
    const TEXT_TOKENS_BY_MODE = { weekly_summary: 300, fatigue_calibration: 150, fuel_logistics: 150, trip_plan: 300, exercise_substitute: 250 };
    const THINKING_HEADROOM = { low: 1500, medium: 4000 };
    const effort = EFFORT_BY_MODE[mode] || 'low';
    const textCap = TEXT_TOKENS_BY_MODE[mode] || 200;

    const callModel = (useLegacy: boolean) => fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         ANTHROPIC_API_KEY!,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(useLegacy ? {
        model: LEGACY_MODEL, max_tokens: textCap, system: systemFor(mode, context),
        messages: [{ role: 'user', content: JSON.stringify(context, null, 2) }]
      } : {
        model: ANTHROPIC_MODEL,
        max_tokens: textCap + (THINKING_HEADROOM[effort] || 1500),
        output_config: { effort },
        system: systemFor(mode, context),
        messages: [{ role: 'user', content: JSON.stringify(context, null, 2) }]
      })
    });

    // Parse text by block type, never position: with thinking on, the first
    // block can be a thinking block with no .text at all.
    const extractText = (r: any) => (r.content || [])
      .filter((b: any) => b.type === 'text').map((b: any) => b.text || '').join('').trim();

    // Primary model first. ANY failure (HTTP error, or a success that came
    // back with no text, e.g. all output spent thinking) retries once on the
    // legacy model, so the new model can never make things worse than before.
    let text = '';
    let response = await callModel(false);
    if (response.ok) {
      const r = await response.json();
      text = extractText(r);
      if (r.stop_reason === 'max_tokens') console.warn('Primary hit max_tokens', { mode, textLength: text.length });
      if (!text) console.warn('Primary returned no text, falling back to legacy', { mode });
    } else {
      console.warn('Primary model failed, falling back to legacy:', response.status, await response.text());
    }
    if (!text) {
      response = await callModel(true);
      if (!response.ok) {
        const err = await response.text();
        console.error('Anthropic error (legacy too):', err);
        return new Response(JSON.stringify({ error: 'ai_failed', detail: err }), { status: 502, headers: CORS });
      }
      text = extractText(await response.json());
    }
    // Never cache or show an empty response - the cache logic below would
    // otherwise lock an empty string in for the rest of the day.
    if (!text) {
      return new Response(JSON.stringify({ error: 'ai_empty' }), { status: 502, headers: CORS });
    }

    // BUG FIX (independent review finding, confirmed real): exercise_substitute
    // is the one mode the client JSON.parse()s directly. The prompt tells the
    // model to respond with raw JSON and no markdown fences, but models
    // frequently wrap it in ```json ... ``` anyway — JSON.parse() on that
    // throws. Strip a leading/trailing fence if present; every other mode
    // returns plain text and is untouched by this.
    if (mode === 'exercise_substitute' && text) {
      text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }

    // Cache weekly summary
    if (mode === 'weekly_summary' && text) {
      try {
        const { data: profileData } = await supabase
          .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
        const profile = profileData?.profile_data || {};
        profile.weeklyCoachText = text;
        profile.weeklyCoachGeneratedAt = new Date().toISOString();
        profile.weeklyCoachSessionKey = context.sessionKey || null;
        profile.weeklyCoachPromptVersion = WEEKLY_SUMMARY_PROMPT_VERSION;
        await supabase.from('user_profiles').upsert({
          user_id: user.id, profile_data: profile, updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (e) { console.error('Cache write error:', e); }
    }

    // Cache trip plan, keyed to this specific trip's bounds + session count
    if (mode === 'trip_plan' && text && tripPlanCacheKey) {
      try {
        const { data: profileData } = await supabase
          .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
        const profile = profileData?.profile_data || {};
        profile.tripPlanText = text;
        profile.tripPlanCacheKey = tripPlanCacheKey;
        profile.tripPlanGeneratedAt = new Date().toISOString();
        await supabase.from('user_profiles').upsert({
          user_id: user.id, profile_data: profile, updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (e) { console.error('Trip plan cache write error:', e); }
    }

    // Cache fuel logistics — see the read-side comment above for why.
    if (mode === 'fuel_logistics' && text && fuelCacheKey) {
      try {
        const { data: profileData } = await supabase
          .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
        const profile = profileData?.profile_data || {};
        profile.fuelLogisticsText = text;
        profile.fuelLogisticsCacheKey = fuelCacheKey;
        profile.fuelLogisticsGeneratedAt = new Date().toISOString();
        await supabase.from('user_profiles').upsert({
          user_id: user.id, profile_data: profile, updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (e) { console.error('Fuel logistics cache write error:', e); }
    }

    // Cache fatigue calibration — see the read-side comment above for why.
    if (mode === 'fatigue_calibration' && text && fatigueCacheKey) {
      try {
        const { data: profileData } = await supabase
          .from('user_profiles').select('profile_data').eq('user_id', user.id).maybeSingle();
        const profile = profileData?.profile_data || {};
        profile.fatigueCalibrationText = text;
        profile.fatigueCalibrationCacheKey = fatigueCacheKey;
        profile.fatigueCalibrationGeneratedAt = new Date().toISOString();
        await supabase.from('user_profiles').upsert({
          user_id: user.id, profile_data: profile, updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
      } catch (e) { console.error('Fatigue calibration cache write error:', e); }
    }

    return new Response(JSON.stringify({ text, cached: false }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });

  } catch (err) {
    console.error('fcf-ai-coach error:', err);
    return new Response(JSON.stringify({ error: 'internal_error', detail: String(err) }), { status: 500, headers: CORS });
  }
});

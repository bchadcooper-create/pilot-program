// Supabase Edge Function: fcf-meal-plan
//
// Nutrition planner (Pro, opened to every Pro member Nov 30 2026).
//
// The app does the schedule work: it turns the member's week (flights,
// layovers, trip blocks, duty-free days) into dated days with meal SLOTS,
// each slot carrying a time, where the member will be (home, hotel,
// terminal, aircraft), a calorie and protein target, and which sources are
// allowed there (prepped cooler food, shelf-stable prepped food, hotel
// breakfast, terminal, restaurant, home kitchen). That logic is
// deterministic and unit-tested in app.js (plannerBuildWeek).
//
// This function fills the slots. It gives Claude the slots, the member's
// intake answers, their targets and the recipe library (library.ts), and
// asks for one meal per slot plus a prep sheet. It then does the arithmetic
// itself: library meals get their macros from the library (scaled by
// servings), the shopping list is summed from library ingredients, day
// totals are computed, and anything far from target is flagged rather than
// trusted. The finished plan is stored in meal_plans for the member.
//
// Modes:
//   generate  { weekStart, tz, targets, prefs, days[] }  -> 202 { status: 'building' }
//             then builds in the background (one call per day, in parallel,
//             plus one for the prep sheet) and writes the meal_plans row:
//             status building (plan.progress) -> ready (plan) or failed.
//   swap      { slot, day, prefs, targets, exclude[] }    -> { alternates[] }
//
// Reuses the Anthropic secret set for fcf-food-recognition.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LIBRARY, byId, libraryForPrompt, hotelBarForPrompt, type Recipe } from "./library.ts";

const ANTHROPIC_API_KEY = Deno.env.get('fcf-food-recognition');
const ANTHROPIC_MODEL   = 'claude-sonnet-5';
const LEGACY_MODEL      = 'claude-sonnet-4-6';
const SUPABASE_URL      = Deno.env.get('SUPABASE_URL');
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
const PLAN_VERSION      = 1;

// Open to every Pro member (Chad, Nov 30 2026). Daily caps keep one account
// from running up the AI bill: a week plan is about 8 model calls.
export const DAILY_CAPS: Record<string, number> = { generate: 4, swap: 40 };

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// ── The rules the plan is built on (sources in claude/nutrition-planner-spec.md) ──
const RULES = `
HOUSE RULES FOR EVERY MEAL YOU PLACE
1. Protein first. Each main meal carries about 0.4 g protein per kg of body weight (Schoenfeld and Aragon 2018, JISSN), the slot's proteinTarget tells you the number. Snacks carry 10 to 25 g. Never leave a main meal under 20 g.
2. Build each plate as lean protein + vegetables or fruit + a slow carbohydrate (whole grain, potato, beans, fruit) + a little fat. That pattern holds the member's blood sugar steady through a long duty day and is what dietitians recommend for airports and hotels.
3. Sodium: aim under 2,300 mg for the day (Dietary Guidelines for Americans 2020 to 2025). Pilots keep an FAA blood pressure limit, so do not stack two high-sodium picks (jerky, deli meat, canned soup, fast-food sandwiches) in one day.
4. Added sugar low: under 10% of calories. Skip pastries, sweetened yogurt, juice and sugary bars.
5. Night eating: nothing heavy within 2 to 3 hours of planned sleep (FAA fatigue guidance). Between midnight and 05:30 body-clock time, only a small protein snack if the member is on duty, otherwise nothing (NIOSH shift-work guidance).
6. Before report: eat something. Skipping breakfast before a flight sets up a mid-morning low (FAA, AOPA). If report is before 05:30 make it light (300 to 400 kcal) and put a fuller meal in the first long gap.
7. Food safety is non-negotiable. Cooler food is for trip day 1, and day 2 only when the slot says a hotel fridge is available. Day 3 and later: shelf-stable prepped food, hotel food, or bought food. Nothing perishable sits out more than 2 hours. Say so in the note when a meal depends on a fridge or microwave.
8. Screening. If prefs.screening is "crew": the member clears in uniform through the crew portal (KCM, now CMAP) where the 3.4 oz liquids rule does not apply, so yogurt, hummus, soup and chili can travel; still add one short caution on those items that a random pull to the standard lane means passenger rules. If prefs.screening is "standard": solids fly, but yogurt, hummus, nut butter, soups and chili over 3.4 oz do not clear a checkpoint in a carry-on; use single-serve cups, dry mixes, pouches, or buy those after security or near the hotel.
9. Bought food: prefer grilled over fried, bowls and salads over sandwiches when protein is short, water or unsweetened drinks. Name the kind of place (hotel breakfast bar, terminal grab-and-go, sit-down near the hotel, grocery store) and give one concrete example order with a realistic macro estimate. Mark every bought meal estimate:true.
10. Variety within reason: a member who batch-cooks wants 2 to 3 recipes repeated across the week, not 14 different ones. Reuse recipes across days; vary the bought meals.
11. Respect the member's diet, prefs.restrictions (halal, kosher, gluten-free, dairy-free, nut-free, low-sodium, low-carb), allergies and dislikes exactly, down to sides, snacks and sauces. Never place a disliked or restricted food. For halal or kosher, bought meals name a safe order (fish, vegetarian, or a certified place) rather than assuming.
12. Keep every day within about 10% of its calorie target and at or above its protein target. Hit the day, not each slot. targets.mode tells you the goal (fatloss, maintain, muscle): on a cut keep volume high (vegetables, fruit, broth-based, lean protein) so the member is not hungry on duty; on a gain add calorie-dense carry food (nut butter packets, trail mix, bigger servings).
13. Company food. prefs.companyFood is one of none, one (one crew meal per duty day), each_leg (a crew meal on most legs), card (company card or per diem that pays for food), perdiem. When a slot's allow list contains "crew", a company meal is available there: use source "crew" for it when it is the sensible choice, name what to eat from a typical crew meal and what to leave (the dessert, the roll, the chips), give an estimate, and still offer a packed fallback in the note for the legs with no meal. With card or perdiem, bought meals cost the member nothing, so lean on bought food where the slot allows it and keep prepped food for early reports, late arrivals and places where nothing is open. Use prefs.companyFoodNote.
14. Protein powder. If prefs.proteinPowder is true the member carries powder: a shake (about 120 kcal, 24 g protein per scoop in water) is the fallback for any slot where food is hard to get, and it can top up a low-protein bought meal; say so in the note. If false, never plan a shake.
15. Budget. prefs.budget is tight, normal or flexible, and prefs.weeklyBudget, when set, is the approximate grocery dollars for the week. On tight or a low dollar figure, build around eggs, canned fish, chicken thighs or rotisserie chicken, beans and lentils, oats, rice, frozen vegetables, bananas and apples, repeat two recipes, and put a one-line cost note in prep.tips saying what the shopping list roughly costs and the biggest line item. prefs.prepHours (1, 2, 3) is the cooking time available for the week: match the number and size of batches to it (1 hour means no-cook assembly or one sheet pan).
16. Containers. Everything packed goes in plastic: leak-proof plastic food containers, zip bags, small plastic dressing cups, an insulated stainless food container for hot food. Never glass jars or glass containers; they break in a crew bag and add weight.
17. Hotel breakfast. When prefs.hotelBreakfast is true and a hotel slot is breakfast, build the plate from hotelBreakfastBar (the context lists what a typical US hotel bar serves with per-portion macros): name the exact items and portions in items[], sum them into macros, estimate:true, and keep it to the pattern eggs or Greek yogurt for protein, fruit, one slow carb, two slices of bacon at most. Say what to take for the bag (hard-boiled eggs, a banana, a yogurt cup). Waffles, pastries, biscuits and gravy and juice are named as what to skip on a duty day, not placed. If the bar is unlikely to have enough protein (vegan, or dairy-free and egg-free), fall back to the member's own carry food and say so.
`;

const GENERATE_SYSTEM = (ctx: any) => `You are the nutrition planner inside Flight Crew Fitness, an app for airline pilots and flight attendants. You write a week of meals that fits a crew schedule exactly as given. You are not a doctor; the app shows its own disclaimer.
${RULES}
HOW TO ANSWER
Return ONLY JSON, no markdown, with this shape:
{"days":[{"date":"YYYY-MM-DD","slots":[{"id":"<slot id>","source":"prepped|shelf|hotel|terminal|restaurant|home|crew|skip","recipeId":"<library id or null>","servings":1,"name":"<short name>","items":["<component>", "..."],"macros":{"kcal":0,"protein":0,"carbs":0,"fat":0},"estimate":true,"note":"<one practical line: where to get it, how to store or heat it, what to order>"}]}],
 "prep":{"batches":[{"recipeId":"<id>","servings":0,"note":"<when to cook, how to pack>"}],
         "extraShopping":[{"name":"","qty":"","section":"Produce|Dairy and eggs|Meat|Deli|Pantry|Frozen|Supplies"}],
         "packing":["<what goes in the cooler bag, what goes in the suitcase, ice pack plan>"],
         "tips":["<3 to 5 short tips specific to this week's trips>"]},
 "summary":"<two sentences the member reads first: what this week looks like and the one thing to do before the trip>"}
Rules for the JSON: one entry per slot id, in order. For source prepped or shelf, recipeId MUST be a library id and macros can be left as zeros (the server computes them from the library and servings). For hotel, terminal, restaurant and home, give realistic macros and estimate:true. servings may be 0.5, 1, 1.5 or 2 to meet the slot's calorie target. Use "skip" only for a slot the member should not eat (for example the middle of a red-eye), with the reason in note. Library recipes carry their own storage limits: never place a keepCold recipe where the slot's allow list lacks "prepped".
Member context follows as JSON. The library lists what can be cooked ahead; every library entry is already filtered to the member's diet.`;

const SWAP_SYSTEM = (ctx: any) => `You are the nutrition planner inside Flight Crew Fitness. The member tapped Swap on one meal. Offer three different replacements that fit the same slot: same time, same place, same allowed sources, same calorie and protein target, same storage and TSA limits, and nothing on the exclude list.
${RULES}
Return ONLY JSON: {"alternates":[{"source":"prepped|shelf|hotel|terminal|restaurant|home|crew","recipeId":"<library id or null>","servings":1,"name":"","items":[""],"macros":{"kcal":0,"protein":0,"carbs":0,"fat":0},"estimate":true,"note":""}]}
Make them genuinely different from each other (one from the library if the slot allows prepped or shelf food, one bought or the crew meal if the slot allows it, one quick). For library picks leave macros as zeros; the server fills them.`;

// The week is built one day per call, all days in parallel, plus one call
// for the summary and packing list. A single call for the whole week took
// longer than the 150 s edge-function limit (Nov 30 2026, first live run:
// 504 at 150,459 ms). Parallel days finish in well under a minute.
const DAY_SYSTEM = (_ctx: any) => `You are the nutrition planner inside Flight Crew Fitness, an app for airline pilots and flight attendants. You plan ONE day of a crew member's week; other days are planned in parallel. The batch-cooked meals have already been handed out across the week: a slot with assignedRecipe gets exactly that library recipe (source prepped, servings 1, or 1.5 if needed for the calorie target). A slot without assignedRecipe must NOT use any of the weekBatchRecipes; fill it with a non-batch library item (shelf staples and snacks), hotel, terminal, restaurant, home or crew food, so the member does not eat the same cooked meal more than a few times a week.
${RULES}
Return ONLY JSON, no markdown: {"slots":[{"id":"<slot id>","source":"prepped|shelf|hotel|terminal|restaurant|home|crew|skip","recipeId":"<library id or null>","servings":1,"name":"<short name>","items":["<component>"],"macros":{"kcal":0,"protein":0,"carbs":0,"fat":0},"estimate":true,"note":"<one practical line>"}]}
One entry per slot id, in order. For prepped or shelf, recipeId MUST be a library id; leave macros as zeros (the server computes them). For hotel, terminal, restaurant, home and crew give realistic macros and estimate:true. servings may be 0.5, 1, 1.5 or 2. Never place a keepCold recipe where the slot's allow list lacks "prepped".`;

const PREP_SYSTEM = (_ctx: any) => `You are the nutrition planner inside Flight Crew Fitness. The member's week is being planned day by day elsewhere. From the week overview (day kinds, trips, layover cities, which days allow cooler food), the batch recipes chosen for the week and the member's answers, write the parts that cover the whole week.
${RULES}
Return ONLY JSON: {"summary":"<two sentences the member reads first: what this week looks like and the one thing to do before the trip>","extraShopping":[{"name":"","qty":"","section":"Produce|Dairy and eggs|Meat|Deli|Pantry|Frozen|Supplies"}],"packing":["<what goes in the cooler bag, the suitcase, the ice pack plan>"],"tips":["<3 to 5 short tips specific to this week's trips>"],"batchNotes":[{"recipeId":"<id>","note":"<when to cook it, how to pack it>"}]}`;

// Deterministic pick of the week's batch recipes so parallel day calls agree:
// mains the member can cook ahead, scored by their likes, sized to the prep
// time they gave (1 hour: one recipe, 2 hours: two, 3+: three).
export function pickWeekBatch(lib: any[], prefs: any): string[] {
  const likes = String(prefs?.likes || '').toLowerCase().split(/[^a-z]+/).filter((w: string) => w.length > 3);
  const avoid = String(prefs?.avoid || '').toLowerCase().split(/[^a-z]+/).filter((w: string) => w.length > 3);
  const n = prefs?.prepStyle === 'buy' ? 1 : Math.min(3, Math.max(1, Number(prefs?.prepHours) || 2));
  const mains = lib.filter((r: any) => (r.meal.includes('lunch') || r.meal.includes('dinner')) && r.keepCold)
    .filter((r: any) => !avoid.some((w: string) => r.name.toLowerCase().includes(w)))
    .map((r: any) => ({ id: r.id, score: likes.filter((w: string) => r.name.toLowerCase().includes(w)).length * 10 + r.protein / 10 - (prefs?.prepStyle === 'assemble' && !r.tags.includes('nocook') ? 5 : 0) }))
    .sort((a: any, b: any) => b.score - a.score || a.id.localeCompare(b.id));
  const breakfast = lib.find((r: any) => r.meal.includes('breakfast') && r.keepCold && !avoid.some((w: string) => r.name.toLowerCase().includes(w)));
  return mains.slice(0, n).map((m: any) => m.id).concat(breakfast ? [breakfast.id] : []);
}

// Hand out the batch-cooked meals before the days are planned (Chad, Nov 30:
// "I don't think I'd eat 10 servings of chicken salad in one week"). Days
// are planned in parallel, so without this every day reached for the same
// recipes. Each recipe is used at most prefs.maxRepeat times (default 3),
// never twice in one day, trip days first (that is where prepped food earns
// its place), then home days. Slots left over get no batch recipe.
export function assignBatchMeals(days: any[], weekBatch: string[], prefs: any) {
  const cap = Math.min(5, Math.max(2, Number(prefs?.maxRepeat) || 3));
  const breakfastIds = weekBatch.filter(id => { const r = byId(id); return r && r.meal.includes('breakfast') && !r.meal.includes('lunch'); });
  const mainIds = weekBatch.filter(id => !breakfastIds.includes(id));
  const used = new Map<string, number>();
  const order = days.map((d: any, i: number) => ({ d, i, away: !['home', 'dutyfree'].includes(d.kind) }))
    .sort((a: any, b: any) => (a.away === b.away ? a.i - b.i : a.away ? -1 : 1));
  for (const { d } of order) {
    const today = new Set<string>();
    for (const s of d.slots || []) {
      if (!(s.allow || []).includes('prepped') || /snack/i.test(s.label || '')) continue;
      const pool = /breakfast/i.test(s.label || '') ? breakfastIds : mainIds;
      const pick = pool.filter(id => (used.get(id) || 0) < cap && !today.has(id)).sort((a, b) => (used.get(a) || 0) - (used.get(b) || 0))[0];
      if (!pick) continue;
      s.assignedRecipe = pick; used.set(pick, (used.get(pick) || 0) + 1); today.add(pick);
    }
  }
  return { cap, used: Object.fromEntries(used) };
}

function parseJson(raw: string): any {
  const clean = String(raw || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(clean); } catch (_e) { /* salvage below */ }
  const a = clean.indexOf('{'), b = clean.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(clean.slice(a, b + 1)); } catch (_e) { /* give up */ } }
  return null;
}

async function askClaude(system: string, user: unknown, maxText: number, effort: 'low' | 'medium', signal?: AbortSignal): Promise<any> {
  const call = (legacy: boolean) => fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(legacy ? {
      model: LEGACY_MODEL, max_tokens: maxText, system,
      messages: [{ role: 'user', content: JSON.stringify(user) }],
    } : {
      model: ANTHROPIC_MODEL, max_tokens: maxText + (effort === 'medium' ? 6000 : 2500),
      output_config: { effort }, system,
      messages: [{ role: 'user', content: JSON.stringify(user) }],
    }),
  });
  const text = (r: any) => (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text || '').join('').trim();
  let out: any = null;
  let res = await call(false);
  if (res.ok) {
    const r = await res.json();
    if (r.stop_reason === 'max_tokens') console.warn('meal-plan primary hit max_tokens');
    out = parseJson(text(r));
  } else console.warn('meal-plan primary failed', res.status, await res.text());
  if (!out) {
    if (signal?.aborted) throw new Error('ai_timeout');
    res = await call(true);
    if (!res.ok) throw new Error('ai_failed: ' + (await res.text()).slice(0, 300));
    out = parseJson(text(await res.json()));
  }
  if (!out) throw new Error('ai_unparseable');
  return out;
}

// ── Post-processing: the arithmetic the model is not trusted with ───────────
const round = (n: number, d = 0) => { const p = Math.pow(10, d); return Math.round((Number(n) || 0) * p) / p; };

export function applyLibrary(slot: any, allowCold: boolean) {
  const r: Recipe | null = slot.recipeId ? byId(slot.recipeId) : null;
  const servings = [0.5, 1, 1.5, 2].includes(Number(slot.servings)) ? Number(slot.servings) : 1;
  if (r) {
    slot.recipeId = r.id;
    slot.servings = servings;
    slot.name = slot.name || r.name;
    slot.macros = { kcal: round(r.kcal * servings), protein: round(r.protein * servings), carbs: round(r.carbs * servings), fat: round(r.fat * servings) };
    slot.fiber = r.fiber != null ? round(r.fiber * servings) : undefined;
    slot.sodiumMg = r.sodiumMg != null ? round(r.sodiumMg * servings) : undefined;
    slot.estimate = false;
    slot.storage = r.storage;
    slot.hotelNeeds = r.hotelNeeds || [];
    if (r.storage.keepCold && !allowCold) slot.flags = (slot.flags || []).concat(['needs_cooler_not_available']);
    if (!['prepped', 'shelf'].includes(slot.source)) slot.source = r.storage.keepCold ? 'prepped' : 'shelf';
  } else {
    slot.recipeId = null;
    slot.servings = 1;
    const m = slot.macros || {};
    slot.macros = { kcal: round(m.kcal), protein: round(m.protein), carbs: round(m.carbs), fat: round(m.fat) };
    slot.estimate = true;
    if (['prepped', 'shelf'].includes(slot.source)) slot.source = 'home';
  }
  return slot;
}

export function flagSlot(slot: any, target: any) {
  const flags: string[] = slot.flags || [];
  if (slot.source !== 'skip') {
    if (target.kcalTarget && Math.abs(slot.macros.kcal - target.kcalTarget) > Math.max(150, target.kcalTarget * 0.4)) flags.push('kcal_far_from_target');
    if (target.proteinTarget && slot.macros.protein < target.proteinTarget * 0.6) flags.push('protein_low');
    if (target.allow && !target.allow.includes(slot.source)) flags.push('source_not_allowed_here');
  }
  if (flags.length) slot.flags = flags; else delete slot.flags;
  return slot;
}

function buildShopping(batches: any[], extra: any[]) {
  const bySection: Record<string, { name: string; qty: string; store?: string; forRecipes: string[] }[]> = {};
  const add = (section: string, name: string, qty: string, store: string | undefined, recipe: string) => {
    const list = bySection[section] = bySection[section] || [];
    const hit = list.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (hit) { if (!hit.forRecipes.includes(recipe)) hit.forRecipes.push(recipe); if (qty && !hit.qty.includes(qty)) hit.qty += ' + ' + qty; }
    else list.push({ name, qty, store, forRecipes: recipe ? [recipe] : [] });
  };
  for (const b of batches) {
    const r = byId(b.recipeId); if (!r) continue;
    const mult = Math.max(1, Math.ceil((Number(b.servings) || r.yieldServings) / r.yieldServings));
    for (const ing of r.ingredients) add(ing.section, ing.item, mult > 1 ? `${ing.qty} (x${mult})` : ing.qty, ing.store, r.name);
  }
  for (const e of extra || []) if (e && e.name) add(e.section || 'Pantry', e.name, e.qty || '', undefined, '');
  const order = ['Produce', 'Meat', 'Deli', 'Dairy and eggs', 'Frozen', 'Pantry', 'Supplies'];
  return Object.keys(bySection).sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99)
    .map(section => ({ section, items: bySection[section] }));
}

export function finishPlan(req: any, ai: any) {
  const days = (req.days || []).map((d: any) => {
    const aiDay = (ai.days || []).find((x: any) => x.date === d.date) || { slots: [] };
    const slots = (d.slots || []).map((s: any) => {
      const got = (aiDay.slots || []).find((x: any) => x.id === s.id) || { source: 'skip', name: 'No meal planned', note: 'The planner did not return a meal for this slot. Tap Swap to get options.', macros: {} };
      const allowCold = (s.allow || []).includes('prepped');
      const meal = flagSlot(applyLibrary({ ...got }, allowCold), s);
      return { ...s, meal };
    });
    const eaten = slots.map((s: any) => s.meal).filter((m: any) => m.source !== 'skip');
    const totals = eaten.reduce((a: any, m: any) => ({ kcal: a.kcal + m.macros.kcal, protein: a.protein + m.macros.protein, carbs: a.carbs + m.macros.carbs, fat: a.fat + m.macros.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
    const sodium = eaten.reduce((a: number, m: any) => a + (m.sodiumMg || 0), 0);
    return { ...d, slots, totals, sodiumKnownMg: sodium, estimateShare: eaten.length ? round(eaten.filter((m: any) => m.estimate).length / eaten.length, 2) : 0 };
  });
  const notes = new Map<string, string>((ai.prep?.batchNotes || []).map((n: any) => [String(n.recipeId), String(n.note || '')]));
  const batches = (ai.prep?.batches || []).filter((b: any) => byId(b.recipeId)).map((b: any) => {
    const r = byId(b.recipeId)!;
    return { recipeId: r.id, name: r.name, servings: Number(b.servings) || r.yieldServings, yieldServings: r.yieldServings, prepMinutes: r.prepMinutes, steps: r.steps, storage: r.storage, note: b.note || '' };
  });
  // Any library recipe used in the week but missing from batches gets one.
  const used = new Map<string, number>();
  for (const d of days) for (const s of d.slots) if (s.meal.recipeId) used.set(s.meal.recipeId, (used.get(s.meal.recipeId) || 0) + (s.meal.servings || 1));
  for (const [id, n] of used) if (!batches.find((b: any) => b.recipeId === id)) {
    const r = byId(id)!; batches.push({ recipeId: id, name: r.name, servings: n, yieldServings: r.yieldServings, prepMinutes: r.prepMinutes, steps: r.steps, storage: r.storage, note: notes.get(id) || '' });
  }
  for (const b of batches) b.servings = Math.max(b.servings, used.get(b.recipeId) || 0);
  return {
    version: PLAN_VERSION, generatedAt: new Date().toISOString(), weekStart: req.weekStart, tz: req.tz,
    targets: req.targets, summary: String(ai.summary || '').slice(0, 600),
    days,
    prep: { batches, shopping: buildShopping(batches, ai.prep?.extraShopping || []), packing: (ai.prep?.packing || []).slice(0, 8), tips: (ai.prep?.tips || []).slice(0, 6) },
  };
}

export async function buildWeek(o: any) {
  const { supabase, userId, weekStart, tz, targets, prefs, days, lib, bar, startedAt, total } = o;
  const t0 = Date.now();
  // Stop waiting on the model at 115 s so there is time to save the result
  // (or the failure) before the platform's 150 s limit ends the worker.
  const deadline = AbortSignal.timeout(115000);
  let done = 0;
  const save = (status: string, plan: any) => supabase.from('meal_plans').update({ status, plan, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('week_start', weekStart);
  const progress = (stage: string) => save('building', { building: true, startedAt, progress: { done, total, stage } });
  try {
    const weekBatchRecipes = pickWeekBatch(lib, prefs);
    const assignment = assignBatchMeals(days, weekBatchRecipes, prefs);
    const overview = days.map((d: any) => ({ date: d.date, kind: d.kind, label: d.label, tripDay: d.tripDay, coolerOk: d.coolerOk, report: d.report, release: d.release, slots: d.slots.map((s: any) => s.label + ' ' + s.time + ' ' + s.where) }));
    console.log('meal-plan build start', weekStart, days.length, 'days, batch', weekBatchRecipes.join(','), 'uses', JSON.stringify(assignment.used));
    const dayJob = async (d: any, i: number) => {
      const ctx = { day: d, yesterday: days[i - 1] ? { kind: days[i - 1].kind, label: days[i - 1].label } : null, tomorrow: days[i + 1] ? { kind: days[i + 1].kind, label: days[i + 1].label, report: days[i + 1].report } : null, targets, prefs, weekBatchRecipes, library: lib, hotelBreakfastBar: d.slots.some((s: any) => s.where === 'hotel' && /breakfast/i.test(s.label)) ? bar : [] };
      let out: any = null;
      for (let attempt = 0; attempt < 2 && !out; attempt++) {
        try { out = await askClaude(DAY_SYSTEM(ctx), ctx, 2500, 'low', deadline); }
        catch (e) { console.warn('meal-plan day failed', d.date, attempt, String(e).slice(0, 200)); if (deadline.aborted || Date.now() - t0 > 80000) break; }
      }
      done++;
      progress('Planned ' + done + ' of ' + total + ' parts').then(() => {}, () => {});
      const slotsOut = (out && Array.isArray(out.slots)) ? out.slots : [];
      for (const s of d.slots) {
        const got = slotsOut.find((x: any) => x.id === s.id);
        if (s.assignedRecipe && got && got.recipeId !== s.assignedRecipe) {
          const r = byId(s.assignedRecipe)!;
          Object.assign(got, { source: 'prepped', recipeId: r.id, servings: 1, name: r.name, items: [], note: got.note || '' });
        }
        if (!s.assignedRecipe && got && weekBatchRecipes.includes(got.recipeId)) {
          // The model reused a batch meal on an unassigned slot: keep the day
          // honest about repeats by turning it into a bought meal estimate.
          Object.assign(got, { source: (s.allow || []).find((a: string) => !['prepped', 'shelf'].includes(a)) || 'home', recipeId: null, name: 'Fresh pick (not a batch meal)', items: [], macros: { kcal: s.kcalTarget, protein: s.proteinTarget, carbs: Math.round(s.kcalTarget * 0.4 / 4), fat: Math.round(s.kcalTarget * 0.3 / 9) }, note: 'Something fresh here instead of another batch meal. Tap Swap for options.' });
        }
      }
      return { date: d.date, slots: slotsOut };
    };
    const prepJob = async () => {
      const ctx = { weekStart, overview, weekBatchRecipes: weekBatchRecipes.map((id: string) => { const r = byId(id); return r ? { id, name: r.name, yieldServings: r.yieldServings } : { id }; }), targets, prefs };
      let out: any = {};
      try { out = await askClaude(PREP_SYSTEM(ctx), ctx, 2000, 'low', deadline) || {}; } catch (e) { console.warn('meal-plan prep failed', String(e).slice(0, 200)); }
      done++;
      progress('Planned ' + done + ' of ' + total + ' parts').then(() => {}, () => {});
      return out;
    };
    const [dayOut, prepOut] = await Promise.all([Promise.all(days.map(dayJob)), prepJob()]);
    const missing = dayOut.filter((d: any) => !d.slots.length).length;
    const ai = { days: dayOut, summary: prepOut.summary || '', prep: { batches: [], extraShopping: prepOut.extraShopping || [], packing: prepOut.packing || [], tips: prepOut.tips || [], batchNotes: prepOut.batchNotes || [] } };
    if (missing === days.length) throw new Error('the planner did not answer for any day');
    const plan = finishPlan({ weekStart, tz, targets, days }, ai);
    (plan as any).buildMs = Date.now() - t0;
    if (missing) (plan as any).missingDays = missing;
    const { error } = await save('ready', plan);
    if (error) console.error('meal_plans save failed', error.message);
    console.log('meal-plan build done', Date.now() - t0, 'ms, missing days', missing);
  } catch (e) {
    console.error('meal-plan build failed', String(e).slice(0, 300));
    await save('failed', { error: String(e).slice(0, 300), startedAt, failedAt: new Date().toISOString() }).then(() => {}, () => {});
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);
    const supabase = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: 'Unauthorized' }, 401);

    const { data: sub } = await supabase.from('subscriptions').select('tier, status, current_period_end').eq('user_id', user.id).maybeSingle();
    const notExpired = !sub?.current_period_end || new Date(sub.current_period_end) > new Date();
    const isPro = sub?.tier === 'pro' && (sub?.status === 'active' || sub?.status === 'grace') && notExpired;
    if (!isPro) return json({ error: 'pro_required' }, 402);

    const body = await req.json();
    const mode = body.mode;
    if (mode === 'generate' || mode === 'swap') {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { count } = await supabase.from('meal_plan_runs').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('mode', mode).gte('created_at', since);
      if ((count || 0) >= DAILY_CAPS[mode]) return json({ error: 'daily_limit', limit: DAILY_CAPS[mode] }, 429);
      if (mode === 'generate') {
        const fresh = new Date(Date.now() - 3 * 60 * 1000).toISOString();
        const { data: running } = await supabase.from('meal_plans').select('week_start').eq('user_id', user.id).eq('status', 'building').gte('updated_at', fresh).limit(1);
        if (running && running.length) return json({ error: 'already_building', weekStart: running[0].week_start }, 409);
      }
      await supabase.from('meal_plan_runs').insert({ user_id: user.id, mode });
    }
    const diet = String(body.prefs?.diet || 'omnivore');
    const lib = libraryForPrompt(diet, Array.isArray(body.prefs?.restrictions) ? body.prefs.restrictions.map(String) : [], body.prefs?.proteinPowder !== false);

    if (mode === 'generate') {
      const { weekStart, tz, targets, prefs, days } = body;
      if (!weekStart || !Array.isArray(days) || !days.length || !targets) return json({ error: 'bad_request' }, 400);
      if (days.length > 8 || days.some((d: any) => (d.slots || []).length > 6)) return json({ error: 'too_big' }, 400);
      const total = days.length + 1;
      const startedAt = new Date().toISOString();
      const { error: startErr } = await supabase.from('meal_plans').upsert({ user_id: user.id, week_start: weekStart, plan: { building: true, startedAt, progress: { done: 0, total, stage: 'Reading your schedule' } }, prefs: prefs || {}, status: 'building', updated_at: startedAt }, { onConflict: 'user_id,week_start' });
      if (startErr) return json({ error: 'save_failed', detail: startErr.message }, 500);
      const restrictions = Array.isArray(prefs?.restrictions) ? prefs.restrictions.map(String) : [];
      const bar = prefs?.hotelBreakfast === false ? [] : hotelBarForPrompt(diet, restrictions);
      const job = buildWeek({ supabase, userId: user.id, weekStart, tz, targets, prefs: prefs || {}, days, lib, bar, startedAt, total });
      // Keep working after the response; the app polls the row.
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(job); else job.catch(() => {});
      return json({ status: 'building', weekStart, total }, 202);
    }

    if (mode === 'swap') {
      const { slot, day, targets, prefs, exclude } = body;
      if (!slot || !day) return json({ error: 'bad_request' }, 400);
      const ctx = { day, slot, targets, prefs, exclude: exclude || [], library: lib, hotelBreakfastBar: (slot.where === 'hotel' && /breakfast/i.test(String(slot.label || '')) && prefs?.hotelBreakfast !== false) ? hotelBarForPrompt(diet, Array.isArray(prefs?.restrictions) ? prefs.restrictions.map(String) : []) : [] };
      const ai = await askClaude(SWAP_SYSTEM(ctx), ctx, 1800, 'low');
      const allowCold = (slot.allow || []).includes('prepped');
      const alternates = (ai.alternates || []).slice(0, 3).map((a: any) => flagSlot(applyLibrary({ ...a }, allowCold), slot));
      return json({ alternates });
    }

    return json({ error: 'invalid_mode' }, 400);
  } catch (err) {
    console.error('fcf-meal-plan error:', err);
    return json({ error: 'internal', detail: String(err).slice(0, 300) }, 500);
  }
});

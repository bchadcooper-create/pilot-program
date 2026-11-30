// Meal planner render check (Nov 30 2026). Runs against the local server with
// the auth shortcut, the owner id, a Pro subscription in ST, a fake schedule, and the
// fcf-meal-plan function stubbed to echo a plan built from the request's
// own slots. Checks intake, week, day, prep sheet and the swap modal, and
// that the generate request carries the slot contract the function expects.
const { chromium, devices } = require('playwright');
const S = process.env.SHOTS_DIR || '/tmp/planner-shots'; require('fs').mkdirSync(S, { recursive: true });
let fail = 0; const check = (n, c, g) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  got ' + JSON.stringify(g))); if (!c) fail++; };
(async () => {
  const base = process.env.BASE_URL || 'http://localhost:8765';
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix' });
  let lastGenerate = null, swaps = 0, stubPlan = null;
  await ctx.route('**/functions/v1/fcf-meal-plan', async r => {
    const body = JSON.parse(r.request().postData() || '{}');
    if (body.mode === 'generate') {
      lastGenerate = body;
      const days = body.days.map(d => {
        const slots = d.slots.map(s => ({ ...s, meal: { source: s.allow[0], recipeId: s.allow[0] === 'prepped' ? 'egg_muffins' : null, servings: 1, name: s.label + ' pick for ' + s.where, items: ['protein', 'veg', 'slow carb'], macros: { kcal: s.kcalTarget, protein: s.proteinTarget, carbs: 40, fat: 15 }, estimate: s.allow[0] !== 'prepped', note: 'Stub note for ' + s.id, storage: s.allow[0] === 'prepped' ? { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' } : undefined } }));
        const totals = slots.reduce((a, s) => ({ kcal: a.kcal + s.meal.macros.kcal, protein: a.protein + s.meal.macros.protein, carbs: a.carbs + 40, fat: a.fat + 15 }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
        return { ...d, slots, totals, sodiumKnownMg: 900, estimateShare: 0.5 };
      });
      const plan = { version: 1, generatedAt: new Date().toISOString(), weekStart: body.weekStart, targets: body.targets, summary: 'Stub summary: two trips this week, cook Sunday.', days,
        prep: { batches: [{ recipeId: 'egg_muffins', name: 'Veggie egg muffins', servings: 6, yieldServings: 4, prepMinutes: 30, steps: ['Whisk', 'Bake'], storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' }, note: 'Sunday night' }],
          shopping: [{ section: 'Produce', items: [{ name: 'Baby spinach', qty: '1 cup', store: 'Costco: 1 lb clamshell', forRecipes: ['Veggie egg muffins'] }] }, { section: 'Dairy and eggs', items: [{ name: 'Eggs', qty: '12', forRecipes: ['Veggie egg muffins'] }] }],
          packing: ['Cooler bag with two slim ice packs'], tips: ['Freeze the burritos: they are the ice pack.'] } };
      // Server answers 202 at once and the app polls the meal_plans row; the
      // page-side stub of SB.from('meal_plans') serves building, then ready.
      await new Promise(res => setTimeout(res, 300));
      stubPlan = plan;
      return r.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ status: 'building', weekStart: body.weekStart, total: body.days.length + 1 }) });
    }
    swaps++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ alternates: [
      { source: 'shelf', recipeId: 'tuna_packet_lunch', servings: 1, name: 'Tuna packet lunch', items: ['tuna', 'crackers', 'apple'], macros: { kcal: 405, protein: 22, carbs: 50, fat: 10 }, estimate: false, note: 'Lives in the bag.' },
      { source: 'terminal', recipeId: null, servings: 1, name: 'Grilled chicken bowl', items: ['chicken', 'rice', 'greens'], macros: { kcal: 620, protein: 45, carbs: 60, fat: 18 }, estimate: true, note: 'Most terminals have one.' },
      { source: 'terminal', recipeId: null, servings: 1, name: 'Greek yogurt + nuts + banana', items: [], macros: { kcal: 450, protein: 28, carbs: 55, fat: 14 }, estimate: true, note: 'Buy past security.' },
    ] }) });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__getStubPlan', () => stubPlan);
  await p.goto(base + '/?e2e=' + Date.now(), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
  await p.evaluate(() => {
    ST.authed = true; ST.disclaimerAccepted = true; ST.authView = null; _bootRenderDone = true;
    ST.user = { id: '7e41ca46-6e00-4c54-bc3f-2e45d923fe0b', email: 'owner@test' };
    ST.subscription = { tier: 'pro', status: 'active', current_period_end: new Date(Date.now() + 30 * 86400000).toISOString() };
    ST.nutritionGoals = { calories: 2200, protein: 170, carbs: 220, fat: 70, mode: 'maintain' };
    ST.lastWeight = 190; ST.homeBase = 'PHX';
    const L = (d, h, m) => new Date(2026, 11, d, h, m || 0).toISOString();
    ST.calendarEvents = [
      { title: 'AA4114 PHX-RDM', type: 'flight', origin: 'PHX', destination: 'RDM', start: L(2, 5, 20), end: L(2, 7, 50) },
      { title: 'Layover RDM', type: 'layover', airport: 'RDM', start: L(2, 8, 20), end: L(3, 9, 0) },
      { title: 'AA4115 RDM-SLC', type: 'flight', origin: 'RDM', destination: 'SLC', start: L(3, 10, 0), end: L(3, 12, 10) },
      { title: 'AA4116 SLC-PHX', type: 'flight', origin: 'SLC', destination: 'PHX', start: L(3, 12, 35), end: L(3, 14, 20) },
    ];
    ST.plannerWeekStart = '2026-12-01';
    // Keep the plan out of the database in this stubbed run.
    SB.auth.getSession = async () => ({ data: { session: { access_token: 'stub' } } });
    loadMealPlan = async () => { ST.mealPlan = null; return null; };
    saveMealPlanEdit = async () => {};
    savePlannerPrefs = async (prefs) => { ST.mealPlanPrefs = prefs; };
    window.__polls = 0;
    const realFrom = SB.from.bind(SB);
    SB.from = (t) => t !== 'meal_plans' ? realFrom(t) : { select: () => { const q = { eq: () => q, maybeSingle: async () => { window.__polls++; const plan = await window.__getStubPlan(); return { data: window.__polls < 3 || !plan ? { status: 'building', plan: { building: true, progress: { done: window.__polls * 3, total: 8 } }, updated_at: new Date().toISOString() } : { status: 'ready', plan, updated_at: new Date().toISOString() } }; } }; return q; } };
    switchTab('nutrition');
  });
  await p.waitForTimeout(800);
  check('Fuel page shows the planner card under Log a Meal', await p.evaluate(() => { const btn = [...document.querySelectorAll('button')].find(b => /Log a Meal/.test(b.textContent)); const card = [...document.querySelectorAll('.card')].find(c => /Weekly Meal Planner/.test(c.textContent)); return !!(btn && card && (btn.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)); }));
  await p.evaluate(() => switchTab('more')); await p.waitForTimeout(500);
  check('Menu shows the planner card on top, outside the folded sections', !!(await p.locator('.card', { hasText: 'Weekly Meal Planner' }).count()));
  await p.screenshot({ path: S + '/planner-00-menu.png' });
  await p.locator('.card', { hasText: 'Weekly Meal Planner' }).first().click(); await p.waitForTimeout(500);
  check('Back from the planner opened via Menu says Menu', !!(await p.locator('button', { hasText: '← Menu' }).count()));
  await p.evaluate(() => switchTab('nutrition')); await p.waitForTimeout(500);
  await p.evaluate(() => switchTab('planner')); await p.waitForTimeout(800);
  check('planner opens on the intake when there are no saved answers', !!(await p.locator('text=MEAL PLANNER SETUP').count()));
  await p.screenshot({ path: S + '/planner-01-intake.png', fullPage: true });
  await p.locator('button', { hasText: 'Pescatarian' }).click();
  await p.fill('textarea[placeholder^="Allergies"]', 'no cilantro');
  await p.locator('button', { hasText: /^Walmart$/ }).click();
  await p.locator('button', { hasText: /^Dairy-free$/ }).click();
  await p.locator('button', { hasText: 'One crew meal per duty day' }).click();
  await p.fill('input[placeholder="optional"]', '90');
  check('text fields are full width and 16px', await p.evaluate(() => { const t = document.querySelector('textarea'); const r = t.getBoundingClientRect(); return getComputedStyle(t).fontSize === '16px' && r.width > document.querySelector('.card').getBoundingClientRect().width * 0.8 && r.height >= 60; }));
  await p.locator('button', { hasText: "Build this week's plan" }).click();
  await p.waitForTimeout(900);
  const bar1 = await p.evaluate(() => { const b = document.getElementById('plannerProgBar'); return b ? parseFloat(b.style.width) : -1; });
  await p.screenshot({ path: S + '/planner-01b-progress.png', fullPage: true });
  await p.waitForTimeout(3500);
  const bar2 = await p.evaluate(() => { const b = document.getElementById('plannerProgBar'); return b ? parseFloat(b.style.width) : 100; });
  check('progress bar shows and moves', bar1 > 0 && bar2 > bar1, [bar1, bar2]);
  await p.waitForFunction(() => !ST.plannerJob, null, { timeout: 20000 });
  await p.waitForTimeout(500);
  check('generate request carries diet, store and the slot contract', lastGenerate && lastGenerate.prefs.diet === 'pescatarian' && lastGenerate.prefs.store === 'walmart' && lastGenerate.prefs.avoid === 'no cilantro' && lastGenerate.prefs.restrictions.join() === 'dairy-free' && lastGenerate.prefs.companyFood === 'one' && lastGenerate.prefs.screening === 'crew' && lastGenerate.prefs.proteinPowder === true && String(lastGenerate.prefs.weeklyBudget) === '90' && lastGenerate.days.length === 7 && lastGenerate.days[1].kind === 'report' && lastGenerate.days[1].slots[0].allow.length > 0 && typeof lastGenerate.prefs.preppedCapacity === 'number', lastGenerate && { prefs: lastGenerate.prefs, d1: lastGenerate.days[1] && lastGenerate.days[1].kind });
  check('week view renders seven day rows and the summary', (await p.locator('text=Stub summary').count()) === 1 && (await p.locator('text=/report 04:20/').count()) === 1);
  await p.screenshot({ path: S + '/planner-02-week.png', fullPage: true });
  await p.locator('text=/Trip starts/').first().click(); await p.waitForTimeout(600);
  check('day view shows duty line, cooler note and meal cards with Swap', (await p.locator('text=Report 04:20').count()) === 1 && (await p.locator('text=Cooler food is safe today').count()) === 1 && (await p.locator('button', { hasText: 'Swap' }).count()) >= 3);
  await p.screenshot({ path: S + '/planner-03-day.png', fullPage: true });
  await p.locator('button', { hasText: 'Swap' }).nth(1).click(); await p.waitForTimeout(800);
  check('swap modal lists three alternates', swaps === 1 && (await p.locator('#modalRoot .card').count()) === 3);
  await p.screenshot({ path: S + '/planner-04-swap.png', fullPage: true });
  await p.locator('#modalRoot .card').first().click(); await p.waitForTimeout(600);
  check('picking an alternate replaces the meal', (await p.locator('text=Tuna packet lunch').count()) === 1 && !(await p.locator('#modalRoot .modal-sheet').count()));
  await p.evaluate(() => { ST.plannerView = 'prep'; renderPage(); }); await p.waitForTimeout(600);
  check('food safety text follows the crew screening answer', (await p.locator('text=/crew portal/').count()) >= 1);
  check('prep sheet shows batches, shopping by section, packing and food safety', (await p.locator('text=Veggie egg muffins').count()) >= 1 && (await p.locator('text=DAIRY AND EGGS').count()) === 1 && (await p.locator('text=FOOD SAFETY ON THE ROAD').count()) === 1 && (await p.locator('text=SHOPPING LIST · WALMART').count()) === 1);
  await p.screenshot({ path: S + '/planner-05-prep.png', fullPage: true });
  await p.evaluate(() => { ST.subscription = null; ST.user = { id: '11111111-2222-3333-4444-555555555555', email: 'free@test' }; renderPage(); }); await p.waitForTimeout(400);
  check('free member sees the sample day, not a build button', (await p.locator('text=SAMPLE DAY').count()) === 1 && (await p.locator('text=Greek chicken layered salad').count()) === 1 && !(await p.locator('button', { hasText: 'Build this week' }).count()));
  check('free preview Back link goes to the page it came from', !(await p.locator('button', { hasText: '← Week' }).count()));
  check('sample meal cards have no Swap or Log buttons', !(await p.locator('button', { hasText: 'Swap' }).count()) && !(await p.locator('button', { hasText: 'Log as eaten' }).count()));
  await p.screenshot({ path: S + '/planner-06-free-preview.png', fullPage: true });
  await p.locator('button', { hasText: 'Plan my week with Pro' }).click(); await p.waitForTimeout(600);
  const pw = await p.evaluate(() => (document.getElementById('modalRoot') || {}).textContent || '');
  check('upgrade button opens the paywall with the planner reason and Founding offer', /Weekly Meal Planner is a Pro feature/.test(pw) && /FOUNDING CREW/.test(pw), pw.slice(0, 200));
  await p.screenshot({ path: S + '/planner-07-paywall.png', fullPage: true });
  await p.evaluate(() => { closeModal(); switchTab('more'); }); await p.waitForTimeout(500);
  check('free member Menu card shows the PRO tag', !!(await p.locator('.card', { hasText: 'Weekly Meal Planner' }).filter({ hasText: 'PRO' }).count()));
  check('no page errors', errs.length === 0, errs);
  await b.close();
  console.log(fail ? 'FAILED ' + fail : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();

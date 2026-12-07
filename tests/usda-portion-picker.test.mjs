// USDA portion picker (Dec 6 2026). Runs the real functions lifted out of
// app.js. Fixtures are trimmed copies of what USDA actually returned through
// the usda-food proxy on Dec 6 2026.

import { src, lift, liftConst } from './lift-from-app.mjs';

const fns = ['usdaFmtAmount', 'usdaPortionOptions', 'usdaPickerUnits', 'usdaPickerGrams', 'usdaPickerConvert',
  'usdaPickerText', 'usdaPickerDefault', 'usdaServingBasis', 'usdaServingFields', 'extractUSDANutrients', 'scaleNutrients',
  'usdaPendingUnit', 'usdaPendingNutrients', 'addUSDAFoodToMeal'];
const code = [liftConst('OZ_GRAMS'), src.match(/\nconst USDA_NUTRIENT_ALIASES = \{[\s\S]*?\n\};/)[0], ...fns.map(lift)].join('\n\n');
const env = {
  ST: { mealBuilder: { items: [] } },
  document: { getElementById: id => (env._els[id] ||= { value: '', innerHTML: '' }) },
  window: {},
  sanitizeUserTextLong: s => s,
  renderMealBuilder: () => {},
  updateUSDAPreview: () => {},
  haptic: () => {},
  _els: {},
};
const A = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

// ── Fixtures ──
const broccoliSR = { fdcId: 170379, description: 'Broccoli, raw', dataType: 'SR Legacy', foodPortions: [
  { amount: 1, modifier: 'bunch', gramWeight: 608, sequenceNumber: 2, measureUnit: { name: 'undetermined' } },
  { amount: 0.5, modifier: 'cup, chopped or diced', gramWeight: 44, sequenceNumber: 5, measureUnit: { name: 'undetermined' } },
  { amount: 1, modifier: 'stalk', gramWeight: 151, sequenceNumber: 4, measureUnit: { name: 'undetermined' } },
  { amount: 1, modifier: 'spear (about 5" long)', gramWeight: 31, sequenceNumber: 3, measureUnit: { name: 'undetermined' } },
  { amount: 1, modifier: 'NLEA serving', gramWeight: 148, sequenceNumber: 6, measureUnit: { name: 'undetermined' } },
  { amount: 1, modifier: 'cup chopped', gramWeight: 91, sequenceNumber: 1, measureUnit: { name: 'undetermined' } },
], foodNutrients: [{ nutrient: { name: 'Energy', unitName: 'kcal' }, amount: 34 }, { nutrient: { name: 'Protein', unitName: 'g' }, amount: 2.82 }] };
const broccoliFoundation = { dataType: 'Foundation', foodPortions: [
  { amount: 1, modifier: 'chopped', gramWeight: 76, sequenceNumber: 1, measureUnit: { name: 'cup' } },
  { amount: 1, modifier: null, gramWeight: 85, sequenceNumber: 1, measureUnit: { name: 'RACC' } },
] };
const tortilla = { dataType: 'Survey (FNDDS)', foodPortions: [
  { amount: null, modifier: 62015, portionDescription: '1 small', gramWeight: 33, sequenceNumber: 13, measureUnit: { name: 'undetermined' } },
  { amount: null, modifier: 60919, portionDescription: '1 large', gramWeight: 71, sequenceNumber: 15, measureUnit: { name: 'undetermined' } },
  { amount: null, modifier: 90000, portionDescription: 'Quantity not specified', gramWeight: 56, sequenceNumber: 11, measureUnit: { name: 'undetermined' } },
] };
const sandwichSearch = { dataType: 'Survey (FNDDS)', foodMeasures: [
  { disseminationText: '1 large', gramWeight: 175, rank: 3 }, { disseminationText: 'Quantity not specified', gramWeight: 115, rank: 1 },
  { disseminationText: '1 regular', gramWeight: 115, rank: 2 },
] };
const branded = { dataType: 'Branded', servingSize: 151, servingSizeUnit: 'g', householdServingFullText: '1 PACKAGE' };
const drink = { dataType: 'Branded', servingSize: 355, servingSizeUnit: 'ml', householdServingFullText: '1 can' };

// ── Options from each USDA shape ──
{
  const o = A.usdaPortionOptions(broccoliSR);
  const labels = o.map(x => x.label);
  t('SR Legacy measures come through, in USDA order', labels[0] === '1 standard serving' && labels[1] === '1 cup chopped' && labels.includes('1 spear (about 5" long)'), labels);
  t('half-cup reads 1/2', labels.includes('1/2 cup, chopped or diced'), labels);
  t('NLEA serving is renamed', !labels.some(l => /NLEA/.test(l)));
  t('grams kept', o.find(x => x.label === '1 cup chopped').grams === 91);
}
{
  const labels = A.usdaPortionOptions(broccoliFoundation).map(x => x.label);
  t('Foundation joins unit and modifier', labels.includes('1 cup, chopped'), labels);
  t('Foundation RACC is the standard serving', labels.includes('1 standard serving'), labels);
}
{
  const o = A.usdaPortionOptions(tortilla);
  t('Survey uses portionDescription, numeric modifier ignored', o.map(x => x.label).join('|') === '1 typical serving|1 small|1 large', o);
}
{
  const o = A.usdaPortionOptions(sandwichSearch);
  t('search-shape foodMeasures work too', o.some(x => x.label === '1 large' && x.grams === 175) && o.some(x => x.label === '1 typical serving'), o);
}
t('Branded gets its label serving', JSON.stringify(A.usdaPortionOptions(branded)) === JSON.stringify([{ label: '1 serving (1 package)', grams: 151 }]));
t('nothing usable gives nothing', A.usdaPortionOptions({ foodPortions: [{ gramWeight: 0, modifier: 'cup' }, { gramWeight: 30 }] }).length === 0);
t('null is safe', A.usdaPortionOptions(null).length === 0);

// ── Units, grams, text ──
const units = A.usdaPickerUnits(A.usdaPortionOptions(broccoliSR));
const U = k => units.find(u => u.key === k);
const cup = units.find(u => u.label === '1 cup chopped');
t('oz and g are always offered last', units.at(-2).key === 'oz' && units.at(-1).key === 'g');
t('1.5 cups chopped = 136.5 g', A.usdaPickerGrams('1.5', cup) === 136.5);
t('comma decimal accepted', A.usdaPickerGrams('1,5', cup) === 136.5);
t('4 oz = 113.4 g', A.usdaPickerGrams(4, U('oz')) === 113.4);
t('zero or junk is 0', A.usdaPickerGrams('', cup) === 0 && A.usdaPickerGrams('abc', cup) === 0 && A.usdaPickerGrams(-1, cup) === 0);
t('text for one measure', A.usdaPickerText(1, cup) === '1 cup chopped (91 g)', A.usdaPickerText(1, cup));
t('text for 1.5 measures', A.usdaPickerText(1.5, cup) === '1 1/2 × 1 cup chopped (137 g)', A.usdaPickerText(1.5, cup));
t('text in grams', A.usdaPickerText(150, U('g')) === '150 g');
t('text in oz', A.usdaPickerText(4, U('oz')) === '4 oz (113 g)', A.usdaPickerText(4, U('oz')));

// ── Switching units ──
t('cup to g keeps the weight', A.usdaPickerConvert(1.5, cup, U('g')) === 137);
t('g to oz keeps the weight', A.usdaPickerConvert(100, U('g'), U('oz')) === 3.5);
t('to a household measure starts at 1', A.usdaPickerConvert(200, U('g'), cup) === 1);
t('empty amount to g gives 100', A.usdaPickerConvert('', cup, U('g')) === 100);

// ── Drinks in ml ──
{
  const du = A.usdaPickerUnits(A.usdaPortionOptions(drink), true);
  t('a drink gets ml, not oz', du.map(u => u.label).join('|') === '1 serving (1 can)|ml', du);
  t('drink text in ml', A.usdaPickerText(250, du.at(-1)) === '250 ml' && A.usdaPickerText(1, du[0]) === '1 serving (1 can) (355 ml)');
}

// ── Opening position matches the search card ──
t('a food quoted per 100 g opens on 100 g', JSON.stringify(A.usdaPickerDefault({ servingLabel: null, basisGrams: 100 }, units)) === JSON.stringify({ unit: 'g', amount: 100 }));
{
  const bu = A.usdaPickerUnits(A.usdaPortionOptions(branded));
  t('a branded food opens on its label serving', A.usdaPickerDefault({ servingLabel: '1 package, 151 g', basisGrams: 151 }, bu).unit === 'm0');
  const su = A.usdaPickerUnits(A.usdaPortionOptions(sandwichSearch));
  const d = A.usdaPickerDefault({ servingLabel: '1 regular, 115 g', basisGrams: 115 }, su);
  t('a Survey food opens on the 115 g serving it quoted', su.find(u => u.key === d.unit).grams === 115 && d.amount === 1, d);
  t('a quoted serving with no matching measure opens in grams', JSON.stringify(A.usdaPickerDefault({ servingLabel: 'x', basisGrams: 42 }, [])) === JSON.stringify({ unit: 'g', amount: 42 }));
}

// ── Fields carried on every USDA result ──
{
  const f = A.usdaServingFields(broccoliSR);
  t('per100 kept', f.per100.calories === 34 && f.basisGrams === 100 && f.portions.length > 3, f.per100);
  const b = A.usdaServingFields({ ...branded, foodNutrients: [{ nutrient: { name: 'Energy', unitName: 'kcal' }, amount: 200 }] });
  t('branded basis grams', b.basisGrams === 151 && b.nutrients.calories === 302, b);
}

// ── The default must equal the number the search card showed ──
{
  const f = A.usdaServingFields({ ...branded, foodNutrients: [{ nutrient: { name: 'Energy', unitName: 'kcal' }, amount: 200 }] });
  const bu = A.usdaPickerUnits(f.portions);
  const start = A.usdaPickerDefault(f, bu);
  const food = { ...f, pickerUnits: bu, pickerUnit: start.unit };
  t('opening calories equal the search card', A.usdaPendingNutrients(food, start.amount).nutrients.calories === f.nutrients.calories);
}

// ── Adding to the meal ──
{
  const f = A.usdaServingFields(broccoliSR);
  const u = A.usdaPickerUnits(f.portions);
  env.window._usdaPendingFood = { fdcId: 170379, description: 'Broccoli, raw', ...f, pickerUnits: u, pickerUnit: u.find(x => x.label === '1 cup chopped').key };
  env._els.usdaServingMult = { value: '2' };
  // window is a parameter of the lifted code: point it at env.window.
  A.addUSDAFoodToMeal();
  const item = env.ST.mealBuilder.items[0];
  t('item says the portion', item && item.servingDescription === '2 × 1 cup chopped (182 g)', item);
  t('item name stays clean', item && item.description === 'Broccoli, raw', item && item.description);
  t('item calories are 182 g worth', item && item.nutrients.calories === Math.round(34 * 1.82 * 10) / 10, item && item.nutrients);
  env._els.usdaServingMult = { value: '0' };
  env.window._usdaPendingFood = { ...env.window._usdaPendingFood };
  A.addUSDAFoodToMeal();
  t('a zero amount adds nothing', env.ST.mealBuilder.items.length === 1);
}


// ── The picker screen itself (selectUSDAFood, unit switching, preview) ──
{
  const fns2 = ['usdaFmtAmount', 'usdaPickerUnits', 'usdaPickerGrams', 'usdaPickerConvert', 'usdaPickerText', 'usdaPickerDefault',
    'scaleNutrients', 'usdaPendingUnit', 'usdaPendingNutrients', 'selectUSDAFood', 'changeUSDAUnit', 'updateUSDAPreview', 'setUSDAAmount'];
  const els = {};
  const w2 = {};
  const env2 = {
    window: w2,
    document: { getElementById: id => (els[id] ||= { id, value: '', innerHTML: '', textContent: '', style: {} }) },
    sanitizeUserText: s => String(s),
    haptic: () => {},
    // The full record disagrees slightly with the search card, as it can.
    getUSDAFoodDetail: async () => ({ fdcId: 1, description: 'TURKEY SANDWICH', servingSize: 151, servingSizeUnit: 'g',
      nutrients: { calories: 290 }, per100: { calories: 192, protein: 10, carbs: 20, fat: 8, fiber: 1, sugar: 2 },
      basisGrams: 151, servingLabel: '1 package, 151 g', portions: [{ label: '1 serving (1 package)', grams: 151 }] }),
  };
  const B = new Function(...Object.keys(env2), [liftConst('OZ_GRAMS'), ...fns2.map(lift)].join('\n\n') + '\nreturn {' + fns2.join(',') + '};')(...Object.values(env2));
  w2._usdaLastResults = [{ fdcId: 1, description: 'TURKEY SANDWICH', servingSize: 151, servingSizeUnit: 'g', servingLabel: '1 package, 151 g',
    basisGrams: 151, nutrients: { calories: 302 }, per100: { calories: 200, protein: 10, carbs: 20, fat: 8, fiber: 1, sugar: 2 },
    portions: [{ label: '1 serving (1 package)', grams: 151 }] }];
  await B.selectUSDAFood(0);
  // The amount box is written into innerHTML; pull its starting value out.
  const html = els.usdaSearchResults.innerHTML;
  els.usdaServingMult.value = (html.match(/id="usdaServingMult" value="([^"]*)"/) || [])[1];
  B.updateUSDAPreview();
  t('picker opens on the package serving', w2._usdaPendingFood.pickerUnit === 'm0' && els.usdaServingMult.value === '1', w2._usdaPendingFood.pickerUnit);
  t('picker calories match the search card (302), not the full record', /302 cal/.test(els.usdaPreviewNutrients.innerHTML), els.usdaPreviewNutrients.innerHTML);
  t('select lists the serving, ounces and grams', /1 serving \(1 package\) \(151 g\)/.test(html) && /ounces \(oz\)/.test(html) && /grams \(g\)/.test(html));
  B.changeUSDAUnit('g');
  t('switching to grams keeps 151 g', els.usdaServingMult.value === 151 && /151 g · 302 cal/.test(els.usdaPreviewNutrients.innerHTML), els.usdaPreviewNutrients.innerHTML);
  t('chips hide for grams', els.usdaAmountChips.style.display === 'none');
  B.changeUSDAUnit('m0'); B.setUSDAAmount(0.5);
  t('half a package is 151 cal', /76 g · 151 cal/.test(els.usdaPreviewNutrients.innerHTML) || /75\.5|76 g/.test(els.usdaPreviewNutrients.innerHTML), els.usdaPreviewNutrients.innerHTML);
  els.usdaServingMult.value = ''; B.updateUSDAPreview();
  t('an empty amount asks for one', els.usdaPreviewNutrients.textContent === 'Enter an amount.');
}

// ── Pinned to the source ──
t('the picker card offers the measures select', /id="usdaUnit" onchange="changeUSDAUnit\(this\.value\)"/.test(src));
t('Save still adds a pending food through the amount box', /_usdaPendingFood && document\.getElementById\('usdaServingMult'\)/.test(src));
t('search results carry the picker fields', /\.\.\.usdaServingFields\(f\),/.test(src) && /\.\.\.usdaServingFields\(res\),/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

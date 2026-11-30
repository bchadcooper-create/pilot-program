// Nutrition planner recipe and staple library (v1, Nov 30 2026).
//
// Every entry is something a crew member can batch-cook at home or assemble
// from a grocery run and carry on a trip. Macros are per serving and
// approximate, built from USDA FoodData Central reference values for the
// listed quantities (the app's own meal log uses the live USDA lookup; a
// later version can price these through usda-food too). Treat them as
// planning numbers, not label numbers.
//
// Storage fields follow USDA Food Safety and Inspection Service guidance:
// perishable food kept at 40 F or below, no more than 2 hours in the
// 40 to 140 F danger zone (1 hour above 90 F), cooked leftovers 3 to 4 days
// in the fridge and 3 to 4 months frozen, hard-cooked eggs in the shell
// 1 week. "tsa" follows the TSA 3-1-1 rule: solids fly in a carry-on,
// liquids and gels (yogurt, hummus, nut butter, soups, chili) only in
// containers of 3.4 oz or less unless frozen solid at screening.

export type Recipe = {
  id: string;
  name: string;
  meal: ('breakfast' | 'lunch' | 'dinner' | 'snack')[];
  diet: ('omnivore' | 'pescatarian' | 'vegetarian' | 'vegan')[]; // who can eat it
  tags: string[];            // nocook, microwave, shelf, freezer, cold, highfiber, lowsodium, quick
  contains?: ('dairy' | 'gluten' | 'nuts' | 'powder' | 'meatdairy')[]; // for the restriction filter
  kcal: number; protein: number; carbs: number; fat: number; fiber?: number; sodiumMg?: number;
  serving: string;
  yieldServings: number;     // what one batch makes
  prepMinutes: number;
  ingredients: { item: string; qty: string; store?: string; section: string }[];
  steps: string[];
  storage: { keepCold: boolean; fridgeDays: number; freezerOk: boolean; reheat: 'none' | 'microwave' | 'hot-water'; tsa: 'solid' | 'gel-limit' | 'frozen-only'; note?: string };
  hotelNeeds?: ('fridge' | 'microwave' | 'kettle')[];
};

export const LIBRARY: Recipe[] = [
  // ── Breakfast ─────────────────────────────────────────────────────────────
  { id: 'hotel_oats_kit', contains: ['dairy', 'gluten', 'powder'], name: 'Hotel oats kit (oats + protein powder, pre-mixed)', meal: ['breakfast'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['shelf','nocook','quick','highfiber'], kcal: 340, protein: 31, carbs: 38, fat: 8, fiber: 6, sodiumMg: 160,
    serving: '1 container or bag (1/2 cup oats, 1 scoop whey, 1 tbsp chia)', yieldServings: 5, prepMinutes: 10,
    ingredients: [
      { item: 'Old-fashioned rolled oats', qty: '2.5 cups (5 x 1/2 cup)', store: 'Costco: Quaker 10 lb; Walmart: Great Value 42 oz', section: 'Pantry' },
      { item: 'Whey protein powder, vanilla', qty: '5 scoops', store: 'Costco: Kirkland or Orgain; Walmart: Premier Protein powder', section: 'Pantry' },
      { item: 'Chia seeds', qty: '5 tbsp', store: 'Costco: Kirkland organic chia', section: 'Pantry' },
      { item: 'Cinnamon', qty: '1 tsp', section: 'Pantry' },
      { item: 'Small plastic food containers (about 2 cups) or zip bags', qty: '5', store: 'Costco: Glad or Rubbermaid TakeAlongs; Walmart: Ziploc containers', section: 'Supplies' },
    ],
    steps: ['Mix oats, protein, chia and cinnamon in each container or bag.', 'At the hotel add about 3/4 cup hot water from the coffee maker or kettle, or cold water or milk the night before.', 'Add a banana or a handful of berries from the breakfast bar if there is one.'],
    storage: { keepCold: false, fridgeDays: 30, freezerOk: false, reheat: 'hot-water', tsa: 'solid', note: 'Dry mix, flies anywhere. Add liquid only at the hotel.' }, hotelNeeds: ['kettle'] },

  { id: 'egg_muffins', contains: ['dairy'], name: 'Veggie egg muffins', meal: ['breakfast','snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['microwave','cold','freezer','quick','lowsodium'], kcal: 170, protein: 13, carbs: 2, fat: 12, fiber: 0, sodiumMg: 260,
    serving: '3 muffins', yieldServings: 4, prepMinutes: 30,
    ingredients: [
      { item: 'Eggs', qty: '6', store: 'Costco: 24 pack; Walmart: dozen', section: 'Dairy and eggs' },
      { item: 'Baby spinach', qty: '1 cup chopped', store: 'Costco: 1 lb clamshell', section: 'Produce' },
      { item: 'Bell pepper, diced', qty: '1/2 cup', section: 'Produce' },
      { item: 'Shredded cheddar', qty: '1/2 cup', store: 'Costco: Kirkland shredded', section: 'Dairy and eggs' },
      { item: 'Cooking spray', qty: 'as needed', section: 'Pantry' },
    ],
    steps: ['Oven 350 F. Spray a 12-cup muffin tin.', 'Whisk eggs with a pinch of pepper. Divide spinach, pepper and cheese across the cups, pour egg over.', 'Bake 18 to 22 minutes until set. Cool fully before boxing.', 'Pack 3 per container. Eat cold or microwave 45 seconds.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' } },

  { id: 'freezer_burrito', contains: ['dairy', 'gluten'], name: 'Freezer breakfast burrito', meal: ['breakfast','lunch'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['microwave','freezer','highfiber'], kcal: 390, protein: 23, carbs: 33, fat: 17, fiber: 7, sodiumMg: 620,
    serving: '1 burrito', yieldServings: 8, prepMinutes: 40,
    ingredients: [
      { item: 'Eggs', qty: '16', section: 'Dairy and eggs' },
      { item: 'Black beans, canned, low sodium', qty: '2 cups (1 large can), rinsed', store: 'Costco: S&W organic 8 pack', section: 'Pantry' },
      { item: 'Shredded cheese', qty: '1 cup', section: 'Dairy and eggs' },
      { item: 'Salsa', qty: '1 cup', section: 'Pantry' },
      { item: 'Whole wheat tortillas, 8 inch', qty: '8', store: 'Costco: Mission or La Banderita; Walmart: Mission', section: 'Bakery' },
      { item: 'Foil or freezer bags', qty: '8', section: 'Supplies' },
    ],
    steps: ['Scramble eggs soft (they finish in the microwave). Cool 10 minutes.', 'Fill each tortilla with eggs, 1/4 cup beans, 2 tbsp cheese, 2 tbsp salsa. Roll tight, wrap in foil, then bag.', 'Freeze. To eat: unwrap foil, wrap in a damp paper towel, microwave 2 to 2.5 minutes, flipping once.', 'A frozen burrito doubles as an ice pack in the lunch bag for the first day of a trip.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: true, reheat: 'microwave', tsa: 'solid', note: 'Freezer 1 month for best quality.' }, hotelNeeds: ['microwave'] },

  { id: 'oatmeal_packet_combo', contains: ['gluten', 'nuts'], name: 'Instant oatmeal + nut butter packet + banana', meal: ['breakfast','snack'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['shelf','nocook','quick','highfiber'], kcal: 420, protein: 12, carbs: 61, fat: 18, fiber: 8, sodiumMg: 180,
    serving: '1 packet plain oats, 1 nut butter packet (1.15 oz), 1 banana', yieldServings: 1, prepMinutes: 2,
    ingredients: [
      { item: 'Plain instant oatmeal packets', qty: '1 per day', store: 'Costco: Quaker 52 pack; Walmart: Quaker original', section: 'Pantry' },
      { item: 'Nut butter squeeze packets (1.15 oz)', qty: '1 per day', store: 'Costco: Justin\'s or RX; Walmart: Jif To Go', section: 'Pantry' },
      { item: 'Bananas', qty: '1 per day', section: 'Produce' },
    ],
    steps: ['Hot water from the hotel coffee maker or the galley. Stir in the nut butter, slice the banana on top.', 'Add a scoop of protein powder to bring protein to about 35 g.'],
    storage: { keepCold: false, fridgeDays: 30, freezerOk: false, reheat: 'hot-water', tsa: 'solid', note: 'Nut butter packets are under the 3.4 oz TSA limit.' } },

  { id: 'yogurt_parfait_kit', contains: ['dairy', 'gluten'], name: 'Greek yogurt parfait (yogurt bought past security)', meal: ['breakfast','snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['nocook','quick','cold'], kcal: 260, protein: 18, carbs: 36, fat: 5, fiber: 3, sodiumMg: 90,
    serving: '5.3 oz plain nonfat Greek yogurt, 1/4 cup granola, 1/2 cup berries', yieldServings: 1, prepMinutes: 2,
    ingredients: [
      { item: 'Granola, low sugar', qty: '1/4 cup per day, portioned in bags', store: 'Costco: Kirkland or Purely Elizabeth', section: 'Pantry' },
      { item: 'Plain nonfat Greek yogurt single cups', qty: '1 per day (buy past security, at the hotel, or pack cold in checked bag)', store: 'Costco: Kirkland; Walmart: Chobani or Great Value', section: 'Dairy and eggs' },
      { item: 'Berries or an apple', qty: '1/2 cup', section: 'Produce' },
    ],
    steps: ['Pack the granola bags and fruit. Yogurt over 3.4 oz does not clear a TSA checkpoint in a carry-on, so buy it after security or at a store near the hotel.'],
    storage: { keepCold: true, fridgeDays: 7, freezerOk: false, reheat: 'none', tsa: 'gel-limit' } },

  { id: 'cottage_cheese_fruit', contains: ['dairy'], name: 'Cottage cheese + pineapple', meal: ['breakfast','snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['nocook','quick','cold'], kcal: 220, protein: 24, carbs: 18, fat: 5, fiber: 1, sodiumMg: 680,
    serving: '1 cup low-fat cottage cheese, 1/2 cup pineapple', yieldServings: 1, prepMinutes: 2,
    ingredients: [
      { item: 'Low-fat cottage cheese', qty: '1 cup per serving', store: 'Costco: Good Culture singles; Walmart: Daisy', section: 'Dairy and eggs' },
      { item: 'Pineapple chunks or berries', qty: '1/2 cup', section: 'Produce' },
    ],
    steps: ['Single-serve cups travel best. Over 3.4 oz counts as a gel at TSA, so this is a home, car or hotel item.'],
    storage: { keepCold: true, fridgeDays: 7, freezerOk: false, reheat: 'none', tsa: 'gel-limit', note: 'Sodium is on the high side; balance the day with lower-sodium meals.' } },

  // ── Lunch and dinner ──────────────────────────────────────────────────────
  { id: 'rotisserie_rice_bowl', name: 'Rotisserie chicken, brown rice and broccoli bowl', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','cold','quick','highfiber'], kcal: 490, protein: 44, carbs: 57, fat: 10, fiber: 7, sodiumMg: 520,
    serving: '4 oz chicken, 1 cup rice, 1 cup broccoli', yieldServings: 4, prepMinutes: 25,
    ingredients: [
      { item: 'Rotisserie chicken', qty: '1 (about 1 lb of meat pulled, skin off)', store: 'Costco: Kirkland rotisserie; Walmart: deli rotisserie', section: 'Deli' },
      { item: 'Brown rice', qty: '4 cups cooked (1.5 cups dry, or 2 microwave pouches)', store: 'Costco: Kirkland organic quinoa or brown rice; Walmart: Great Value', section: 'Pantry' },
      { item: 'Broccoli florets', qty: '4 cups', store: 'Costco: 3 lb bag fresh or frozen', section: 'Produce' },
      { item: 'Olive oil', qty: '4 tsp', section: 'Pantry' },
      { item: 'Salsa verde or hot sauce', qty: '1/2 cup', section: 'Pantry' },
    ],
    steps: ['Roast broccoli with oil at 425 F for 18 minutes (or steam frozen).', 'Pull the chicken, discard skin. Cook rice.', 'Box 4 oz chicken, 1 cup rice, 1 cup broccoli per container with salsa on the side.', 'Microwave 2 minutes, or eat cold with the salsa.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: true, reheat: 'microwave', tsa: 'solid', note: 'Rotisserie chicken is a 3 to 4 day item from the day you bought it.' } },

  { id: 'turkey_chili', name: 'Turkey and three-bean chili', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','freezer','highfiber','lowsodium'], kcal: 340, protein: 29, carbs: 37, fat: 7, fiber: 12, sodiumMg: 480,
    serving: '1.5 cups', yieldServings: 6, prepMinutes: 45,
    ingredients: [
      { item: '93% lean ground turkey', qty: '1.25 lb', store: 'Costco: Kirkland or Butterball; Walmart: Jennie-O', section: 'Meat' },
      { item: 'Beans, low sodium (black, kidney, pinto)', qty: '3 cans, rinsed', section: 'Pantry' },
      { item: 'Crushed tomatoes, no salt added', qty: '28 oz can', section: 'Pantry' },
      { item: 'Onion and bell pepper', qty: '1 each, diced', section: 'Produce' },
      { item: 'Chili powder, cumin, garlic', qty: '2 tbsp, 1 tbsp, 3 cloves', section: 'Pantry' },
    ],
    steps: ['Brown turkey with onion and pepper. Add spices, tomatoes, beans and 1 cup water. Simmer 25 minutes.', 'Cool in shallow containers within 2 hours, then fridge or freeze in single portions.', 'Hotel: microwave 2 to 3 minutes. An insulated stainless food container (thermos style) keeps it hot about 5 hours for a car trip or a commute.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: true, reheat: 'microwave', tsa: 'frozen-only', note: 'Chili is a liquid to TSA. Carry on only if frozen solid, or eat it at home, in the car, or from a checked bag.' }, hotelNeeds: ['microwave'] },

  { id: 'chicken_fajita_bowl', name: 'Chicken fajita bowl', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','cold','freezer'], kcal: 500, protein: 41, carbs: 50, fat: 13, fiber: 6, sodiumMg: 540,
    serving: '4 oz chicken, 1 cup peppers and onions, 3/4 cup rice, 1/4 avocado', yieldServings: 4, prepMinutes: 35,
    ingredients: [
      { item: 'Chicken breast', qty: '1.25 lb', store: 'Costco: Kirkland boneless skinless; Walmart: Great Value', section: 'Meat' },
      { item: 'Bell peppers and onion', qty: '3 peppers, 1 onion', store: 'Costco: 6 pack peppers', section: 'Produce' },
      { item: 'Rice', qty: '3 cups cooked', section: 'Pantry' },
      { item: 'Avocado', qty: '1 (add the day you eat it)', section: 'Produce' },
      { item: 'Fajita seasoning, low sodium', qty: '2 tbsp', section: 'Pantry' },
    ],
    steps: ['Slice chicken and vegetables. Toss with seasoning and 1 tbsp oil. Sheet pan at 425 F for 20 minutes.', 'Box with rice. Add avocado and lime the day you eat it.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' } },

  { id: 'tuna_packet_lunch', contains: ['gluten'], name: 'Tuna packet, crackers, carrots and an apple', meal: ['lunch','dinner','snack'], diet: ['omnivore','pescatarian'],
    tags: ['shelf','nocook','quick'], kcal: 405, protein: 22, carbs: 50, fat: 10, fiber: 8, sodiumMg: 520,
    serving: '1 tuna packet (2.6 oz), 1 oz whole grain crackers, 1 cup baby carrots, 1 apple, 1 guacamole mini cup', yieldServings: 1, prepMinutes: 2,
    ingredients: [
      { item: 'Tuna or salmon packets', qty: '1 per meal', store: 'Costco: Kirkland or StarKist 12 pack; Walmart: StarKist', section: 'Pantry' },
      { item: 'Whole grain crackers (Triscuit or Wasa)', qty: '1 oz portioned', section: 'Pantry' },
      { item: 'Baby carrots', qty: '1 cup', section: 'Produce' },
      { item: 'Apples', qty: '1', section: 'Produce' },
      { item: 'Guacamole mini cups (under 3.4 oz)', qty: '1', store: 'Costco: Wholly Guacamole minis', section: 'Produce' },
    ],
    steps: ['No cooking. Everything but the guacamole is fine at room temperature all day.', 'This is the "nothing is open when we land" meal. Keep two in the bag at all times.'],
    storage: { keepCold: false, fridgeDays: 30, freezerOk: false, reheat: 'none', tsa: 'solid', note: 'Guacamole cup stays under 3.4 oz.' } },

  { id: 'salmon_quinoa_bowl', name: 'Salmon and quinoa bowl', meal: ['lunch','dinner'], diet: ['omnivore','pescatarian'],
    tags: ['cold','nocook','highfiber'], kcal: 385, protein: 25, carbs: 43, fat: 10, fiber: 6, sodiumMg: 430,
    serving: '2.6 oz salmon pouch, 1 cup quinoa, cucumber and tomato, 1 tbsp vinaigrette', yieldServings: 4, prepMinutes: 20,
    ingredients: [
      { item: 'Pink salmon pouches', qty: '4', store: 'Costco: Kirkland wild salmon pouches', section: 'Pantry' },
      { item: 'Quinoa', qty: '4 cups cooked (1.3 cups dry)', store: 'Costco: Kirkland organic quinoa', section: 'Pantry' },
      { item: 'Cucumber, cherry tomatoes', qty: '2 cups total', section: 'Produce' },
      { item: 'Lemon and olive oil vinaigrette', qty: '4 tbsp', section: 'Pantry' },
    ],
    steps: ['Cook quinoa, cool. Box quinoa with vegetables. Keep the salmon pouch sealed on top and the dressing in a 2 oz cup.', 'Assemble when you eat. Eats cold.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: false, reheat: 'none', tsa: 'solid', note: 'The sealed pouch is shelf stable; only the quinoa and vegetables need the cooler.' } },

  { id: 'greek_chicken_jar_salad', contains: ['dairy', 'meatdairy'], name: 'Greek chicken layered salad', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['cold','nocook','highfiber'], kcal: 440, protein: 48, carbs: 32, fat: 16, fiber: 8, sodiumMg: 610,
    serving: '1 tall plastic container (about 4 cups): 4 oz chicken, 1/2 cup chickpeas, 1/4 cup feta, vegetables, 2 cups romaine', yieldServings: 4, prepMinutes: 25,
    ingredients: [
      { item: 'Cooked chicken breast (rotisserie or grilled)', qty: '1 lb', section: 'Deli' },
      { item: 'Chickpeas, canned, rinsed', qty: '2 cups', section: 'Pantry' },
      { item: 'Feta', qty: '1 cup crumbled', store: 'Costco: Kirkland feta', section: 'Dairy and eggs' },
      { item: 'Cucumber, tomato, red onion', qty: '3 cups', section: 'Produce' },
      { item: 'Romaine hearts', qty: '8 cups chopped', store: 'Costco: 6 pack', section: 'Produce' },
      { item: 'Greek vinaigrette', qty: '6 tbsp', section: 'Pantry' },
      { item: 'Tall leak-proof plastic food containers (about 4 cups)', qty: '4', store: 'Costco: Glad or Rubbermaid TakeAlongs (plastic); Walmart: Ziploc', section: 'Supplies' },
    ],
    steps: ['Layer in the container from the bottom: dressing, chickpeas, cucumber and tomato, chicken, feta, romaine on top. The greens stay crisp 3 days.', 'Shake the closed container and eat from it, or tip it into a bowl.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: false, reheat: 'none', tsa: 'solid', note: 'Dressing stays under 3.4 oz per container.' } },

  { id: 'turkey_taco_bowl', contains: ['dairy', 'meatdairy'], name: 'Turkey taco bowl', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','freezer','highfiber'], kcal: 525, protein: 41, carbs: 55, fat: 15, fiber: 10, sodiumMg: 560,
    serving: '4 oz turkey, 3/4 cup rice, 1/2 cup black beans, salsa, 2 tbsp cheese', yieldServings: 5, prepMinutes: 30,
    ingredients: [
      { item: '93% lean ground turkey', qty: '1.25 lb', section: 'Meat' },
      { item: 'Rice', qty: '3.75 cups cooked', section: 'Pantry' },
      { item: 'Black beans, low sodium', qty: '2.5 cups', section: 'Pantry' },
      { item: 'Salsa', qty: '1 cup', section: 'Pantry' },
      { item: 'Shredded cheese', qty: '2/3 cup', section: 'Dairy and eggs' },
      { item: 'Taco seasoning, low sodium', qty: '2 tbsp', section: 'Pantry' },
    ],
    steps: ['Brown turkey with seasoning and 1/3 cup water. Cook rice.', 'Box turkey, rice and beans. Salsa and cheese on top. Microwave 2 minutes.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' }, hotelNeeds: ['microwave'] },

  { id: 'lentil_sweet_potato_bowl', name: 'Lentil and sweet potato bowl', meal: ['lunch','dinner'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['microwave','cold','freezer','highfiber','lowsodium'], kcal: 540, protein: 25, carbs: 85, fat: 10, fiber: 20, sodiumMg: 320,
    serving: '1 cup lentils, 1 cup roasted sweet potato, spinach, 1 tbsp tahini', yieldServings: 4, prepMinutes: 40,
    ingredients: [
      { item: 'Brown or green lentils', qty: '1.5 cups dry (4 cups cooked), or 2 pouches ready lentils', section: 'Pantry' },
      { item: 'Sweet potatoes', qty: '3 medium, cubed', section: 'Produce' },
      { item: 'Baby spinach', qty: '4 cups', section: 'Produce' },
      { item: 'Tahini', qty: '4 tbsp', section: 'Pantry' },
      { item: 'Olive oil, cumin, lemon', qty: '1 tbsp, 1 tsp, 1 lemon', section: 'Pantry' },
    ],
    steps: ['Roast sweet potato with oil and cumin at 425 F for 25 minutes. Simmer lentils 20 minutes.', 'Box lentils, sweet potato and raw spinach (it wilts when reheated). Tahini and lemon in a small cup.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' } },

  { id: 'chicken_pesto_pasta_salad', contains: ['dairy', 'gluten', 'nuts', 'meatdairy'], name: 'Chicken pesto pasta salad', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['cold','nocook'], kcal: 470, protein: 40, carbs: 42, fat: 18, fiber: 6, sodiumMg: 520,
    serving: '1 cup whole wheat pasta, 3 oz chicken, tomatoes, mozzarella pearls, 1 tbsp pesto', yieldServings: 4, prepMinutes: 25,
    ingredients: [
      { item: 'Whole wheat rotini', qty: '4 cups cooked (8 oz dry)', section: 'Pantry' },
      { item: 'Cooked chicken breast', qty: '12 oz', section: 'Deli' },
      { item: 'Cherry tomatoes', qty: '2 cups', section: 'Produce' },
      { item: 'Mozzarella pearls', qty: '1 cup', section: 'Dairy and eggs' },
      { item: 'Basil pesto', qty: '4 tbsp', store: 'Costco: Kirkland pesto', section: 'Pantry' },
    ],
    steps: ['Cook pasta, rinse cold. Toss everything with pesto. Box.', 'Eats cold. No microwave needed.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'beef_broccoli_stirfry', contains: ['gluten'], name: 'Beef and broccoli stir-fry', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','freezer'], kcal: 485, protein: 38, carbs: 47, fat: 13, fiber: 5, sodiumMg: 580,
    serving: '4 oz sirloin, 1.5 cups broccoli, 3/4 cup rice', yieldServings: 4, prepMinutes: 30,
    ingredients: [
      { item: 'Sirloin or flank steak', qty: '1.25 lb, sliced thin', store: 'Costco: top sirloin', section: 'Meat' },
      { item: 'Broccoli florets', qty: '6 cups', section: 'Produce' },
      { item: 'Low-sodium stir-fry sauce', qty: '1/2 cup', section: 'Pantry' },
      { item: 'Rice', qty: '3 cups cooked', section: 'Pantry' },
      { item: 'Garlic, ginger, oil', qty: '3 cloves, 1 tbsp, 1 tbsp', section: 'Pantry' },
    ],
    steps: ['Sear beef in batches, set aside. Stir-fry broccoli with garlic and ginger 4 minutes, add sauce and beef.', 'Box with rice. Microwave 2 minutes.'],
    storage: { keepCold: true, fridgeDays: 3, freezerOk: true, reheat: 'microwave', tsa: 'solid' }, hotelNeeds: ['microwave'] },

  { id: 'sheetpan_thighs_veg', name: 'Sheet-pan chicken thighs, potatoes and vegetables', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['microwave','freezer'], kcal: 535, protein: 38, carbs: 44, fat: 23, fiber: 6, sodiumMg: 450,
    serving: '5 oz thigh, 1 cup potatoes, 1 cup vegetables', yieldServings: 4, prepMinutes: 45,
    ingredients: [
      { item: 'Boneless skinless chicken thighs', qty: '1.5 lb', store: 'Costco: Kirkland organic thighs', section: 'Meat' },
      { item: 'Baby potatoes', qty: '1.5 lb, halved', section: 'Produce' },
      { item: 'Zucchini, peppers, red onion', qty: '4 cups', section: 'Produce' },
      { item: 'Olive oil, smoked paprika, garlic powder', qty: '2 tbsp, 1 tbsp, 1 tsp', section: 'Pantry' },
    ],
    steps: ['Toss everything with oil and spices on two sheet pans. 425 F for 30 to 35 minutes.', 'Box. Microwave 2 minutes or eat at room temperature within 2 hours of leaving the fridge.'],
    storage: { keepCold: true, fridgeDays: 4, freezerOk: true, reheat: 'microwave', tsa: 'solid' } },

  { id: 'hotel_pantry_bowl', name: 'Hotel pantry bowl (rice cup + chicken pouch + lentils)', meal: ['lunch','dinner'], diet: ['omnivore'],
    tags: ['shelf','microwave','quick','highfiber'], kcal: 460, protein: 30, carbs: 69, fat: 7, fiber: 9, sodiumMg: 690,
    serving: '1 microwave rice cup, 1 chicken pouch (3 oz), 1/2 pouch madras lentils', yieldServings: 1, prepMinutes: 3,
    ingredients: [
      { item: 'Microwave brown rice cups', qty: '1', store: 'Costco: Minute Rice cups; Walmart: Uncle Ben\'s Ready Rice', section: 'Pantry' },
      { item: 'Chicken breast pouches', qty: '1', store: 'Costco: Kirkland chicken breast pouches', section: 'Pantry' },
      { item: 'Madras lentils or bean pouches', qty: '1/2 pouch', store: 'Costco: Tasty Bite 8 pack', section: 'Pantry' },
      { item: 'Hot sauce packets', qty: '2', section: 'Pantry' },
    ],
    steps: ['Entirely shelf stable: lives in the suitcase for the whole trip.', 'Microwave the rice 1 minute, stir in chicken and lentils, 1 more minute.'],
    storage: { keepCold: false, fridgeDays: 365, freezerOk: false, reheat: 'microwave', tsa: 'solid', note: 'Lentil pouch is over 3.4 oz and soft; TSA may treat it as a gel. Pack it in the checked or crew bag, not the carry-on quart bag.' }, hotelNeeds: ['microwave'] },

  // ── Snacks ────────────────────────────────────────────────────────────────
  { id: 'hard_boiled_eggs_fruit', name: 'Two hard-boiled eggs + an apple', meal: ['snack','breakfast'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['cold','nocook','quick','lowsodium'], kcal: 235, protein: 13, carbs: 26, fat: 10, fiber: 4, sodiumMg: 125,
    serving: '2 eggs, 1 apple', yieldServings: 6, prepMinutes: 15,
    ingredients: [ { item: 'Eggs', qty: '12', section: 'Dairy and eggs' }, { item: 'Apples', qty: '6', section: 'Produce' } ],
    steps: ['Boil 11 minutes, ice bath, keep in the shell (peeled eggs spoil faster). Pack 2 per bag.', 'Shell eggs keep a week in the fridge; peel at the airport.'],
    storage: { keepCold: true, fridgeDays: 7, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'cheese_apple_almonds', contains: ['dairy', 'nuts'], name: 'String cheese, apple, almonds', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['nocook','quick'], kcal: 340, protein: 13, carbs: 32, fat: 20, fiber: 7, sodiumMg: 200,
    serving: '1 string cheese, 1 apple, 1 oz almonds', yieldServings: 1, prepMinutes: 1,
    ingredients: [ { item: 'String cheese', qty: '1', store: 'Costco: Frigo 48 pack', section: 'Dairy and eggs' }, { item: 'Apple', qty: '1', section: 'Produce' }, { item: 'Almonds, pre-portioned 1 oz', qty: '1 bag', store: 'Costco: Kirkland almonds, portion at home', section: 'Pantry' } ],
    steps: ['Portion almonds at home: 1 oz is about 23 almonds. Open bags are how a 165-calorie snack becomes 500.'],
    storage: { keepCold: true, fridgeDays: 14, freezerOk: false, reheat: 'none', tsa: 'solid', note: 'Cheese is fine out of the fridge for a few hours.' } },

  { id: 'jerky_orange', name: 'Jerky + an orange', meal: ['snack'], diet: ['omnivore'],
    tags: ['shelf','nocook','quick'], kcal: 170, protein: 10, carbs: 18, fat: 1, fiber: 3, sodiumMg: 550,
    serving: '1 oz jerky, 1 orange', yieldServings: 1, prepMinutes: 1,
    ingredients: [ { item: 'Beef or turkey jerky', qty: '1 oz', store: 'Costco: Chomps sticks or Kirkland jerky', section: 'Pantry' }, { item: 'Oranges or clementines', qty: '1 to 2', section: 'Produce' } ],
    steps: ['Lives in the flight bag. The orange covers the potassium and water the jerky lacks.'],
    storage: { keepCold: false, fridgeDays: 60, freezerOk: false, reheat: 'none', tsa: 'solid', note: 'High sodium. One a day, not three.' } },

  { id: 'protein_bar', contains: ['dairy', 'nuts'], name: 'Protein bar (15 g protein or more, 10 g added sugar or less)', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['shelf','nocook','quick'], kcal: 220, protein: 20, carbs: 22, fat: 8, fiber: 6, sodiumMg: 200,
    serving: '1 bar', yieldServings: 1, prepMinutes: 0,
    ingredients: [ { item: 'Protein bars', qty: '1 per day', store: 'Costco: Quest, Barebells, RX, Kirkland; Walmart: Pure Protein', section: 'Pantry' } ],
    steps: ['Pick bars with 15 g protein or more and 10 g added sugar or less; many "protein" bars are candy bars with a label.'],
    storage: { keepCold: false, fridgeDays: 180, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'hummus_veg_cup', name: 'Hummus mini cup + vegetables', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['nocook','quick','highfiber','lowsodium'], kcal: 190, protein: 6, carbs: 20, fat: 10, fiber: 6, sodiumMg: 240,
    serving: '2 oz hummus cup, 1 cup carrots and pepper strips', yieldServings: 1, prepMinutes: 3,
    ingredients: [ { item: 'Hummus single cups (2 oz)', qty: '1', store: 'Costco: Sabra or Kirkland singles', section: 'Deli' }, { item: 'Carrots, bell pepper, snap peas', qty: '1 cup', section: 'Produce' } ],
    steps: ['Single cups stay under the 3.4 oz TSA limit; a tub does not.'],
    storage: { keepCold: true, fridgeDays: 5, freezerOk: false, reheat: 'none', tsa: 'gel-limit' } },

  { id: 'protein_shake', contains: ['dairy', 'powder'], name: 'Protein shake (powder + water)', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian'],
    tags: ['shelf','nocook','quick','lowsodium'], kcal: 120, protein: 24, carbs: 3, fat: 1, fiber: 0, sodiumMg: 130,
    serving: '1 scoop whey in 10 oz water', yieldServings: 1, prepMinutes: 1,
    ingredients: [ { item: 'Whey or plant protein powder', qty: '1 scoop per shake, pre-measured in a shaker or small bags', section: 'Pantry' }, { item: 'Shaker bottle', qty: '1', section: 'Supplies' } ],
    steps: ['Dry powder flies anywhere. Water after security. The fastest 24 g of protein in a 30-minute turn.'],
    storage: { keepCold: false, fridgeDays: 365, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'trail_mix_portion', contains: ['nuts'], name: 'Trail mix, 1/4 cup portion', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['shelf','nocook','quick'], kcal: 170, protein: 5, carbs: 15, fat: 11, fiber: 2, sodiumMg: 60,
    serving: '1/4 cup', yieldServings: 1, prepMinutes: 1,
    ingredients: [ { item: 'Trail mix or mixed nuts', qty: '1/4 cup per bag, portioned at home', store: 'Costco: Kirkland trail mix', section: 'Pantry' } ],
    steps: ['Portion at home. Bulk bags in the flight bag are the usual way this goes wrong.'],
    storage: { keepCold: false, fridgeDays: 60, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'roasted_edamame', name: 'Dry-roasted edamame', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['shelf','nocook','quick','highfiber'], kcal: 130, protein: 14, carbs: 10, fat: 4, fiber: 7, sodiumMg: 150,
    serving: '1/4 cup', yieldServings: 1, prepMinutes: 0,
    ingredients: [ { item: 'Dry-roasted edamame', qty: '1/4 cup portions', store: 'Costco: Seapoint Farms', section: 'Pantry' } ],
    steps: ['Shelf stable, crunchy, 14 g protein. Good replacement for chips.'],
    storage: { keepCold: false, fridgeDays: 90, freezerOk: false, reheat: 'none', tsa: 'solid' } },

  { id: 'banana_nut_butter', contains: ['nuts'], name: 'Banana + nut butter packet', meal: ['snack'], diet: ['omnivore','pescatarian','vegetarian','vegan'],
    tags: ['shelf','nocook','quick'], kcal: 295, protein: 8, carbs: 34, fat: 16, fiber: 5, sodiumMg: 70,
    serving: '1 banana, 1 packet (1.15 oz)', yieldServings: 1, prepMinutes: 0,
    ingredients: [ { item: 'Bananas', qty: '1', section: 'Produce' }, { item: 'Nut butter packets', qty: '1', section: 'Pantry' } ],
    steps: ['Pre-flight snack if report is too early for a real breakfast.'],
    storage: { keepCold: false, fridgeDays: 5, freezerOk: false, reheat: 'none', tsa: 'solid' } },
];

export const byId = (id: string) => LIBRARY.find(r => r.id === id) || null;

// Compact listing for the prompt: enough for the model to choose, nothing it
// has to repeat back.
// restrictions: halal, kosher, gluten-free, dairy-free, nut-free, low-sodium,
// low-carb (from the intake). proteinPowder false drops the powder items.
export function libraryForPrompt(diet: string, restrictions: string[] = [], proteinPowder = true) {
  const has = (r: Recipe, k: string) => (r.contains || []).includes(k as any);
  return LIBRARY.filter(r => r.diet.includes(diet as any))
    .filter(r => !(restrictions.includes('gluten-free') && has(r, 'gluten')))
    .filter(r => !(restrictions.includes('dairy-free') && has(r, 'dairy')))
    .filter(r => !(restrictions.includes('nut-free') && has(r, 'nuts')))
    .filter(r => !(restrictions.includes('kosher') && has(r, 'meatdairy')))
    .filter(r => !(restrictions.includes('low-sodium') && (r.sodiumMg || 0) > 600))
    .filter(r => !(restrictions.includes('low-carb') && r.carbs > 45))
    .filter(r => proteinPowder || !has(r, 'powder'))
    .map(r => ({
    id: r.id, name: r.name, meal: r.meal, tags: r.tags,
    kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat,
    keepCold: r.storage.keepCold, fridgeDays: r.storage.fridgeDays, freezerOk: r.storage.freezerOk,
    reheat: r.storage.reheat, tsa: r.storage.tsa, hotelNeeds: r.hotelNeeds || [],
  }));
}

// What a typical US hotel breakfast bar puts out (limited-service hotels:
// Hampton, Holiday Inn Express, Fairfield, Courtyard-style buffets). Per
// portion, approximate, USDA FoodData Central reference values. The planner
// builds hotel breakfast slots from this list so the member gets a plate,
// not "eat something at the hotel".
export type BarItem = { item: string; portion: string; kcal: number; protein: number; carbs: number; fat: number; sodiumMg?: number; note?: string; diet: ('omnivore' | 'pescatarian' | 'vegetarian' | 'vegan')[]; contains?: ('dairy' | 'gluten' | 'nuts' | 'pork')[] };
export const HOTEL_BREAKFAST: BarItem[] = [
  { item: 'Scrambled eggs (usually liquid or powdered egg)', portion: '1 cup (2 spoonfuls)', kcal: 300, protein: 20, carbs: 4, fat: 22, sodiumMg: 500, note: 'Protein is real even when the eggs are powdered; the salt is the issue. The best protein on the bar.', diet: ['omnivore','pescatarian','vegetarian'] },
  { item: 'Hard-boiled egg', portion: '1 egg', kcal: 78, protein: 6, carbs: 1, fat: 5, sodiumMg: 60, note: 'Take two for the bag: they keep until lunch.', diet: ['omnivore','pescatarian','vegetarian'] },
  { item: 'Bacon', portion: '2 slices', kcal: 90, protein: 6, carbs: 0, fat: 7, sodiumMg: 370, note: 'Two slices, not six; the sodium adds up fast.', diet: ['omnivore'], contains: ['pork'] },
  { item: 'Pork sausage links', portion: '2 links', kcal: 180, protein: 8, carbs: 1, fat: 16, sodiumMg: 420, diet: ['omnivore'], contains: ['pork'] },
  { item: 'Turkey sausage links', portion: '2 links', kcal: 130, protein: 9, carbs: 1, fat: 10, sodiumMg: 380, diet: ['omnivore'] },
  { item: 'Greek yogurt, plain', portion: '5.3 oz cup', kcal: 90, protein: 16, carbs: 6, fat: 0, sodiumMg: 60, note: 'Second-best protein on the bar. Flavored Greek is about 130 kcal with 12 g protein and 15 g sugar.', diet: ['omnivore','pescatarian','vegetarian'], contains: ['dairy'] },
  { item: 'Regular flavored yogurt', portion: '6 oz cup', kcal: 150, protein: 6, carbs: 26, fat: 2, sodiumMg: 90, note: 'Mostly sugar; pick Greek when it is there.', diet: ['omnivore','pescatarian','vegetarian'], contains: ['dairy'] },
  { item: 'Cottage cheese', portion: '1/2 cup', kcal: 90, protein: 12, carbs: 4, fat: 3, sodiumMg: 350, diet: ['omnivore','pescatarian','vegetarian'], contains: ['dairy'] },
  { item: 'Oatmeal, plain', portion: '1 cup cooked', kcal: 160, protein: 6, carbs: 27, fat: 3, sodiumMg: 10, note: 'Add nuts or a scoop of your own protein powder; skip the brown sugar packets.', diet: ['omnivore','pescatarian','vegetarian','vegan'], contains: ['gluten'] },
  { item: 'Mixed fruit (melon, pineapple, grapes)', portion: '1 cup', kcal: 80, protein: 1, carbs: 20, fat: 0, sodiumMg: 10, diet: ['omnivore','pescatarian','vegetarian','vegan'] },
  { item: 'Banana or apple', portion: '1', kcal: 100, protein: 1, carbs: 26, fat: 0, sodiumMg: 1, note: 'Take one for the bag.', diet: ['omnivore','pescatarian','vegetarian','vegan'] },
  { item: 'Whole wheat toast', portion: '1 slice', kcal: 80, protein: 4, carbs: 14, fat: 1, sodiumMg: 140, diet: ['omnivore','pescatarian','vegetarian','vegan'], contains: ['gluten'] },
  { item: 'Peanut butter packet', portion: '1 tbsp', kcal: 95, protein: 4, carbs: 3, fat: 8, sodiumMg: 70, diet: ['omnivore','pescatarian','vegetarian','vegan'], contains: ['nuts'] },
  { item: 'Make-your-own waffle', portion: '1 Belgian waffle', kcal: 400, protein: 7, carbs: 55, fat: 16, sodiumMg: 600, note: 'With 2 tbsp syrup add 100 kcal and 26 g sugar: a 500-kcal, 7 g protein breakfast. A treat on a day off, not a duty-day base.', diet: ['omnivore','pescatarian','vegetarian'], contains: ['gluten','dairy'] },
  { item: 'Bagel with cream cheese', portion: '1 bagel + 1 tbsp', kcal: 330, protein: 12, carbs: 57, fat: 7, sodiumMg: 550, diet: ['omnivore','pescatarian','vegetarian'], contains: ['gluten','dairy'] },
  { item: 'Biscuit and sausage gravy', portion: '1 biscuit, 1/2 cup gravy', kcal: 450, protein: 9, carbs: 45, fat: 26, sodiumMg: 1100, note: 'Half the day\'s sodium in one plate.', diet: ['omnivore'], contains: ['gluten','dairy','pork'] },
  { item: 'Pastry or muffin', portion: '1', kcal: 400, protein: 5, carbs: 55, fat: 18, sodiumMg: 350, note: 'Skip; it is a dessert.', diet: ['omnivore','pescatarian','vegetarian'], contains: ['gluten','dairy'] },
  { item: 'Cold cereal with 2% milk', portion: '1 cup + 1/2 cup', kcal: 170, protein: 6, carbs: 30, fat: 3, sodiumMg: 200, diet: ['omnivore','pescatarian','vegetarian'], contains: ['gluten','dairy'] },
  { item: 'Orange juice', portion: '8 oz', kcal: 110, protein: 2, carbs: 26, fat: 0, sodiumMg: 2, note: 'Liquid sugar; water or black coffee instead.', diet: ['omnivore','pescatarian','vegetarian','vegan'] },
  { item: 'Coffee, black', portion: '12 oz', kcal: 5, protein: 0, carbs: 0, fat: 0, sodiumMg: 5, note: 'Fine before a flight; none within 3 to 4 hours of planned sleep (FAA).', diet: ['omnivore','pescatarian','vegetarian','vegan'] },
];
export function hotelBarForPrompt(diet: string, restrictions: string[] = []) {
  const has = (b: BarItem, k: string) => (b.contains || []).includes(k as any);
  return HOTEL_BREAKFAST.filter(b => b.diet.includes(diet as any))
    .filter(b => !((restrictions.includes('halal') || restrictions.includes('kosher')) && has(b, 'pork')))
    .filter(b => !(restrictions.includes('gluten-free') && has(b, 'gluten')))
    .filter(b => !(restrictions.includes('dairy-free') && has(b, 'dairy')))
    .filter(b => !(restrictions.includes('nut-free') && has(b, 'nuts')));
}

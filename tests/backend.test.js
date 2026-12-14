const { makeEnv } = require('./gas-fake');
const assert = require('assert');
const env = makeEnv(process.argv[2] || require('path').join(__dirname, '../apps-script/Code.gs'));
const k = env.passcode;
const call = (o) => env.post(JSON.stringify({ key: k, ...o }));
assert.equal(env.post(JSON.stringify({ key: 'nope', action: 'day' })).ok, false);
// Mon 2026-12-14 weekday, Sat 2026-12-19 weekend
let r = call({ action: 'day', date: '2026-12-14' });
assert.ok(r.ok, r.error); assert.equal(r.targets.kcal, 1790); assert.equal(r.targets.carbs_g, 165);
assert.equal(r.week.start, '2026-12-14'); assert.equal(r.week.end, '2026-12-20'); assert.equal(r.week.budget, 14350);
r = call({ action: 'day', date: '2026-12-19' }); assert.equal(r.targets.kcal, 2700); assert.equal(r.targets.carbs_g, null);
r = call({ action: 'addEntry', entry: { date: '2026-12-14', meal: 'lunch', food_name: 'Oat bar', source: 'barcode', kcal: 200, carbs_g: 30, protein_g: 5, fat_g: 7, food: { barcode: '5000000000001', name: 'Oat bar', kcal_100g: 400 } } });
assert.ok(r.ok, r.error);
call({ action: 'addEntry', entry: { date: '2026-12-14', meal: 'dinner', food_name: 'Chicken', kcal: 300, protein_g: 50 } });
call({ action: 'addEntry', entry: { date: '2026-12-16', food_name: 'Wed thing', kcal: 1000 } });
call({ action: 'addEntry', entry: { date: '2026-12-21', food_name: 'Next week', kcal: 999 } });
r = call({ action: 'day', date: '2026-12-14' });
assert.equal(r.entries.length, 2); assert.equal(r.totals.kcal, 500); assert.equal(r.totals.protein_g, 55); assert.equal(r.week.used, 1500);
call({ action: 'addEntry', entry: { date: '2026-12-15', food_name: 'Oat bar', kcal: 200, food: { barcode: '5000000000001', name: 'Oat bar', kcal_100g: 400 } } });
r = call({ action: 'foods' }); assert.equal(r.foods.length, 1); assert.equal(r.foods[0].times_logged, 2);
const id = call({ action: 'day', date: '2026-12-14' }).entries[0].entry_id;
assert.ok(call({ action: 'deleteEntry', entry_id: id }).ok);
assert.equal(call({ action: 'day', date: '2026-12-14' }).entries.length, 1);
assert.ok(call({ action: 'addWeight', date: '2026-12-14', kg: 77.2 }).ok);
assert.ok(call({ action: 'addWeight', date: '2026-12-14', kg: 76.9 }).ok);
assert.ok(call({ action: 'addWeight', date: '2026-12-13', kg: 77.5 }).ok);
r = call({ action: 'day', date: '2026-12-14' });
assert.deepEqual(r.weights.map((w) => w.kg), [77.5, 76.9]);
assert.equal(call({ action: 'addWeight', kg: 5 }).ok, false);
r = call({ action: 'status' }); assert.ok(r.ok && typeof r.entries === 'number');
assert.equal(call({ action: 'bogus' }).ok, false);
assert.ok(env.sheets.Daily.formula.includes('QUERY'));
console.log('backend: all checks passed');

// Sheets may store dates as real Date values; reads must still match by day.
{
  const env2 = makeEnv(process.argv[2] || require('path').join(__dirname, '../apps-script/Code.gs'));
  const c2 = (o) => env2.post(JSON.stringify({ key: env2.passcode, ...o }));
  c2({ action: 'addEntry', entry: { date: '2026-12-14', food_name: 'Eggs', kcal: 150 } });
  c2({ action: 'addWeight', date: '2026-12-14', kg: 77 });
  env2.sheets.Entries.data[1][1] = new Date('2026-12-14T00:00:00Z');
  env2.sheets.Entries.data[1][2] = new Date('1899-12-30T15:50:00Z');
  env2.sheets.Weight.data[1][0] = new Date('2026-12-14T00:00:00Z');
  const d = c2({ action: 'day', date: '2026-12-14' });
  assert.equal(d.entries.length, 1); assert.equal(d.totals.kcal, 150); assert.equal(d.weights.length, 1);
  assert.ok(c2({ action: 'deleteEntry', entry_id: d.entries[0].entry_id }).ok);
  console.log('backend: date-value checks passed');
}

// Phase 2: Claude text, editing, streaks, summary.
{
  const env3 = makeEnv(process.argv[2] || require('path').join(__dirname, '../apps-script/Code.gs'));
  const c3 = (o) => env3.post(JSON.stringify({ key: env3.passcode, ...o }));
  const claude = [
    'Here is my estimate:',
    '- **Grilled chicken breast** | 320 kcal | carbs 0 g | protein 58 g | fat 8 g | range 260-380 | confidence medium',
    '2. Chips | ~410 kcal | carbs 52g | protein 5g | fat 20g | range 330–500 | confidence low',
    'Food | kcal | carbs | protein | fat',
    'Total: about 730 kcal',
  ].join('\n');
  let p = c3({ action: 'parseText', text: claude });
  assert.equal(p.items.length, 2, JSON.stringify(p));
  assert.deepEqual(p.items[0], { food_name: 'Grilled chicken breast', kcal: 320, carbs_g: 0, protein_g: 58, fat_g: 8, kcal_low: 260, kcal_high: 380, confidence: 'medium' });
  assert.equal(p.items[1].food_name, 'Chips'); assert.equal(p.items[1].kcal, 410); assert.equal(p.items[1].kcal_high, 500); assert.equal(p.items[1].confidence, 'low');
  const today = env3.ctx.today_();
  const l = c3({ action: 'logText', text: claude, meal: 'dinner' });
  assert.ok(l.ok, l.error); assert.ok(/Logged 2 items, 730 kcal/.test(l.message), l.message);
  assert.equal(c3({ action: 'logText', text: 'hello' }).ok, false);
  let d = c3({ action: 'day', date: today });
  assert.equal(d.entries.length, 2); assert.equal(d.entries[0].meal, 'dinner');
  assert.ok(c3({ action: 'updateEntry', entry_id: d.entries[1].entry_id, entry: { kcal: 300, food_name: 'Half chips' } }).ok);
  d = c3({ action: 'day', date: today });
  assert.equal(d.totals.kcal, 620); assert.equal(d.entries[1].food_name, 'Half chips'); assert.equal(d.entries[1].protein_g, 5);
  // streaks: today has 2 entries, protein 63 < 160
  assert.equal(d.streaks.logging, 1); assert.equal(d.streaks.protein, 0);
  const prev = (n) => { const x = new Date(today + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
  for (const n of [1, 2]) { c3({ action: 'addEntry', entry: { date: prev(n), food_name: 'a', kcal: 100, protein_g: 170 } }); c3({ action: 'addEntry', entry: { date: prev(n), food_name: 'b', kcal: 100 } }); }
  d = c3({ action: 'day', date: today });
  assert.equal(d.streaks.logging, 3); assert.equal(d.streaks.protein, 2);
  const s = c3({ action: 'summary' });
  assert.ok(s.ok && /Today: 620 of \d+ kcal/.test(s.text) && /Streaks: 3 days logging, 2 days hitting protein/.test(s.text), s.text);
  console.log('backend: phase 2 checks passed');
}

// Forgiving field names from Shortcuts.
{
  const env4 = makeEnv(process.argv[2] || require('path').join(__dirname, '../apps-script/Code.gs'));
  const line = 'Banana | 105 kcal | carbs 27 g | protein 1 g | fat 0 g | range 90-120 | confidence high';
  let r = env4.post(JSON.stringify({ ' Key': env4.passcode + ' ', 'Action ': 'logtext', Text: line }));
  assert.ok(r.ok, JSON.stringify(r));
  r = env4.post(JSON.stringify({ key: env4.passcode, text: line }));
  assert.ok(r.ok, 'text alone means logText');
  r = env4.post(JSON.stringify({ key: env4.passcode, actoin: 'x' }));
  assert.ok(!r.ok && /Fields received: key, actoin/.test(r.error) && /^Error:/.test(r.message), JSON.stringify(r));
  console.log('backend: forgiving-field checks passed');
}

// Saved meals.
{
  const env5 = makeEnv(process.argv[2] || require('path').join(__dirname, '../apps-script/Code.gs'));
  delete env5.sheets.Meals; // sheets set up before Meals existed must still work
  const c5 = (o) => env5.post(JSON.stringify({ key: env5.passcode, ...o }));
  const today = env5.ctx.today_();
  const lunch = [
    { food_name: 'Chicken wrap', amount: '1', kcal: 450, carbs_g: 40, protein_g: 35, fat_g: 15 },
    { food_name: 'Protein yoghurt', kcal: 140, carbs_g: 12, protein_g: 20, fat_g: 1, entry_id: 'x', confidence: '' },
  ];
  let r = c5({ action: 'saveMeal', name: 'Usual lunch', items: lunch });
  assert.ok(r.ok, r.error); assert.equal(r.replaced, false);
  assert.equal(c5({ action: 'saveMeal', name: 'usual  lunch', items: lunch }).replaced, true);
  assert.equal(c5({ action: 'saveMeal', name: '', items: lunch }).ok, false);
  r = c5({ action: 'meals' });
  assert.equal(r.meals.length, 1); assert.equal(r.meals[0].kcal, 590); assert.ok(!('entry_id' in r.meals[0].items[1]));
  r = c5({ action: 'logMeal', meal_id: r.meals[0].meal_id, meal: 'lunch', date: today });
  assert.ok(r.ok, r.error);
  let d = c5({ action: 'day', date: today });
  assert.equal(d.totals.kcal, 590); assert.equal(d.entries[0].meal, 'lunch');
  // Log food Shortcut: "usual lunch plus a flat white" -> saved meal + Claude's coffee, Claude's lunch guess dropped
  const claude = 'Usual lunch | 600 kcal | carbs 50 g | protein 30 g | fat 20 g | range 400-800 | confidence low\nFlat white | 110 kcal | carbs 9 g | protein 6 g | fat 6 g | range 90-130 | confidence high';
  r = c5({ action: 'logText', input: 'My usual lunch plus a flat white', text: claude });
  assert.ok(r.ok, r.error); assert.ok(/Logged 3 items, 700 kcal/.test(r.message), r.message);
  // No saved-meal words: Claude's lines are logged as before
  r = c5({ action: 'logText', input: 'a banana', text: 'Banana | 105 kcal | carbs 27 g | protein 1 g | fat 0 g' });
  assert.ok(/Logged 1 item, 105 kcal/.test(r.message), r.message);
  d = c5({ action: 'day', date: today });
  assert.equal(d.totals.kcal, 590 + 700 + 105);
  assert.equal(c5({ action: 'meals' }).meals[0].times_logged === undefined, true);
  const id = c5({ action: 'meals' }).meals[0].meal_id;
  assert.ok(c5({ action: 'deleteMeal', meal_id: id }).ok);
  assert.equal(c5({ action: 'meals' }).meals.length, 0);
  console.log('backend: saved-meal checks passed');
}

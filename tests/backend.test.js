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

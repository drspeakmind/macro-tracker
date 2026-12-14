/**
 * Macro tracker backend. Paste this into Extensions > Apps Script in your tracker Google Sheet,
 * run Tracker > Set up once, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). The app talks to the web app URL with your passcode.
 */

const TZ = 'Europe/London';

const TABS = {
  Entries: ['entry_id', 'date', 'time', 'meal', 'food_name', 'source', 'amount', 'kcal', 'carbs_g', 'protein_g',
    'fat_g', 'fibre_g', 'sugar_g', 'confidence', 'kcal_low', 'kcal_high', 'photo_link', 'notes'],
  Weight: ['date', 'time', 'weight_kg', 'notes'],
  Foods: ['food_id', 'barcode', 'name', 'brand', 'serving_g', 'kcal_100g', 'carbs_100g', 'protein_100g', 'fat_100g',
    'fibre_100g', 'sugar_100g', 'times_logged', 'last_used'],
  Settings: ['key', 'value', 'notes'],
};

const DEFAULT_SETTINGS = [
  ['kcal_weekday', 1790, 'Mon to Fri calories'],
  ['kcal_weekend', 2700, 'Sat and Sun calories'],
  ['protein_g', 160, 'every day'],
  ['carbs_g_weekday', 165, 'Mon to Fri; weekends have no carb target'],
  ['fat_g_weekday', 55, 'Mon to Fri; weekends have no fat target'],
  ['fibre_g', 30, 'every day'],
  ['weight_goal_kg', 70, 'long-term goal'],
];

// ---------- menu and setup ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Tracker').addItem('Set up / show passcode', 'setup').addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(TABS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  // Dates are stored as plain text (yyyy-mm-dd) so they never shift with time zones.
  ss.getSheetByName('Entries').getRange('B:C').setNumberFormat('@');
  ss.getSheetByName('Weight').getRange('A:B').setNumberFormat('@');
  ss.getSheetByName('Foods').getRange('B:B').setNumberFormat('@');

  const settings = ss.getSheetByName('Settings');
  if (settings.getLastRow() < 2) {
    settings.getRange(2, 1, DEFAULT_SETTINGS.length, 3).setValues(DEFAULT_SETTINGS);
  }

  let daily = ss.getSheetByName('Daily');
  if (!daily) daily = ss.insertSheet('Daily');
  daily.getRange('A1').setFormula(
    '=QUERY(Entries!B:L, "select B, sum(H), sum(I), sum(J), sum(K), sum(L), count(H) ' +
    'where B is not null group by B order by B desc ' +
    'label B \'date\', sum(H) \'kcal\', sum(I) \'carbs_g\', sum(J) \'protein_g\', sum(K) \'fat_g\', ' +
    'sum(L) \'fibre_g\', count(H) \'entries\'", 1)');

  const props = PropertiesService.getScriptProperties();
  let passcode = props.getProperty('PASSCODE');
  if (!passcode) {
    passcode = Utilities.getUuid().replace(/-/g, '').slice(0, 20);
    props.setProperty('PASSCODE', passcode);
  }
  const msg = 'Tracker is set up.\n\nYour passcode: ' + passcode +
    '\n\nNext: Deploy > New deployment > Web app (Execute as Me, access Anyone), ' +
    'then enter the web app URL and this passcode in the app\'s Settings.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

// ---------- HTTP entry points ----------

function doGet(e) { return handle_(e.parameter || {}); }

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad JSON' }); }
  return handle_(body);
}

function handle_(req) {
  try {
    const passcode = PropertiesService.getScriptProperties().getProperty('PASSCODE');
    if (!passcode || req.key !== passcode) return json_({ ok: false, error: 'Wrong passcode' });
    const actions = {
      day: day_, addEntry: addEntry_, deleteEntry: deleteEntry_, addWeight: addWeight_,
      foods: foods_, status: status_,
    };
    const fn = actions[req.action];
    if (!fn) return json_({ ok: false, error: 'Unknown action: ' + req.action });
    return json_(Object.assign({ ok: true }, fn(req)));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- helpers ----------

function sheet_(name) { return SpreadsheetApp.getActive().getSheetByName(name); }

function rows_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  const header = values.shift();
  return values.map(function (r, i) {
    const o = { _row: i + 2 };
    header.forEach(function (h, j) { o[h] = cell_(h, r[j]); });
    return o;
  });
}

// Sheets can turn typed dates and times into real date values; turn them back into text.
function cell_(header, v) {
  if (Object.prototype.toString.call(v) !== '[object Date]') return v;
  if (header === 'time') return Utilities.formatDate(v, TZ, 'HH:mm');
  return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
}

function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'HH:mm'); }
function num_(v) { const n = Number(v); return isFinite(n) ? n : 0; }
function round1_(n) { return Math.round(n * 10) / 10; }

function settings_() {
  const s = {};
  rows_('Settings').forEach(function (r) { if (r.key) s[r.key] = r.value; });
  return s;
}

function isWeekend_(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  return d === 0 || d === 6;
}

function targetsFor_(dateStr, s) {
  const weekend = isWeekend_(dateStr);
  return {
    weekend: weekend,
    kcal: num_(weekend ? s.kcal_weekend : s.kcal_weekday),
    protein_g: num_(s.protein_g),
    carbs_g: weekend ? null : num_(s.carbs_g_weekday),
    fat_g: weekend ? null : num_(s.fat_g_weekday),
    fibre_g: num_(s.fibre_g),
  };
}

// Monday..Sunday dates for the week containing dateStr.
function weekDates_(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
  const out = [];
  for (let i = 0; i < 7; i++) {
    const x = new Date(d.getTime() + (i - offset) * 864e5);
    out.push(Utilities.formatDate(x, 'UTC', 'yyyy-MM-dd'));
  }
  return out;
}

function totals_(entries) {
  const t = { kcal: 0, carbs_g: 0, protein_g: 0, fat_g: 0, fibre_g: 0 };
  entries.forEach(function (e) { Object.keys(t).forEach(function (k) { t[k] += num_(e[k]); }); });
  Object.keys(t).forEach(function (k) { t[k] = round1_(t[k]); });
  return t;
}

// ---------- actions ----------

function day_(req) {
  const date = req.date || today_();
  const s = settings_();
  const all = rows_('Entries');
  const entries = all.filter(function (e) { return String(e.date) === date; }).map(function (e) {
    return {
      entry_id: e.entry_id, time: e.time, meal: e.meal, food_name: e.food_name, source: e.source, amount: e.amount,
      kcal: num_(e.kcal), carbs_g: num_(e.carbs_g), protein_g: num_(e.protein_g), fat_g: num_(e.fat_g),
      fibre_g: num_(e.fibre_g), confidence: e.confidence,
    };
  });

  const week = weekDates_(date);
  const weekBudget = week.reduce(function (sum, d) { return sum + targetsFor_(d, s).kcal; }, 0);
  const weekUsed = all.filter(function (e) { return week.indexOf(String(e.date)) >= 0; })
    .reduce(function (sum, e) { return sum + num_(e.kcal); }, 0);

  const weights = rows_('Weight').filter(function (w) { return w.date; })
    .map(function (w) { return { date: String(w.date), kg: num_(w.weight_kg) }; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
    .slice(-90);

  return {
    date: date,
    targets: targetsFor_(date, s),
    totals: totals_(entries),
    entries: entries,
    week: { start: week[0], end: week[6], budget: weekBudget, used: Math.round(weekUsed) },
    weights: weights,
    goal_kg: num_(s.weight_goal_kg),
  };
}

function addEntry_(req) {
  const e = req.entry || {};
  if (!e.food_name) throw new Error('food_name is required');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const id = Utilities.getUuid().slice(0, 8);
    const row = TABS.Entries.map(function (h) {
      if (h === 'entry_id') return id;
      if (h === 'date') return e.date || today_();
      if (h === 'time') return e.time || now_();
      const v = e[h];
      return v === undefined || v === null ? '' : v;
    });
    sheet_('Entries').appendRow(row);
    if (e.food) saveFood_(e.food);
    return { entry_id: id };
  } finally {
    lock.releaseLock();
  }
}

function deleteEntry_(req) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hit = rows_('Entries').filter(function (e) { return e.entry_id === req.entry_id; })[0];
    if (!hit) throw new Error('Entry not found');
    sheet_('Entries').deleteRow(hit._row);
    return {};
  } finally {
    lock.releaseLock();
  }
}

function addWeight_(req) {
  const kg = num_(req.kg);
  if (kg < 30 || kg > 300) throw new Error('Weight looks wrong: ' + req.kg);
  const date = req.date || today_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = sheet_('Weight');
    const hit = rows_('Weight').filter(function (w) { return String(w.date) === date; })[0];
    const row = [date, now_(), kg, req.notes || ''];
    if (hit) sh.getRange(hit._row, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    return {};
  } finally {
    lock.releaseLock();
  }
}

// Saves or updates a food (by barcode, else by name) and bumps its use count.
function saveFood_(f) {
  const sh = sheet_('Foods');
  const all = rows_('Foods');
  const hit = all.filter(function (x) {
    return (f.barcode && String(x.barcode) === String(f.barcode)) ||
      (!f.barcode && x.name && String(x.name).toLowerCase() === String(f.name || '').toLowerCase());
  })[0];
  const times = hit ? num_(hit.times_logged) + 1 : 1;
  const row = TABS.Foods.map(function (h) {
    if (h === 'food_id') return hit ? hit.food_id : Utilities.getUuid().slice(0, 8);
    if (h === 'times_logged') return times;
    if (h === 'last_used') return today_();
    const v = f[h];
    return v === undefined || v === null ? '' : v;
  });
  if (hit) sh.getRange(hit._row, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

function foods_() {
  const foods = rows_('Foods').filter(function (f) { return f.name; })
    .sort(function (a, b) { return num_(b.times_logged) - num_(a.times_logged); })
    .slice(0, 50)
    .map(function (f) {
      const o = {};
      TABS.Foods.forEach(function (h) { o[h] = f[h]; });
      return o;
    });
  return { foods: foods };
}

// Small summary for the reminder Shortcuts.
function status_() {
  const date = today_();
  const entries = rows_('Entries').filter(function (e) { return String(e.date) === date; });
  const weighed = rows_('Weight').some(function (w) { return String(w.date) === date; });
  const t = totals_(entries);
  const target = targetsFor_(date, settings_());
  return {
    date: date, entries: entries.length, weighed: weighed,
    kcal_left: Math.round(target.kcal - t.kcal), protein_left: Math.round(target.protein_g - t.protein_g),
  };
}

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
  Meals: ['meal_id', 'name', 'items_json', 'times_logged', 'last_used'],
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

function handle_(raw) {
  try {
    // Shortcuts and phone keyboards can add capitals or stray spaces; tidy field names and text values.
    const req = {};
    Object.keys(raw || {}).forEach(function (k) {
      const v = raw[k];
      req[String(k).trim().toLowerCase()] = typeof v === 'string' ? v.trim() : v;
    });
    const passcode = PropertiesService.getScriptProperties().getProperty('PASSCODE');
    if (!passcode || req.key !== passcode) return json_({ ok: false, error: 'Wrong passcode' });
    if (!req.action && req.text) req.action = 'logText';
    const actions = {
      day: day_, addEntry: addEntry_, updateEntry: updateEntry_, deleteEntry: deleteEntry_, addWeight: addWeight_,
      foods: foods_, status: status_, summary: summary_, parseText: parseText_, logText: logText_,
      meals: meals_, saveMeal: saveMeal_, logMeal: logMeal_, deleteMeal: deleteMeal_,
    };
    const name = Object.keys(actions).filter(function (a) { return a.toLowerCase() === String(req.action || '').toLowerCase(); })[0];
    const fn = actions[name];
    if (!fn) {
      return json_({ ok: false, error: 'Unknown action: ' + req.action + '. Fields received: ' + Object.keys(raw || {}).join(', ') });
    }
    return json_(Object.assign({ ok: true }, fn(req)));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(obj) {
  // Shortcuts show the "message" field, so errors carry one too.
  if (obj.ok === false && !obj.message) obj.message = 'Error: ' + obj.error;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- helpers ----------

// Creates a tab on first use, so sheets set up before a tab existed keep working.
function sheet_(name) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh && TABS[name]) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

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
    streaks: streaks_(all, s),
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

// ---------- Phase 2: editing, streaks, Claude text, summary ----------

function updateEntry_(req) {
  const e = req.entry || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hit = rows_('Entries').filter(function (x) { return x.entry_id === req.entry_id; })[0];
    if (!hit) throw new Error('Entry not found');
    const row = TABS.Entries.map(function (h) {
      if (h === 'entry_id') return hit.entry_id;
      const v = e[h] !== undefined ? e[h] : hit[h];
      return v === undefined || v === null ? '' : v;
    });
    sheet_('Entries').getRange(hit._row, 1, 1, row.length).setValues([row]);
    return {};
  } finally {
    lock.releaseLock();
  }
}

// Days in a row (ending today, or yesterday if today has no entries yet) with at least two entries,
// and days in a row hitting the protein target.
function streaks_(all, s) {
  const byDate = {};
  all.forEach(function (e) {
    const d = String(e.date);
    if (!byDate[d]) byDate[d] = { n: 0, protein: 0 };
    byDate[d].n += 1;
    byDate[d].protein += num_(e.protein_g);
  });
  const today = today_();
  const prev = function (d) { return Utilities.formatDate(new Date(new Date(d + 'T12:00:00Z').getTime() - 864e5), 'UTC', 'yyyy-MM-dd'); };
  const count = function (ok) {
    let d = ok(today) ? today : prev(today), n = 0;
    while (ok(d) && n < 3650) { n++; d = prev(d); }
    return n;
  };
  return {
    logging: count(function (d) { return byDate[d] && byDate[d].n >= 2; }),
    protein: count(function (d) { return byDate[d] && byDate[d].protein >= targetsFor_(d, s).protein_g; }),
  };
}

// Reads Claude's reply, one food per line, in the format asked for by the Shortcuts:
//   Grilled chicken breast | 320 kcal | carbs 0 g | protein 58 g | fat 8 g | range 260-380 | confidence medium
// It is forgiving about bullets, spacing and units.
function parseFoodText_(text) {
  const items = [];
  String(text || '').split(/\r?\n/).forEach(function (line) {
    if (line.indexOf('|') < 0 || !/kcal/i.test(line)) return;
    const parts = line.split('|').map(function (p) { return p.trim(); });
    const name = parts[0].replace(/^[\s\-*•\d.)]+/, '').replace(/\*\*/g, '').trim();
    if (!name || /^item|^food$/i.test(name)) return;
    const find = function (re) {
      for (let i = 1; i < parts.length; i++) { const m = parts[i].match(re); if (m) return m; }
      return null;
    };
    const n = function (m, i) { return m ? Number(m[i || 1]) : 0; };
    const kcal = find(/^~?\s*(\d+(?:\.\d+)?)\s*kcal/i);
    if (!kcal) return;
    const range = find(/range\D*(\d+)\s*[-–to]+\s*(\d+)/i);
    const conf = find(/confidence\W*(high|medium|low)/i);
    items.push({
      food_name: name,
      kcal: Math.round(n(kcal)),
      carbs_g: round1_(n(find(/carb\w*\D*(\d+(?:\.\d+)?)/i))),
      protein_g: round1_(n(find(/protein\D*(\d+(?:\.\d+)?)/i))),
      fat_g: round1_(n(find(/fat\D*(\d+(?:\.\d+)?)/i))),
      kcal_low: range ? Number(range[1]) : '',
      kcal_high: range ? Number(range[2]) : '',
      confidence: conf ? conf[1].toLowerCase() : '',
    });
  });
  return items;
}

function parseText_(req) {
  return { items: parseFoodText_(req.text) };
}

function logText_(req) {
  let items = parseFoodText_(req.text);
  const meal = req.meal || defaultMeal_();
  const date = req.date || today_();
  // If what Neil said names a saved meal ("usual lunch"), log its exact items and drop Claude's guess for it.
  const saved = matchMeal_(req.input);
  let fromMeal = [];
  if (saved) {
    const words = norm_(saved.name).split(' ').filter(function (w) { return w.length > 2; });
    items = items.filter(function (it) {
      const n = norm_(it.food_name);
      return !(n.indexOf(norm_(saved.name)) >= 0 || words.every(function (w) { return n.indexOf(w) >= 0; }) || /\busual\b/.test(n));
    });
    fromMeal = logMeal_({ meal_id: saved.meal_id, meal: meal, date: date }).items;
  }
  if (!items.length && !fromMeal.length) throw new Error('No foods found in the text. Each line needs a name, a | and kcal.');
  items.forEach(function (it) {
    addEntry_({ entry: Object.assign({}, it, { date: date, meal: meal, source: req.source || 'claude' }) });
  });
  items = fromMeal.concat(items);
  const kcal = items.reduce(function (s, it) { return s + num_(it.kcal); }, 0);
  const st = status_();
  return {
    items: items,
    message: 'Logged ' + items.length + (items.length === 1 ? ' item, ' : ' items, ') + kcal + ' kcal. ' +
      st.kcal_left + ' kcal and ' + st.protein_left + ' g protein left today.',
  };
}

function defaultMeal_() {
  const h = Number(Utilities.formatDate(new Date(), TZ, 'H'));
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner';
}

// Plain-text numbers for the "How am I doing?" Shortcut to hand to Claude.
function summary_() {
  const d = day_({ date: today_() });
  const t = d.totals, g = d.targets, w = d.week;
  const lines = [];
  lines.push('Date: ' + d.date + (g.weekend ? ' (weekend)' : ' (weekday)'));
  lines.push('Today: ' + Math.round(t.kcal) + ' of ' + g.kcal + ' kcal, ' + t.protein_g + ' of ' + g.protein_g + ' g protein, ' +
    t.carbs_g + ' g carbs' + (g.carbs_g ? ' (target ' + g.carbs_g + ')' : '') + ', ' +
    t.fat_g + ' g fat' + (g.fat_g ? ' (target ' + g.fat_g + ')' : '') + ', ' + d.entries.length + ' entries.');
  lines.push('Logged today: ' + (d.entries.map(function (e) { return e.food_name + ' ' + Math.round(e.kcal) + ' kcal'; }).join('; ') || 'nothing yet'));
  const daysLeft = 7 - (w.start ? Math.round((new Date(d.date + 'T12:00:00Z') - new Date(w.start + 'T12:00:00Z')) / 864e5) : 0);
  lines.push('This week (Mon to Sun): ' + w.used + ' of ' + w.budget + ' kcal used, ' + (w.budget - w.used) +
    ' left across ' + daysLeft + ' days including today.');
  const ws = d.weights;
  if (ws.length) {
    const last7 = ws.slice(-7), avg = last7.reduce(function (s, x) { return s + x.kg; }, 0) / last7.length;
    lines.push('Weight: latest ' + ws[ws.length - 1].kg + ' kg on ' + ws[ws.length - 1].date + ', recent average ' +
      round1_(avg) + ' kg, goal ' + d.goal_kg + ' kg.');
  }
  lines.push('Streaks: ' + d.streaks.logging + ' days logging, ' + d.streaks.protein + ' days hitting protein.');
  return { text: lines.join('\n') };
}

// ---------- saved meals ----------

function norm_(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

function mealRows_() {
  return rows_('Meals').filter(function (m) { return m.name; }).map(function (m) {
    let items = [];
    try { items = JSON.parse(m.items_json || '[]'); } catch (e) { items = []; }
    return { _row: m._row, meal_id: m.meal_id, name: String(m.name), items: items, times_logged: num_(m.times_logged), last_used: m.last_used };
  });
}

// Longest saved meal name contained in the text wins ("usual lunch" beats "lunch").
function matchMeal_(text) {
  const t = ' ' + norm_(text) + ' ';
  if (!text) return null;
  return mealRows_().filter(function (m) { return t.indexOf(' ' + norm_(m.name) + ' ') >= 0; })
    .sort(function (a, b) { return b.name.length - a.name.length; })[0] || null;
}

function meals_() {
  const meals = mealRows_().sort(function (a, b) { return b.times_logged - a.times_logged; }).map(function (m) {
    const kcal = m.items.reduce(function (s, it) { return s + num_(it.kcal); }, 0);
    const protein = m.items.reduce(function (s, it) { return s + num_(it.protein_g); }, 0);
    return { meal_id: m.meal_id, name: m.name, items: m.items, kcal: Math.round(kcal), protein_g: round1_(protein) };
  });
  return { meals: meals };
}

function saveMeal_(req) {
  const name = String(req.name || '').trim();
  if (!name) throw new Error('Give the meal a name');
  const keep = ['food_name', 'amount', 'kcal', 'carbs_g', 'protein_g', 'fat_g', 'fibre_g', 'sugar_g'];
  const items = (req.items || []).map(function (it) {
    const o = {};
    keep.forEach(function (k) { if (it[k] !== undefined && it[k] !== '') o[k] = it[k]; });
    return o;
  }).filter(function (it) { return it.food_name; });
  if (!items.length) throw new Error('No foods to save');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = sheet_('Meals');
    const hit = mealRows_().filter(function (m) { return norm_(m.name) === norm_(name); })[0];
    const row = [hit ? hit.meal_id : Utilities.getUuid().slice(0, 8), name, JSON.stringify(items), hit ? hit.times_logged : 0, hit ? hit.last_used : ''];
    if (hit) sh.getRange(hit._row, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    return { meal_id: row[0], replaced: !!hit };
  } finally {
    lock.releaseLock();
  }
}

function logMeal_(req) {
  const m = mealRows_().filter(function (x) {
    return (req.meal_id && x.meal_id === req.meal_id) || (!req.meal_id && req.name && norm_(x.name) === norm_(req.name));
  })[0];
  if (!m) throw new Error('Saved meal not found');
  const date = req.date || today_(), slot = req.meal || defaultMeal_();
  m.items.forEach(function (it) {
    addEntry_({ entry: Object.assign({}, it, { date: date, meal: slot, source: 'saved meal: ' + m.name }) });
  });
  sheet_('Meals').getRange(m._row, 4, 1, 2).setValues([[m.times_logged + 1, today_()]]);
  return { items: m.items, name: m.name };
}

function deleteMeal_(req) {
  const m = mealRows_().filter(function (x) { return x.meal_id === req.meal_id; })[0];
  if (!m) throw new Error('Saved meal not found');
  sheet_('Meals').deleteRow(m._row);
  return {};
}

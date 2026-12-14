'use strict';

// ---------- config and API ----------

const cfg = {
  get url() { return localStorage.getItem('url') || ''; },
  get key() { return localStorage.getItem('key') || ''; },
};

async function api(action, data = {}) {
  if (!cfg.url) throw new Error('Add your backend URL in Settings');
  // No Content-Type header: the request stays "simple", so Apps Script needs no CORS preflight.
  const res = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ ...data, action, key: cfg.key }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || 'Request failed');
  return out;
}

// ---------- dates ----------

const londonDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const shiftDate = (s, n) => {
  const d = new Date(s + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const prettyDate = (s) => {
  if (s === londonDate()) return 'Today';
  if (s === shiftDate(londonDate(), -1)) return 'Yesterday';
  return new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

const state = { date: londonDate(), openedOn: londonDate(), day: null, unit: localStorage.getItem('unit') || 'kg', per100: null, foods: [] };
const $ = (id) => document.getElementById(id);
const r0 = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

function banner(msg) {
  $('banner').textContent = msg || '';
  $('banner').classList.toggle('hidden', !msg);
}

// ---------- Today ----------

async function loadDay() {
  if ($('view-today').classList.contains('active')) $('dayTitle').textContent = prettyDate(state.date);
  $('nextDay').disabled = state.date >= londonDate();
  const cached = localStorage.getItem('day:' + state.date);
  if (cached) renderDay(JSON.parse(cached));
  try {
    const day = await api('day', { date: state.date });
    localStorage.setItem('day:' + state.date, JSON.stringify(day));
    renderDay(day);
    banner('');
  } catch (e) {
    banner(e.message + (cached ? ' (showing saved copy)' : ''));
  }
}

function ring(name, value, target, unit, color, overIsGood = false) {
  const r = 34, c = 2 * Math.PI * r;
  let frac = 0, label;
  if (target) {
    frac = Math.min(value / target, 1);
    const left = target - value;
    label = left > 0 ? `${r0(left)}${unit} left` : overIsGood ? 'Target hit' : left === 0 ? 'On target' : `${r0(-left)}${unit} over`;
  } else {
    label = `${r0(value)}${unit}`;
  }
  const over = target && value > target && !overIsGood;
  return `<div class="ring">
    <svg viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--line)" stroke-width="8"/>
      <circle cx="42" cy="42" r="${r}" fill="none" stroke="${over ? 'var(--over)' : color}" stroke-width="8"
        stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - frac)}" transform="rotate(-90 42 42)"/>
      <text x="42" y="47" text-anchor="middle" font-size="15" font-weight="600" fill="currentColor">${r0(value)}</text>
    </svg>
    <div class="left">${label}</div><div class="name">${name}${target ? '' : ' (no target)'}</div>
  </div>`;
}

function renderDay(day) {
  state.day = day;
  const t = day.totals, g = day.targets;
  $('rings').innerHTML =
    ring('kcal', t.kcal, g.kcal, '', 'var(--kcal)') +
    ring('Protein', t.protein_g, g.protein_g, 'g', 'var(--protein)', true) +
    ring('Carbs', t.carbs_g, g.carbs_g, 'g', 'var(--carbs)') +
    ring('Fat', t.fat_g, g.fat_g, 'g', 'var(--fat)');

  const dayLeft = g.kcal - t.kcal;
  $('dayLabel').textContent = state.date === londonDate() ? 'Today' : 'This day';
  $('dayText').textContent = dayLeft >= 0 ? `${r0(dayLeft).toLocaleString()} of ${g.kcal.toLocaleString()} kcal left`
    : `${r0(-dayLeft).toLocaleString()} kcal over ${g.kcal.toLocaleString()}`;
  $('dayBar').style.width = Math.min(100, (t.kcal / g.kcal) * 100) + '%';
  $('dayBar').classList.toggle('over', dayLeft < 0);

  const w = day.week, left = w.budget - w.used;
  $('weekText').textContent = left >= 0 ? `${left.toLocaleString()} of ${w.budget.toLocaleString()} kcal left`
    : `${(-left).toLocaleString()} kcal over ${w.budget.toLocaleString()}`;
  $('weekBar').style.width = Math.min(100, (w.used / w.budget) * 100) + '%';
  $('weekBar').classList.toggle('over', left < 0);
  const st = day.streaks || { logging: 0, protein: 0 };
  $('streakText').textContent = `${st.logging}-day logging streak · ${st.protein} ${st.protein === 1 ? 'day' : 'days'} in a row on protein`;

  const meals = ['breakfast', 'lunch', 'dinner', 'snack'];
  $('entries').innerHTML = day.entries.length ? meals.map((m) => {
    const list = day.entries.filter((e) => (e.meal || 'snack') === m);
    if (!list.length) return '';
    const kcal = list.reduce((s, e) => s + e.kcal, 0);
    return `<div class="meal"><h3>${m[0].toUpperCase() + m.slice(1)} · ${r0(kcal)} kcal</h3><ul class="list">${list.map((e) => `
      <li class="item"><div class="tap" data-edit="${esc(e.entry_id)}"><div>${esc(e.food_name)}</div>
        <div class="sub">${esc(e.amount || '')} ${r0(e.kcal)} kcal · P ${r1(e.protein_g)} · C ${r1(e.carbs_g)} · F ${r1(e.fat_g)}${e.confidence ? ' · estimate' : ''}</div></div>
        <div class="acts"><button class="again" data-again="${esc(e.entry_id)}" aria-label="Log ${esc(e.food_name)} again today">&#8635;</button>
        <button class="del" data-id="${esc(e.entry_id)}" aria-label="Delete ${esc(e.food_name)}">&times;</button></div></li>`).join('')}
      </ul></div>`;
  }).join('') : '<p class="muted">Nothing logged yet. Tap + to add food.</p>';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

$('entries').addEventListener('click', async (ev) => {
  const find = (id) => state.day.entries.find((e) => e.entry_id === id);
  const del = ev.target.closest('.del'), again = ev.target.closest('[data-again]'), edit = ev.target.closest('[data-edit]');
  try {
    if (del) {
      if (!confirm('Delete this entry?')) return;
      await api('deleteEntry', { entry_id: del.dataset.id });
      loadDay();
    } else if (again) {
      const e = find(again.dataset.again);
      const copy = { ...e, date: londonDate(), time: '', meal: e.meal };
      delete copy.entry_id;
      await api('addEntry', { entry: copy });
      banner(`Logged ${e.food_name} again today.`);
      setTimeout(() => banner(''), 2500);
      if (state.date !== londonDate()) state.date = londonDate();
      loadDay();
    } else if (edit) {
      openEdit(find(edit.dataset.edit));
    }
  } catch (e) { banner(e.message); }
});

function openEdit(e) {
  $('sheet').classList.remove('hidden');
  openConfirm(null);
  state.editing = e.entry_id;
  $('sheetTitle').textContent = 'Edit entry';
  $('fName').value = e.food_name; $('fKcal').value = r0(e.kcal);
  $('fCarbs').value = r1(e.carbs_g); $('fProtein').value = r1(e.protein_g); $('fFat').value = r1(e.fat_g);
  $('fMeal').value = e.meal || 'snack';
}

$('prevDay').onclick = () => { state.date = shiftDate(state.date, -1); loadDay(); };
$('nextDay').onclick = () => { if (state.date < londonDate()) { state.date = shiftDate(state.date, 1); loadDay(); } };

// ---------- tabs ----------

document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  const onToday = b.dataset.view === 'today';
  $('addBtn').classList.toggle('hidden', !onToday);
  $('prevDay').style.visibility = $('nextDay').style.visibility = onToday ? 'visible' : 'hidden';
  $('dayTitle').textContent = onToday ? prettyDate(state.date) : b.textContent;
  if (b.dataset.view === 'weight') renderWeight();
});

// ---------- add food ----------

let scanner = null;

function showStep(id) {
  ['step-choose', 'step-scan', 'step-claude', 'step-paste', 'step-confirm'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
  if (id !== 'step-scan') stopScan();
}

function defaultMeal() {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner';
}

$('addBtn').onclick = async () => {
  state.editing = null;
  $('sheetTitle').textContent = 'Add food';
  $('sheet').classList.remove('hidden');
  showStep('step-choose');
  try {
    state.foods = (await api('foods')).foods;
    $('savedFoods').innerHTML = state.foods.length ? '<p class="muted">Your foods</p><ul class="list">' +
      state.foods.slice(0, 15).map((f, i) => `<li class="item" data-i="${i}"><div><div>${esc(f.name)}</div>
        <div class="sub">${esc(f.brand || '')} ${r0(f.kcal_100g)} kcal / 100 g</div></div></li>`).join('') + '</ul>' : '';
  } catch (e) { $('savedFoods').innerHTML = ''; }
};

$('savedFoods').addEventListener('click', (ev) => {
  const li = ev.target.closest('[data-i]');
  if (!li) return;
  const f = state.foods[li.dataset.i];
  openConfirm({
    name: f.name, brand: f.brand, barcode: f.barcode, serving_g: Number(f.serving_g) || null,
    kcal: +f.kcal_100g, carbs: +f.carbs_100g, protein: +f.protein_100g, fat: +f.fat_100g,
    fibre: +f.fibre_100g, sugar: +f.sugar_100g, source: 'saved',
  });
});

// ---------- Ask Claude (no Shortcuts) ----------

const FORMAT = 'Reply with ONLY one line per food item, in exactly this format, and nothing else:\n' +
  'name | kcal kcal | carbs N g | protein N g | fat N g | range LOW-HIGH | confidence high/medium/low';

function foodPrompt(desc) {
  return 'You estimate food for my calorie tracker. I\'m in the UK, so assume UK portions and products unless I say otherwise. ' +
    'If a chain restaurant dish is named or recognisable, use its published nutrition.\n\n' +
    (desc ? 'What I ate: ' + desc + '\n\n' : 'Estimate the food in the photo I\'m attaching. Identify each item and estimate its portion.\n\n') +
    FORMAT;
}

async function openClaude(prompt) {
  try { await navigator.clipboard.writeText(prompt); } catch (e) { /* clipboard not allowed; the link still prefills */ }
  window.location.href = 'https://claude.ai/new?q=' + encodeURIComponent(prompt);
}

$('chooseClaude').onclick = () => { showStep('step-claude'); $('claudeFood').value = ''; $('claudeFood').focus(); };
$('goClaude').onclick = () => {
  const prompt = foodPrompt($('claudeFood').value.trim());
  // When Neil comes back, the sheet is waiting on the paste step.
  $('choosePaste').click();
  openClaude(prompt);
};

$('askUpdate').onclick = async () => {
  $('askUpdate').disabled = true;
  try {
    const { text } = await api('summary');
    openClaude('Here are today\'s numbers from my calorie tracker. I\'m a 42-year-old man losing fat while keeping muscle, ' +
      'aiming for 70 kg. Weekday target 1,790 kcal, weekend 2,700 kcal, 160 g protein every day. I socialise at weekends, ' +
      'so banking calories during the week matters.\n\n' + text + '\n\nIn under 80 words, give me an honest, encouraging update, ' +
      'then one practical suggestion for the rest of today, naming a food or meal that fits what I have left, especially protein.');
  } catch (e) { banner(e.message); } finally { $('askUpdate').disabled = false; }
};

$('pasteClip').onclick = async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { $('pasteText').value = t; $('readPaste').click(); }
  } catch (e) { $('pasteText').focus(); }
};

$('choosePaste').onclick = () => {
  showStep('step-paste');
  $('pasteMeal').value = defaultMeal();
  $('pasteItems').innerHTML = ''; $('logPaste').disabled = true;
};

$('readPaste').onclick = async () => {
  $('pasteItems').innerHTML = '<li class="item">Reading…</li>';
  try {
    const { items } = await api('parseText', { text: $('pasteText').value });
    $('pasteItems').innerHTML = items.length ? items.map((it) => `<li class="item"><div><div>${esc(it.food_name)}</div>
      <div class="sub">${r0(it.kcal)} kcal${it.kcal_low ? ` (${it.kcal_low}–${it.kcal_high})` : ''} · P ${r1(it.protein_g)} · C ${r1(it.carbs_g)} · F ${r1(it.fat_g)}${it.confidence ? ' · ' + esc(it.confidence) + ' confidence' : ''}</div></div></li>`).join('')
      : '<li class="item">No foods found. Each line needs a name, a | and kcal.</li>';
    $('logPaste').disabled = !items.length;
  } catch (e) { $('pasteItems').innerHTML = `<li class="item">${esc(e.message)}</li>`; }
};

$('logPaste').onclick = async () => {
  $('logPaste').disabled = true;
  try {
    await api('logText', { text: $('pasteText').value, meal: $('pasteMeal').value, date: state.date, source: 'claude paste' });
    $('pasteText').value = '';
    $('sheet').classList.add('hidden');
    loadDay();
  } catch (e) { alert('Could not save: ' + e.message); $('logPaste').disabled = false; }
};

$('closeSheet').onclick = () => { stopScan(); $('sheet').classList.add('hidden'); };
$('chooseManual').onclick = () => openConfirm(null);
$('chooseScan').onclick = startScan;
$('lookupBtn').onclick = () => lookup($('barcodeInput').value.trim());

async function startScan() {
  showStep('step-scan');
  $('scanMsg').textContent = '';
  if (!window.ZXingBrowser) { $('scanMsg').textContent = 'Scanner did not load; type the number instead.'; return; }
  try {
    const reader = new ZXingBrowser.BrowserMultiFormatReader();
    scanner = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, $('video'), (result) => {
      if (result) { stopScan(); lookup(result.getText()); }
    });
  } catch (e) {
    $('scanMsg').textContent = 'Camera unavailable (' + e.message + '). Type the number instead.';
  }
}

function stopScan() {
  if (scanner) { try { scanner.stop(); } catch (e) { /* already stopped */ } scanner = null; }
}

async function lookup(code) {
  if (!/^\d{6,14}$/.test(code)) { $('scanMsg').textContent = 'That does not look like a barcode.'; return; }
  $('scanMsg').textContent = 'Looking up ' + code + '…';
  // Already saved? Use our own numbers first.
  const saved = state.foods.find((f) => String(f.barcode) === code);
  if (saved) { $('savedFoods').querySelector(`[data-i="${state.foods.indexOf(saved)}"]`)?.click(); return; }
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,nutriments,serving_quantity,product_quantity`);
    const data = await res.json();
    if (data.status !== 1 || !data.product) throw new Error('not found');
    const p = data.product, n = p.nutriments || {};
    const kcal = n['energy-kcal_100g'] ?? (n.energy_100g ? n.energy_100g / 4.184 : null);
    if (kcal == null) throw new Error('no nutrition data');
    openConfirm({
      name: p.product_name || 'Product ' + code, brand: (p.brands || '').split(',')[0], barcode: code,
      serving_g: Number(p.serving_quantity) || null, pack_g: Number(p.product_quantity) || null,
      kcal: +kcal, carbs: +(n.carbohydrates_100g || 0), protein: +(n.proteins_100g || 0), fat: +(n.fat_100g || 0),
      fibre: +(n.fiber_100g || 0), sugar: +(n.sugars_100g || 0), source: 'barcode',
    });
  } catch (e) {
    $('scanMsg').textContent = `Not found in Open Food Facts (${e.message}). Type the values from the label instead.`;
    setTimeout(() => openConfirm(null, code), 1200);
  }
}

function openConfirm(per100, barcode) {
  state.per100 = per100 ? { ...per100 } : (barcode ? { barcode, source: 'label' } : null);
  showStep('step-confirm');
  $('fMeal').value = defaultMeal();
  ['fName', 'fKcal', 'fCarbs', 'fProtein', 'fFat', 'fGrams'].forEach((id) => { $(id).value = ''; });
  const has100 = per100 && per100.kcal != null;
  $('per100').classList.toggle('hidden', !has100);
  if (!has100) return;
  $('fName').value = per100.brand && !per100.name.includes(per100.brand) ? `${per100.name} (${per100.brand})` : per100.name;
  $('per100Text').textContent = `Per 100 g: ${r0(per100.kcal)} kcal · C ${r1(per100.carbs)} · P ${r1(per100.protein)} · F ${r1(per100.fat)}`;
  const chips = [];
  if (per100.serving_g) chips.push([`1 serving (${per100.serving_g} g)`, per100.serving_g]);
  chips.push(['100 g', 100]);
  if (per100.pack_g) chips.push([`Whole pack (${per100.pack_g} g)`, per100.pack_g], [`Half pack`, per100.pack_g / 2]);
  $('portionChips').innerHTML = chips.map(([t, g]) => `<button type="button" data-g="${g}">${esc(t)}</button>`).join('');
  setGrams(per100.serving_g || 100);
}

function setGrams(g) {
  const p = state.per100;
  $('fGrams').value = r1(g);
  const f = g / 100;
  $('fKcal').value = r0(p.kcal * f);
  $('fCarbs').value = r1(p.carbs * f);
  $('fProtein').value = r1(p.protein * f);
  $('fFat').value = r1(p.fat * f);
}

$('portionChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (b) setGrams(+b.dataset.g); });
$('fGrams').addEventListener('input', () => { const g = parseFloat($('fGrams').value); if (g > 0) setGrams(g); });

$('step-confirm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const p = state.per100;
  const grams = parseFloat($('fGrams').value);
  const entry = {
    date: state.date, meal: $('fMeal').value, food_name: $('fName').value.trim(),
    source: p?.source || 'manual', amount: grams > 0 ? `${r1(grams)} g` : '',
    kcal: r0($('fKcal').value), carbs_g: r1($('fCarbs').value), protein_g: r1($('fProtein').value), fat_g: r1($('fFat').value),
    fibre_g: p?.fibre != null && grams > 0 ? r1(p.fibre * grams / 100) : '',
    sugar_g: p?.sugar != null && grams > 0 ? r1(p.sugar * grams / 100) : '',
  };
  if (p && p.kcal != null) {
    entry.food = {
      barcode: p.barcode || '', name: p.name, brand: p.brand || '', serving_g: p.serving_g || '',
      kcal_100g: r1(p.kcal), carbs_100g: r1(p.carbs), protein_100g: r1(p.protein), fat_100g: r1(p.fat),
      fibre_100g: r1(p.fibre), sugar_100g: r1(p.sugar),
    };
  }
  const btn = ev.submitter; btn.disabled = true; btn.textContent = 'Saving…';
  try {
    if (state.editing) {
      delete entry.date; delete entry.source; delete entry.food;
      if (!entry.amount) delete entry.amount;
      await api('updateEntry', { entry_id: state.editing, entry });
    } else {
      await api('addEntry', { entry });
    }
    $('sheet').classList.add('hidden');
    loadDay();
  } catch (e) {
    alert('Could not save: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = 'Log';
  }
});

// ---------- weight ----------

const KG_PER_LB = 0.45359237;
function fmtWeight(kg) {
  if (state.unit === 'kg') return `${r1(kg)} kg`;
  const lb = kg / KG_PER_LB, st = Math.floor(lb / 14);
  return `${st} st ${r1(lb - st * 14)} lb`;
}
function parseWeight(text) {
  if (state.unit === 'kg') return parseFloat(text);
  const nums = String(text).match(/[\d.]+/g) || [];
  if (!nums.length) return NaN;
  return ((+nums[0]) * 14 + (+nums[1] || 0)) * KG_PER_LB;
}

function setUnit(u) {
  state.unit = u; localStorage.setItem('unit', u);
  document.querySelectorAll('#unitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.unit === u));
  $('weightUnitLabel').textContent = u === 'kg' ? 'kg' : 'st lb';
  $('weightInput').type = u === 'kg' ? 'number' : 'text';
  $('weightInput').placeholder = u === 'kg' ? '76.5' : '12 0';
  renderWeight();
}
document.querySelectorAll('#unitSeg button').forEach((b) => b.onclick = () => setUnit(b.dataset.unit));

$('saveWeight').onclick = async () => {
  const kg = parseWeight($('weightInput').value);
  if (!(kg > 30 && kg < 300)) { alert('Enter a weight like 76.5 (kg) or 12 0 (st lb).'); return; }
  try {
    await api('addWeight', { date: londonDate(), kg: r1(kg) });
    $('weightInput').value = '';
    await loadDay();
    renderWeight();
  } catch (e) { alert('Could not save: ' + e.message); }
};

function movingAvg(points) {
  return points.map((p) => {
    const from = shiftDate(p.date, -6);
    const win = points.filter((q) => q.date >= from && q.date <= p.date);
    return { date: p.date, kg: win.reduce((s, q) => s + q.kg, 0) / win.length };
  });
}

function renderWeight() {
  const day = state.day;
  const pts = day ? day.weights : [];
  const avg = movingAvg(pts);
  const last = avg[avg.length - 1];
  $('avgText').textContent = last ? fmtWeight(last.kg) : '–';
  $('goalText').textContent = last && day.goal_kg ? (last.kg > day.goal_kg ? fmtWeight(last.kg - day.goal_kg).replace(/^0 st /, '') + ' to go' : 'Goal reached') : '–';
  $('weightList').innerHTML = pts.slice(-14).reverse().map((p) =>
    `<li class="item"><span>${prettyDate(p.date)}</span><strong>${fmtWeight(p.kg)}</strong></li>`).join('');

  const svg = $('weightChart');
  if (pts.length < 2) { svg.innerHTML = '<text x="170" y="84" text-anchor="middle" font-size="12" fill="currentColor" opacity=".6">Log a few weigh-ins to see the trend</text>'; return; }
  const t = (d) => Date.parse(d + 'T12:00:00Z');
  const t0 = t(pts[0].date), t1 = t(pts[pts.length - 1].date) || t0 + 1;
  const kgs = pts.map((p) => p.kg).concat(day.goal_kg ? [day.goal_kg] : []);
  const lo = Math.min(...kgs) - 0.5, hi = Math.max(...kgs) + 0.5;
  const X = (d) => 10 + (t(d) - t0) / Math.max(t1 - t0, 1) * 320;
  const Y = (kg) => 150 - (kg - lo) / (hi - lo) * 140;
  const dots = pts.map((p) => `<circle cx="${X(p.date)}" cy="${Y(p.kg)}" r="2.2" fill="var(--muted)"/>`).join('');
  const line = avg.map((p, i) => `${i ? 'L' : 'M'}${X(p.date)} ${Y(p.kg)}`).join('');
  const goal = day.goal_kg && day.goal_kg > lo ? `<line x1="10" x2="330" y1="${Y(day.goal_kg)}" y2="${Y(day.goal_kg)}" stroke="var(--protein)" stroke-dasharray="4 4"/>` : '';
  svg.innerHTML = goal + dots + `<path d="${line}" fill="none" stroke="var(--kcal)" stroke-width="2.5"/>`;
}

// ---------- settings ----------

$('setUrl').value = cfg.url;
$('setKey').value = cfg.key;
$('saveSettings').onclick = async () => {
  localStorage.setItem('url', $('setUrl').value.trim());
  localStorage.setItem('key', $('setKey').value.trim());
  $('settingsMsg').textContent = 'Testing…';
  try {
    await api('status');
    $('settingsMsg').textContent = 'Connected to your Sheet.';
    loadDay();
  } catch (e) {
    $('settingsMsg').textContent = 'Could not connect: ' + e.message;
  }
};

// ---------- start ----------

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
setUnit(state.unit);
if (!cfg.url) {
  document.querySelector('[data-view="settings"]').click();
} else {
  loadDay();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && cfg.url) {
    // If the app was left open on "today" overnight, move to the new today.
    if (state.date === state.openedOn && state.openedOn !== londonDate()) state.date = londonDate();
    state.openedOn = londonDate();
    loadDay();
  }
});

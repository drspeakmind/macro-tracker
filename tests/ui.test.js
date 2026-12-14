const { chromium } = require('playwright');
const { makeEnv } = require('./gas-fake');
const http = require('http'), fs = require('fs'), path = require('path');
const root = process.argv[2] || path.join(__dirname, '../app'), gs = process.argv[3] || path.join(__dirname, '../apps-script/Code.gs');
const env = makeEnv(gs);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => {
  let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, b) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); s.end(b); });
}).listen(8765);
(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.route('https://script.fake/exec', async (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(env.post(route.request().postData())) }));
  await page.route('https://world.openfoodfacts.org/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(
    route.request().url().includes('5012345678900') ? { status: 1, product: { product_name: 'Protein Yoghurt', brands: 'Brandco', serving_quantity: 200, product_quantity: 450, nutriments: { 'energy-kcal_100g': 70, carbohydrates_100g: 6, proteins_100g: 10, fat_100g: 0.4 } } } : { status: 0 }) }));
  await page.goto('http://localhost:8765/');
  await page.fill('#setUrl', 'https://script.fake/exec');
  await page.fill('#setKey', env.passcode);
  await page.click('#saveSettings');
  await page.waitForFunction(() => document.getElementById('settingsMsg').textContent.includes('Connected'));
  await page.click('[data-view="today"]');
  // manual entry
  await page.click('#addBtn'); await page.click('#chooseManual');
  await page.fill('#fName', 'Chicken wrap'); await page.fill('#fKcal', '450'); await page.fill('#fProtein', '35'); await page.fill('#fCarbs', '40'); await page.fill('#fFat', '15');
  await page.click('#step-confirm .primary');
  await page.waitForSelector('.item');
  // barcode typed
  await page.click('#addBtn'); await page.click('#chooseScan');
  await page.fill('#barcodeInput', '5012345678900'); await page.click('#lookupBtn');
  await page.waitForSelector('#step-confirm:not(.hidden)');
  const kcal = await page.inputValue('#fKcal'); if (kcal !== '140') throw new Error('serving kcal ' + kcal);
  await page.click('#portionChips button:nth-child(3)'); // whole pack 450 g
  if (await page.inputValue('#fProtein') !== '45') throw new Error('pack protein ' + await page.inputValue('#fProtein'));
  await page.click('#step-confirm .primary');
  await page.waitForFunction(() => document.querySelectorAll('.item').length === 2);
  await page.screenshot({ path: '/tmp/mt-test/today.png' });
  // saved food shows next time
  await page.click('#addBtn'); await page.waitForSelector('#savedFoods .item'); await page.click('#closeSheet');
  // weight in st lb
  await page.click('[data-view="weight"]');
  await page.click('[data-unit="st"]'); await page.fill('#weightInput', '12 2'); await page.click('#saveWeight');
  await page.waitForFunction(() => document.querySelectorAll('#weightList .item').length === 1);
  const w = await page.textContent('#weightList'); if (!w.includes('12 st 2 lb')) throw new Error('weight text ' + w);
  await page.click('[data-unit="kg"]');
  const wk = await page.textContent('#weightList'); if (!wk.includes('77.1 kg')) throw new Error('kg text ' + wk);
  await page.screenshot({ path: '/tmp/mt-test/weight.png' });
  console.log(errors.length ? 'ERRORS: ' + errors.join('\n') : 'ui: all checks passed');
  await browser.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

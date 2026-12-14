// Minimal fakes of the Apps Script services Code.gs uses, so it can run in Node.
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
function makeEnv(codePath) {
  const sheets = {};
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
    setFontWeight() { return this; } setNumberFormat() { return this; }
    setFormula(f) { this.sh.formula = f; return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    set(r, c, v) { while (this.data.length < r) this.data.push([]); this.data[r - 1][c - 1] = v; }
    getLastRow() { return this.data.length; }
    getRange(a, b, c, d) { return typeof a === 'string' ? new Range(this, 1, 1, 1, 1) : new Range(this, a, b, c || 1, d || 1); }
    setFrozenRows() {}
    appendRow(row) { this.data.push(row.slice()); }
    deleteRow(r) { this.data.splice(r - 1, 1); }
    getDataRange() { const w = Math.max(...this.data.map((r) => r.length)); return { getValues: () => this.data.map((r) => Array.from({ length: w }, (_, i) => r[i] ?? '')) }; }
  }
  const ss = {
    setSpreadsheetTimeZone() {}, getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new Sheet(n)),
  };
  const props = {};
  const ctx = {
    console, Logger: { log: () => {} },
    SpreadsheetApp: { getActive: () => ss, getUi: () => { throw new Error('no ui'); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, fmt) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz === 'UTC' ? 'UTC' : tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
        if (fmt === 'H') return String(Number(p.hour));
        return fmt === 'HH:mm' ? `${p.hour}:${p.minute}` : `${p.year}-${p.month}-${p.day}`;
      },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType() { return this; }, text: s, _s: s }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(codePath, 'utf8'), ctx);
  ctx.setup();
  return { ctx, sheets, passcode: props.PASSCODE,
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: body } })._s) };
}
module.exports = { makeEnv };

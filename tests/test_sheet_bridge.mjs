import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('../scripts/forma_sheet_bridge.gs', import.meta.url), 'utf8');

class MockSheet {
  constructor(name, data = []) {
    this.name = name;
    this.data = data;
    this.maxRows = 1000;
  }
  getName() { return this.name; }
  getDataRange() {
    const cols = this.data.reduce((max, row) => Math.max(max, row.length), 0);
    return new MockRange(this, this.data, 1, 1, this.data.length, cols || 1);
  }
  getRange(row, col, numRows = 1, numCols = 1) { return new MockRange(this, this.data, row, col, numRows, numCols); }
  clearContents() { this.data = []; }
  appendRow(row) { this.data.push(row.slice()); }
  getMaxRows() { return this.maxRows; }
  deleteRows(start, count) {
    this.data.splice(start - 1, count);
  }
  setFrozenRows() {}
}

class MockRange {
  constructor(sheet, data, row = 1, col = 1, numRows = 1, numCols = 1) {
    this.sheet = sheet;
    this.row = row;
    this.col = col;
    this.numRows = numRows;
    this.numCols = numCols;
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const row = [];
      for (let c = 0; c < this.numCols; c++) {
        const dataRow = this.sheet.data[this.row - 1 + r] || [];
        row.push(dataRow[this.col - 1 + c] === undefined ? '' : dataRow[this.col - 1 + c]);
      }
      out.push(row);
    }
    return out;
  }
  setValues(values) {
    for (let r = 0; r < values.length; r++) {
      const targetRow = this.row - 1 + r;
      while (this.sheet.data.length <= targetRow) this.sheet.data.push([]);
      for (let c = 0; c < values[r].length; c++) {
        this.sheet.data[targetRow][this.col - 1 + c] = values[r][c];
      }
    }
    return this;
  }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }
}

const sheets = {
  'Pesajes, Medidas y Proyección': new MockSheet('Pesajes, Medidas y Proyección', [
    ['Semana', 'Periodo', 'Peso Proyectado'],
    ['Fecha', 'Día', 'Semana', 'Peso (kg)', 'Cintura (cm)', '% Grasa Corporal', 'Variación', 'Notas', 'NEAT'],
    [new Date(2026, 11, 10), 'Jueves', 'Sem 12', 70.6, null, null, -5.9, 'Nota de prueba', 'NEAT: 9.404 pasos'],
    [new Date(2026, 11, 9), 'Miércoles', 'Sem 12', 70.75, 82.5, 0.1608, -5.75, 'Otra nota', '']
  ]),
  'Auditorías': new MockSheet('Auditorías', [
    ['Fecha', 'Semana', 'Análisis', 'Día', 'Ejercicio', 'Campo', 'Desde', 'Hasta', 'Motivo'],
    ['2026-12-11', 'Semana 12', 'Buen balance general', 'Torso B', 'Dominadas Pronas (o Neutras)', 'series', '3', '4', 'Subir volumen'],
    ['', '', '', 'Torso B', 'Dominadas Pronas (o Neutras)', 'reps_max', '8', '12', 'Rango nuevo'],
    ['2026-12-11', 'Semana 12', '', 'Pierna A', 'Prensa a 45°', 'peso', '75', '80', 'Subir carga']
  ]),
  'Forma Sesiones': new MockSheet('Forma Sesiones'),
  'Forma Estado': new MockSheet('Forma Estado'),
  'Forma Log': new MockSheet('Forma Log')
};

const ss = {
  getSheetByName: (name) => sheets[name] || null,
  insertSheet: (name) => {
    const sheet = new MockSheet(name);
    sheets[name] = sheet;
    return sheet;
  }
};

const props = new Map([
  ['SUPABASE_URL', 'https://example.supabase.co'],
  ['SUPABASE_SECRET', 'sb_secret_test'],
  ['FORMA_USER_EMAIL', 'test@example.com'],
  ['FORMA_USER_ID', 'uid-test']
]);

const requests = [];

function response(code, body) {
  return {
    getResponseCode: () => code,
    getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body))
  };
}

const sessions = [
  { id: 's1', date: '2026-12-10', day_key: 'torso_b', duration_min: 100, notes: 'sesion test' },
  { id: 's2', date: '2026-12-08', day_key: 'pierna_a', duration_min: 84, notes: '' }
];
const sessionSets = [
  { session_id: 's1', exercise_ref: 'Dominadas Pronas (o Neutras)', set_index: 1, reps: 5, weight_kg: 0, rir: '1', done: true },
  { session_id: 's1', exercise_ref: 'Dominadas Pronas (o Neutras)', set_index: 2, reps: 5, weight_kg: 0, rir: '1', done: true },
  { session_id: 's2', exercise_ref: 'Prensa a 45° (Pies ancho cadera, puntas rotadas)', set_index: 1, reps: 12, weight_kg: 80, rir: '1', done: true }
];
const days = [
  { id: 'd1', day_key: 'torso_a', label: 'Torso A' },
  { id: 'd2', day_key: 'pierna_a', label: 'Pierna A' },
  { id: 'd3', day_key: 'torso_b', label: 'Torso B' },
  { id: 'd4', day_key: 'pierna_b', label: 'Pierna B' }
];
const routine = [
  { day_id: 'd3', order_key: '3', name: 'Dominadas Pronas (o Neutras)', target_sets: 4, target_reps_min: 5, target_reps_max: 12, target_weight_kg: 0, weight_mode: 'bodyweight', notes: 'Sin lastre' },
  { day_id: 'd2', order_key: '1', name: 'Prensa a 45° (Pies ancho cadera, puntas rotadas)', target_sets: 4, target_reps_min: 10, target_reps_max: 10, target_weight_kg: 75, weight_mode: 'total', notes: '' }
];

const context = {
  console,
  Date,
  JSON,
  Math,
  String,
  Number,
  Object,
  Array,
  RegExp,
  Error,
  Intl,
  Blob: class {},
  Utilities: {
    Charset: { UTF_8: 'UTF-8' },
    DigestAlgorithm: { MD5: 'MD5' },
    computeDigest: (alg, text) => Array.from(crypto.createHash('md5').update(String(text)).digest()),
    formatDate: (date, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (key) => (props.has(key) ? props.get(key) : null),
      setProperty: (key, value) => { props.set(key, String(value)); },
      deleteProperty: (key) => { props.delete(key); }
    })
  },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ss,
    openById: () => ss,
    getUi: () => ({ ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL' }, alert: () => {}, prompt: () => ({ getSelectedButton: () => 'CANCEL' }) })
  },
  Session: { getScriptTimeZone: () => 'America/Argentina/Buenos_Aires' },
  UrlFetchApp: {
    fetch: (url, options = {}) => {
      const method = String(options.method || 'get').toLowerCase();
      const record = { url, method, payload: options.payload ? JSON.parse(options.payload) : null, headers: options.headers || {} };
      requests.push(record);
      if (url.includes('/auth/v1/admin/users')) {
        return response(200, { users: [{ id: 'uid-test', email: 'test@example.com' }] });
      }
      if (url.includes('/rest/v1/body_logs')) return response(201, {});
      if (url.includes('/rest/v1/weekly_reviews')) return response(201, [{ id: 'rev-test-1' }]);
      if (url.includes('/rest/v1/review_changes')) return response(201, {});
      if (url.includes('/rest/v1/sessions?')) return response(200, sessions);
      if (url.includes('/rest/v1/session_sets')) return response(200, sessionSets);
      if (url.includes('/rest/v1/routine_days')) return response(200, days);
      if (url.includes('/rest/v1/routine_exercises')) return response(200, routine);
      return response(404, { error: 'not found' });
    }
  },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => {} }) }) }) }
};
context.window = context;
context.globalThis = context;

vm.createContext(context);
vm.runInContext(source, context, { filename: 'forma_sheet_bridge.gs' });

const bodyCount = vm.runInContext('syncBodyLogs_()', context);
assert.equal(bodyCount, 2, 'Deben sincronizarse 2 fechas de pesajes');
const bodyReqs = requests.filter((r) => r.url.includes('/rest/v1/body_logs'));
assert.ok(bodyReqs.length, 'Debe haber requests de body_logs');
bodyReqs.forEach((req) => {
  const keys = req.payload.map((row) => Object.keys(row).sort().join(','));
  assert.equal(new Set(keys).size, 1, 'Cada request de body_logs debe tener las mismas claves');
});
const bodyRows = bodyReqs.flatMap((r) => r.payload);
assert.equal(bodyRows.length, 2);
const body1010 = bodyRows.find((r) => r.date === '2026-12-10');
assert.ok(body1010, 'Debe estar el 10/12');
assert.equal(body1010.weight_kg, 70.6);
assert.equal(body1010.steps, 9404);
assert.equal(body1010.notes, 'Nota de prueba');
const body1209 = bodyRows.find((r) => r.date === '2026-12-09');
assert.equal(body1209.bodyfat_pct, 16.08);
assert.equal(body1209.waist_cm, 82.5);

const auditCount = vm.runInContext('syncAudits_()', context);
assert.equal(auditCount, 1, 'Debe crear 1 revisión de Gemini');
const reviewReq = requests.find((r) => r.url.includes('/rest/v1/weekly_reviews'));
assert.ok(reviewReq);
assert.equal(reviewReq.payload.created_by, 'gemini');
assert.equal(reviewReq.payload.analysis, 'Buen balance general');
assert.ok(reviewReq.payload.source_key.startsWith('gemini:2026-12-11:Semana 12:'));
const changesReq = requests.find((r) => r.url.includes('/rest/v1/review_changes'));
assert.ok(changesReq);
assert.equal(changesReq.payload.length, 3);
const seriesChange = changesReq.payload.find((c) => c.field === 'target_sets');
assert.equal(seriesChange.day_key, 'torso_b');
assert.equal(seriesChange.exercise_ref, 'Dominadas Pronas (o Neutras)');
assert.equal(seriesChange.to_value, '4');
const repsChange = changesReq.payload.find((c) => c.field === 'target_reps_max');
assert.equal(repsChange.to_value, '12');
const weightChange = changesReq.payload.find((c) => c.field === 'target_weight_kg');
assert.equal(weightChange.day_key, 'pierna_a');
assert.equal(weightChange.to_value, '80');

const data = vm.runInContext('fetchRecentSessions_(28)', context);
assert.equal(data.sessions.length, 2);
assert.equal(data.sets.length, 3);
vm.runInContext('writeSessions_(getSheet_(), fetchRecentSessions_(28))', context);
const sesSheet = sheets['Forma Sesiones'];
assert.equal(sesSheet.data.length, 4, 'Header + 3 series');
assert.equal(sesSheet.data[0][0], 'Fecha');
assert.ok(sesSheet.data.some((r) => r[2] === 'Dominadas Pronas (o Neutras)'));

vm.runInContext('writeRoutine_(getSheet_(), fetchRecentSessions_(28))', context);
const estSheet = sheets['Forma Estado'];
assert.equal(estSheet.data.length, 3, 'Header + 2 ejercicios');
assert.equal(estSheet.data[0][0], 'Día');
assert.equal(estSheet.data[1][0], 'pierna_a', 'Debe agrupar por día');
assert.equal(estSheet.data[2][0], 'torso_b');
const domRow = estSheet.data.find((r) => r[2] === 'Dominadas Pronas (o Neutras)');
assert.equal(domRow[3], 4);
assert.equal(domRow[4], '5-12');
assert.equal(domRow[8], 0, 'Último peso de dominadas 0');

console.log('SHEET BRIDGE TEST OK', {
  bodyCount,
  auditCount,
  sessions: data.sessions.length,
  sets: data.sets.length,
  reviewChanges: changesReq.payload.length
});

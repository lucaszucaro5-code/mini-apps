/**
 * Forma by Luxx — Puente Google Sheet v8.0 ↔ Supabase
 *
 * Instalación (una sola vez):
 * 1. Abrir el Sheet "Sistema Maestro v8.0".
 * 2. Extensiones → Apps Script.
 * 3. Pegar este archivo en Code.gs y el appsscript.json.
 * 4. Ejecutar configurar() y completar URL, secret y email o User ID.
 * 5. Ejecutar instalarTrigger().
 * 6. Autorizar los permisos cuando Google los pida.
 *
 * El script no llama a ninguna IA: solo copia datos entre el Sheet y Supabase.
 * La clave de Supabase vive en las Propiedades del script, nunca en la hoja.
 */

const DEFAULT_SUPABASE_URL = 'https://eklxzvtujvisvjtblohf.supabase.co';

const TABS = {
  pesajes: 'Pesajes, Medidas y Proyección',
  auditorias: 'Auditorías',
  sesiones: 'Forma Sesiones',
  estado: 'Forma Estado',
  log: 'Forma Log'
};

const HEADERS = {
  auditorias: ['Fecha', 'Semana', 'Análisis', 'Día', 'Ejercicio', 'Campo', 'Desde', 'Hasta', 'Motivo'],
  sesiones: ['Fecha', 'Día', 'Ejercicio', 'Serie', 'Reps', 'Peso', 'RIR', 'Notas'],
  estado: ['Día', 'Orden', 'Ejercicio', 'Series', 'Reps', 'Peso objetivo', 'Modo', 'Notas', 'Último peso', 'Últimas reps', 'Fecha último'],
  log: ['Fecha', 'Estado', 'Detalle']
};

function getProp_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function setProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

function getSheet_() {
  const id = getProp_('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function getSupabaseUrl_() {
  return (getProp_('SUPABASE_URL') || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
}

function getSecret_() {
  const secret = getProp_('SUPABASE_SECRET');
  if (!secret) throw new Error('Falta SUPABASE_SECRET en las Propiedades del script.');
  return secret;
}

function getUserId_() {
  let uid = getProp_('FORMA_USER_ID');
  if (uid) return uid;
  const email = getProp_('FORMA_USER_EMAIL');
  if (!email) throw new Error('Falta FORMA_USER_EMAIL en las Propiedades del script.');
  const users = supaFetch_('/auth/v1/admin/users?per_page=100', 'get');
  const found = (users && users.users ? users.users : []).find((u) => u.email === email);
  if (!found) throw new Error('No encontré el usuario de Forma en Supabase Auth.');
  uid = found.id;
  setProp_('FORMA_USER_ID', uid);
  return uid;
}

function supaFetch_(path, method, payload, prefer) {
  const url = getSupabaseUrl_() + path;
  const secret = getSecret_();
  const headers = {
    apikey: secret,
    Authorization: 'Bearer ' + secret,
    'Content-Type': 'application/json'
  };
  if (prefer) headers.Prefer = prefer;
  const options = { method: method || 'get', headers: headers, muteHttpExceptions: true };
  if (payload !== undefined) options.payload = JSON.stringify(payload);
  const res = UrlFetchApp.fetch(url, options);
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Supabase ' + method.toUpperCase() + ' ' + path + ' -> ' + code + ': ' + text.slice(0, 400));
  }
  return text ? JSON.parse(text) : null;
}

function normalize_(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber_(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const clean = String(value).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.\-]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function parseDate_(value) {
  if (!value) return null;
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const text = String(value).trim();
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) {
    const d = String(m[1]).padStart(2, '0');
    const mo = String(m[2]).padStart(2, '0');
    return m[3] + '-' + mo + '-' + d;
  }
  const parsed = new Date(text);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return null;
}

function hash_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + ((b & 0xFF).toString(16))).slice(-2)).join('');
}

function ensureTabs_(ss) {
  const created = [];
  Object.keys(TABS).forEach((key) => {
    const name = TABS[key];
    if (key === 'pesajes') return;
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      created.push(name);
    }
    const headers = HEADERS[key];
    const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    const empty = current.every((v) => String(v || '').trim() === '');
    if (empty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });
  return created;
}

function findHeaderRow_(values, headerName) {
  const needle = normalize_(headerName);
  for (let i = 0; i < values.length; i++) {
    if (normalize_(values[i][0]) === needle) return i;
  }
  return -1;
}

function syncBodyLogs_() {
  const ss = getSheet_();
  const sheet = ss.getSheetByName(TABS.pesajes);
  if (!sheet) throw new Error('No existe la pestaña ' + TABS.pesajes);
  const values = sheet.getDataRange().getValues();
  const headerRow = findHeaderRow_(values, 'Fecha');
  if (headerRow < 0) throw new Error('No encontré el encabezado Fecha en Pesajes.');
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 45);
  const cutoffIso = Utilities.formatDate(cutoff, Session.getScriptTimeZone(), 'yyyy-MM-dd');

  const byDate = {};
  for (let i = headerRow + 1; i < values.length; i++) {
    const row = values[i];
    const date = parseDate_(row[0]);
    if (!date || date < cutoffIso) continue;
    const weight = parseNumber_(row[3]);
    const waist = parseNumber_(row[4]);
    let bodyfat = parseNumber_(row[5]);
    if (bodyfat !== null && bodyfat > 0 && bodyfat <= 1) bodyfat = Math.round(bodyfat * 10000) / 100;
    const notesRaw = row[7] === null || row[7] === undefined ? '' : String(row[7]).trim();
    const notes = notesRaw && notesRaw.indexOf('#ERROR!') < 0 ? notesRaw : '';
    let steps = null;
    const stepsMatch = String(row[8] || '').match(/(\d[\d.,]*)\s*pasos/i);
    if (stepsMatch) {
      const parsedSteps = Number(stepsMatch[1].replace(/[.,]/g, ''));
      if (Number.isFinite(parsedSteps)) steps = Math.round(parsedSteps);
    }
    if (weight === null && waist === null && bodyfat === null && !steps && !notes) continue;
    const payload = { date: date, source: 'gemini_sheet', updated_at: new Date().toISOString() };
    if (weight !== null && weight > 0) payload.weight_kg = weight;
    if (waist !== null && waist > 0) payload.waist_cm = waist;
    if (bodyfat !== null && bodyfat > 0) payload.bodyfat_pct = bodyfat;
    if (steps !== null) payload.steps = steps;
    if (notes) payload.notes = notes.slice(0, 500);
    byDate[date] = payload;
  }

  const uid = getUserId_();
  const rows = Object.keys(byDate).map((date) => Object.assign({ user_id: uid }, byDate[date]));
  if (!rows.length) return 0;
  // PostgREST exige que todos los objetos de un mismo lote tengan las mismas claves.
  // Agrupamos por firma de claves para no mandar campos ausentes como null y pisar datos.
  const batches = {};
  rows.forEach((row) => {
    const key = Object.keys(row).sort().join('|');
    if (!batches[key]) batches[key] = [];
    batches[key].push(row);
  });
  Object.keys(batches).forEach((key) => {
    supaFetch_('/rest/v1/body_logs?on_conflict=user_id,date', 'post', batches[key], 'resolution=merge-duplicates,return=minimal');
  });
  return rows.length;
}

function mapDayKey_(value) {
  const n = normalize_(value);
  if (n.indexOf('torso a') >= 0 || n.indexOf('lunes') >= 0) return 'torso_a';
  if (n.indexOf('pierna a') >= 0 || n.indexOf('martes') >= 0) return 'pierna_a';
  if (n.indexOf('torso b') >= 0 || n.indexOf('jueves') >= 0) return 'torso_b';
  if (n.indexOf('pierna b') >= 0 || n.indexOf('viernes') >= 0) return 'pierna_b';
  return null;
}

function mapField_(value) {
  const n = normalize_(value);
  if (!n) return null;
  if (n.indexOf('peso') >= 0 || n === 'kg' || n.indexOf('carga') >= 0) return 'target_weight_kg';
  if (n.indexOf('series') >= 0 || n === 'sets') return 'target_sets';
  if (n.indexOf('reps_min') >= 0 || n.indexOf('reps min') >= 0) return 'target_reps_min';
  if (n.indexOf('reps_max') >= 0 || n.indexOf('reps max') >= 0) return 'target_reps_max';
  if (n.indexOf('nota') >= 0 || n === 'notes') return 'notes';
  return null;
}

function syncAudits_() {
  const ss = getSheet_();
  const sheet = ss.getSheetByName(TABS.auditorias);
  if (!sheet) return 0;
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return 0;
  const headers = values[0].map((h) => normalize_(h));
  const col = (name) => headers.indexOf(normalize_(name));
  const cFecha = col('Fecha');
  const cSemana = col('Semana');
  const cAnalisis = col('Análisis');
  const cDia = col('Día');
  const cEjercicio = col('Ejercicio');
  const cCampo = col('Campo');
  const cDesde = col('Desde');
  const cHasta = col('Hasta');
  const cMotivo = col('Motivo');
  if ([cFecha, cSemana, cAnalisis, cDia, cEjercicio, cCampo, cDesde, cHasta, cMotivo].some((i) => i < 0)) {
    throw new Error('La pestaña Auditorías no tiene todas las columnas esperadas.');
  }

  const groups = {};
  let currentDate = null;
  let currentWeek = '';
  let currentAnalysis = '';
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const rowDate = parseDate_(row[cFecha]);
    const rowWeek = String(row[cSemana] || '').trim();
    const rowAnalysis = String(row[cAnalisis] || '').trim();
    if (rowDate) {
      if (rowDate !== currentDate) currentAnalysis = '';
      currentDate = rowDate;
    }
    if (rowWeek) {
      if (rowWeek !== currentWeek) currentAnalysis = '';
      currentWeek = rowWeek;
    }
    if (rowAnalysis) currentAnalysis = rowAnalysis;
    const day = mapDayKey_(row[cDia]);
    const exercise = String(row[cEjercicio] || '').trim();
    const field = mapField_(row[cCampo]);
    const fromValue = row[cDesde] === null || row[cDesde] === undefined ? '' : String(row[cDesde]).trim();
    const toValue = row[cHasta] === null || row[cHasta] === undefined ? '' : String(row[cHasta]).trim();
    const rationale = row[cMotivo] === null || row[cMotivo] === undefined ? '' : String(row[cMotivo]).trim();
    if (!currentDate || !currentWeek) continue;
    const key = currentDate + '|' + currentWeek;
    if (!groups[key]) groups[key] = { date: currentDate, week: currentWeek, analysis: '', changes: [] };
    if (currentAnalysis) groups[key].analysis = currentAnalysis;
    if (exercise && field && toValue && day) {
      const change = {
        day_key: day,
        exercise_ref: exercise,
        field: field,
        from_value: fromValue,
        to_value: toValue,
        rationale: rationale,
        status: 'proposed'
      };
      const changeKey = day + '|' + exercise + '|' + field;
      const existing = groups[key].changes.find((c) => (c.day_key + '|' + c.exercise_ref + '|' + c.field) === changeKey);
      if (existing) Object.assign(existing, change);
      else groups[key].changes.push(change);
    }
  }

  let inserted = 0;
  Object.keys(groups).forEach((key) => {
    const group = groups[key];
    if (!group.analysis && !group.changes.length) return;
    const sourceKey = 'gemini:' + group.date + ':' + group.week + ':' + hash_(group.analysis + JSON.stringify(group.changes));
    const review = {
      user_id: getUserId_(),
      week_label: group.week + ' · ' + group.date,
      period_start: group.date,
      period_end: group.date,
      analysis: group.analysis || 'Auditoría de Gemini sin texto de análisis.',
      status: 'proposed',
      created_by: 'gemini',
      source_key: sourceKey
    };
    const created = supaFetch_('/rest/v1/weekly_reviews?on_conflict=source_key', 'post', review, 'resolution=ignore-duplicates,return=representation');
    if (!created || !created.length) return;
    const reviewId = created[0].id;
    if (group.changes.length) {
      const changes = group.changes.map((ch) => Object.assign({ review_id: reviewId }, ch));
      supaFetch_('/rest/v1/review_changes', 'post', changes, 'return=minimal');
    }
    inserted++;
  });
  return inserted;
}

function fetchRecentSessions_(days) {
  const uid = getUserId_();
  const since = new Date();
  since.setDate(since.getDate() - days);
  const sinceIso = Utilities.formatDate(since, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const sessions = supaFetch_('/rest/v1/sessions?select=id,date,day_key,duration_min,notes&user_id=eq.' + uid + '&date=gte.' + sinceIso + '&order=date.desc') || [];
  if (!sessions.length) return { sessions: [], sets: [] };
  const ids = sessions.map((s) => s.id).filter(Boolean);
  let sets = [];
  if (ids.length) {
    sets = supaFetch_('/rest/v1/session_sets?select=session_id,exercise_ref,set_index,reps,weight_kg,rir,done&session_id=in.(' + ids.join(',') + ')&order=session_id.asc,set_index.asc') || [];
  }
  return { sessions: sessions, sets: sets };
}

function setTextColumns_(sheet, columns) {
  const rows = Math.max(sheet.getMaxRows(), 1);
  columns.forEach((col) => {
    sheet.getRange(1, col, rows, 1).setNumberFormat('@');
  });
}

function writeSessions_(ss, data) {
  const sheet = ss.getSheetByName(TABS.sesiones);
  if (!sheet) return;
  const bySession = {};
  data.sessions.forEach((s) => { bySession[s.id] = s; });
  const rows = [HEADERS.sesiones];
  data.sets.forEach((set) => {
    const session = bySession[set.session_id];
    if (!session) return;
    rows.push([
      session.date || '',
      session.day_key || '',
      set.exercise_ref || '',
      set.set_index || '',
      set.reps === null || set.reps === undefined ? '' : set.reps,
      set.weight_kg === null || set.weight_kg === undefined ? '' : set.weight_kg,
      set.rir || '',
      session.notes || ''
    ]);
  });
  setTextColumns_(sheet, [1, 2, 3, 7, 8]); // Fecha, Día, Ejercicio, RIR, Notas
  sheet.clearContents();
  if (rows.length) sheet.getRange(1, 1, rows.length, HEADERS.sesiones.length).setValues(rows);
  sheet.setFrozenRows(1);
}

function lastActualByExercise_(data) {
  const bySession = {};
  data.sessions.forEach((s) => { bySession[s.id] = s; });
  const out = {};
  data.sets.forEach((set) => {
    const session = bySession[set.session_id];
    if (!session || !session.date) return;
    const key = normalize_(set.exercise_ref);
    if (!key) return;
    const current = out[key];
    if (!current || String(session.date) > String(current.date)) {
      out[key] = { date: session.date, weight: Number(set.weight_kg) || 0, reps: [] };
    }
    if (String(session.date) === String(out[key].date)) {
      out[key].weight = Math.max(out[key].weight, Number(set.weight_kg) || 0);
      out[key].reps.push(set.reps || 0);
    }
  });
  return out;
}

function matchLastActual_(name, lastMap) {
  const n = normalize_(name);
  let best = null;
  Object.keys(lastMap).forEach((key) => {
    if (key.indexOf(n) >= 0 || n.indexOf(key) >= 0) {
      if (!best || String(lastMap[key].date) > String(best.date)) best = lastMap[key];
    }
  });
  return best;
}

function writeRoutine_(ss, data) {
  const sheet = ss.getSheetByName(TABS.estado);
  if (!sheet) return;
  const days = supaFetch_('/rest/v1/routine_days?select=id,day_key,label&order=day_key.asc') || [];
  const exercises = supaFetch_('/rest/v1/routine_exercises?select=day_id,order_key,name,target_sets,target_reps_min,target_reps_max,target_weight_kg,weight_mode,notes&order=order_key.asc') || [];
  const dayById = {};
  days.forEach((d) => { dayById[d.id] = d; });
  const lastMap = lastActualByExercise_(data);
  const rows = [HEADERS.estado];
  const byDay = { torso_a: [], pierna_a: [], torso_b: [], pierna_b: [] };
  exercises.forEach((ex) => {
    const day = dayById[ex.day_id];
    if (!day || !byDay[day.day_key]) return;
    byDay[day.day_key].push(ex);
  });
  ['torso_a', 'pierna_a', 'torso_b', 'pierna_b'].forEach((dayKey) => {
    byDay[dayKey].forEach((ex) => {
      const last = matchLastActual_(ex.name, lastMap);
      rows.push([
        dayKey,
        ex.order_key,
        ex.name,
        ex.target_sets || '',
        ex.target_reps_min !== null && ex.target_reps_max !== null ? ex.target_reps_min + '-' + ex.target_reps_max : '',
        ex.target_weight_kg === null || ex.target_weight_kg === undefined ? '' : ex.target_weight_kg,
        ex.weight_mode || '',
        ex.notes || '',
        last ? last.weight : '',
        last ? last.reps.join('-') : '',
        last ? last.date : ''
      ]);
    });
  });
  setTextColumns_(sheet, [1, 3, 5, 7, 8, 10, 11]); // Día, Ejercicio, Reps, Modo, Notas, Últimas reps, Fecha último
  sheet.clearContents();
  if (rows.length) sheet.getRange(1, 1, rows.length, HEADERS.estado.length).setValues(rows);
  sheet.setFrozenRows(1);
}

function writeLog_(ss, status, message) {
  try {
    const sheet = ss.getSheetByName(TABS.log);
    if (!sheet) return;
    setTextColumns_(sheet, [3]); // Detalle
    sheet.appendRow([new Date(), status, String(message || '').slice(0, 800)]);
    const maxRows = sheet.getMaxRows();
    if (maxRows > 101) sheet.deleteRows(2, maxRows - 101);
    sheet.setFrozenRows(1);
  } catch (_) {}
}

function syncAll() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return;
  const started = new Date();
  try {
    const ss = getSheet_();
    ensureTabs_(ss);
    const bodyCount = syncBodyLogs_();
    const auditCount = syncAudits_();
    const data = fetchRecentSessions_(28);
    writeSessions_(ss, data);
    writeRoutine_(ss, data);
    writeLog_(ss, 'OK', 'Pesajes: ' + bodyCount + ' · Auditorías: ' + auditCount + ' · Sesiones: ' + data.sessions.length + ' · ' + started.toISOString());
  } catch (err) {
    try {
      const ss = getSheet_();
      ensureTabs_(ss);
      writeLog_(ss, 'ERROR', err && err.message ? err.message : String(err));
    } catch (_) {}
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function configurar() {
  const ui = SpreadsheetApp.getUi();
  const url = ui.prompt('Forma', 'Supabase URL:', ui.ButtonSet.OK_CANCEL);
  if (url.getSelectedButton() !== ui.Button.OK) return;
  const secret = ui.prompt('Forma', 'Supabase secret (sb_secret_...):', ui.ButtonSet.OK_CANCEL);
  if (secret.getSelectedButton() !== ui.Button.OK) return;
  const ident = ui.prompt('Forma', 'Email de Forma o User ID (uuid):', ui.ButtonSet.OK_CANCEL);
  if (ident.getSelectedButton() !== ui.Button.OK) return;
  const identValue = ident.getResponseText().trim();
  setProp_('SUPABASE_URL', url.getResponseText().trim() || DEFAULT_SUPABASE_URL);
  setProp_('SUPABASE_SECRET', secret.getResponseText().trim());
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identValue);
  if (isUuid) {
    setProp_('FORMA_USER_ID', identValue);
    PropertiesService.getScriptProperties().deleteProperty('FORMA_USER_EMAIL');
  } else {
    setProp_('FORMA_USER_EMAIL', identValue);
    PropertiesService.getScriptProperties().deleteProperty('FORMA_USER_ID');
  }
  ui.alert('Forma', 'Configuración guardada. Ahora ejecutá probarConexion() o instalarTrigger().', ui.ButtonSet.OK);
}

function probarConexion() {
  const ui = SpreadsheetApp.getUi();
  try {
    const uid = getUserId_();
    const days = supaFetch_('/rest/v1/routine_days?select=day_key&limit=1', 'get');
    ui.alert('Forma', 'Conexión OK. Usuario: ' + uid + '. Rutina: ' + JSON.stringify(days), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Forma', 'Error: ' + (err && err.message ? err.message : err), ui.ButtonSet.OK);
  }
}

function instalarTrigger() {
  ensureTabs_(getSheet_());
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach((t) => {
    if (t.getHandlerFunction() === 'syncAll') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncAll').timeBased().everyMinutes(10).create();
  SpreadsheetApp.getUi().alert('Forma', 'Sincronización automática cada 10 minutos instalada.', SpreadsheetApp.getUi().ButtonSet.OK);
}

function verUltimoLog() {
  const ss = getSheet_();
  const sheet = ss.getSheetByName(TABS.log);
  if (!sheet || sheet.getLastRow() < 2) {
    SpreadsheetApp.getUi().alert('Forma', 'Todavía no hay registros de sincronización.', SpreadsheetApp.getUi().ButtonSet.OK);
    return;
  }
  const last = sheet.getRange(sheet.getLastRow(), 1, 1, 3).getValues()[0];
  SpreadsheetApp.getUi().alert('Forma', 'Último: ' + last.join(' · '), SpreadsheetApp.getUi().ButtonSet.OK);
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Forma')
    .addItem('Sincronizar ahora', 'syncAll')
    .addItem('Instalar sincronización cada 10 min', 'instalarTrigger')
    .addItem('Configurar', 'configurar')
    .addItem('Probar conexión', 'probarConexion')
    .addItem('Ver último log', 'verUltimoLog')
    .addToUi();
}

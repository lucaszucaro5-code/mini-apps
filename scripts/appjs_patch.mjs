// Aplica las cirugías a app.js (login+sync Supabase, versión dinámica, sin foto UI).
// Idempotente. Ejecutar: node scripts/appjs_patch.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'app.js');
const SUPA = fs.readFileSync(path.join(ROOT, 'scripts', 'appjs_supa.js'), 'utf8').trimEnd();
const STATUS = fs.readFileSync(path.join(ROOT, 'scripts', 'appjs_status.js'), 'utf8').trimEnd();
const SYNC = fs.readFileSync(path.join(ROOT, 'scripts', 'appjs_sync.js'), 'utf8').trimEnd();
const BINDINGS = fs.readFileSync(path.join(ROOT, 'scripts', 'appjs_bindings.js'), 'utf8').trimEnd();

let text = fs.readFileSync(FILE, 'utf8');
if (text.includes('function syncWithSupabase')) {
  console.log('SKIP: parche ya aplicado (syncWithSupabase ya existe en app.js).');
  process.exit(0);
}

// 1) reemplazos de nombres (a nivel texto)
text = text.split('syncWithSheets').join('syncWithSupabase');
text = text.split('getSyncToken()').join('supaLoggedIn()');
text = text.split('function supaLoggedIn() {').join('function getSyncToken() {');

const lines = text.split(/\r?\n/);
const failures = [];
function assertIncludes(idx0, needle, label) {
  const actual = lines[idx0];
  if (actual === undefined || !actual.includes(needle)) {
    failures.push(`[${label}] línea ${idx0 + 1} no contiene "${needle}": "${actual}"`);
    return false;
  }
  return true;
}

const ops = [];
function replace(start, end, newLines, label, asserts = []) {
  for (const a of asserts) a();
  ops.push({ start, end, label, newLines: Array.isArray(newLines) ? newLines : newLines.split(/\r?\n/) });
}
function del(start, end, label, asserts = []) {
  for (const a of asserts) a();
  ops.push({ start, end, label, newLines: [] });
}

// 2) operaciones por rango (0-based, end exclusivo, descendente)
// updateSyncStatusUI (líneas 951-1018)
replace(950, 1018, STATUS, 'updateSyncStatusUI', [
  () => assertIncludes(950, 'function updateSyncStatusUI', 'status start'),
  () => assertIncludes(1017, '  }', 'status end'),
]);

// syncWithSupabase (líneas 1020-1127)
replace(1019, 1127, SYNC, 'syncWithSupabase', [
  () => assertIncludes(1019, 'async function syncWithSupabase', 'sync start'),
  () => assertIncludes(1126, '  }', 'sync end'),
]);

// setupPhotoMockUI (líneas 1581-1615)
del(1580, 1615, 'setupPhotoMockUI', [
  () => assertIncludes(1580, 'PHOTO UI (LOCAL PREVIEW ONLY)', 'photo start'),
  () => assertIncludes(1615, 'SERVICE WORKER & CACHE RESET', 'photo end'),
]);

// bindings del sync sheet (líneas 1699-1743)
replace(1698, 1743, BINDINGS, 'sync sheet bindings', [
  () => assertIncludes(1698, "syncSheet = document.getElementById('sync-sheet')", 'bindings start'),
  () => assertIncludes(1742, 'btn-force-app-update', 'bindings end'),
]);

// subtitle de Home (líneas 509-510)
replace(508, 510, [
  '    document.getElementById(\'home-subtitle\').textContent =',
  '      `${formatDateDisplay(todayIso)} · Plan Sistema Maestro${PLAN_VERSION ? \' \' + PLAN_VERSION : \'\'} · Sem ${weekNum}`;',
], 'home subtitle', [
  () => assertIncludes(508, "home-subtitle", 'subtitle'),
]);

if (failures.length) {
  console.error('ABORTADO — límites no coinciden:');
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}

ops.sort((a, b) => b.start - a.start);
for (const op of ops) {
  lines.splice(op.start, op.end - op.start, ...op.newLines);
}
text = lines.join('\n');

// 3) reemplazos de texto
const swaps = [
  ['setupPhotoMockUI();', ''],
  ['// Constantes Protocolo Sistema Maestro v7.1', '// Constantes Protocolo Sistema Maestro (valores por defecto; el plan oficial llega de Forma Cloud)'],
  ['// ==================== DATOS NUTRICIÓN v7.1 ====================', '// ==================== DATOS NUTRICIÓN ===================='],
];
for (const [from, to] of swaps) {
  if (text.includes(from)) text = text.split(from).join(to);
}

// 4) insertar bloque Supabase tras DEFAULT_SYNC_URL
const marker = '  const DEFAULT_SYNC_URL = \'\';';
if (!text.includes(marker)) {
  console.error('ABORTADO: no se encontró DEFAULT_SYNC_URL.');
  process.exit(1);
}
text = text.split(marker).join(marker + '\n\n' + SUPA);

fs.writeFileSync(FILE, text, 'utf8');
console.log(`PATCH OK: app.js (${ops.length} operaciones, bloque Supabase insertado).`);

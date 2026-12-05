// Aplica las cirugías planificadas a gym/index.html (Spotify out, versión dinámica,
// 3 capas, propuestas semanales, sesiones a Supabase). Idempotente: si ya fue
// aplicado, aborta con mensaje claro. Ejecutar: node scripts/gym_patch.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'gym', 'index.html');
const SECTION13 = fs.readFileSync(path.join(ROOT, 'scripts', 'gym_section13.js'), 'utf8');

let text = fs.readFileSync(FILE, 'utf8');
if (!text.includes('SPOTIFY')) {
  console.log('SKIP: parche ya aplicado (no queda "SPOTIFY" en gym/index.html).');
  process.exit(0);
}
const lines = text.split(/\r?\n/);

const failures = [];
function assertLine(idx0, expected, label) {
  const actual = lines[idx0];
  if (actual === undefined || actual !== expected) {
    failures.push(`[${label}] esperado en línea ${idx0 + 1}:\n  "${expected}"\n  encontrado: "${actual}"`);
    return false;
  }
  return true;
}
function assertIncludes(idx0, needle, label) {
  const actual = lines[idx0];
  if (actual === undefined || !actual.includes(needle)) {
    failures.push(`[${label}] línea ${idx0 + 1} no contiene "${needle}": "${actual}"`);
    return false;
  }
  return true;
}

// ---- 1) límite dinámico del CSS de Spotify (.sp-panel.active + su '}') ----
const cssStart = 280; // línea 281 (0-based)
assertIncludes(cssStart, 'Spotify Collapsible Drawer', 'css spotify start');
let cssEnd = -1;
for (let i = cssStart; i < lines.length; i++) {
  if (lines[i].includes('.sp-panel.active')) {
    for (let j = i; j < lines.length; j++) {
      if (lines[j].trim() === '}') { cssEnd = j; break; }
    }
    break;
  }
}
if (cssEnd < 0) failures.push('[css spotify end] no se encontró el cierre del bloque');

// ---- 2) operaciones por rango (0-based, end exclusivo), descendente ----
const ops = [];
function del(start, end, label, asserts = []) {
  for (const a of asserts) a();
  ops.push({ start, end, label, newLines: [] });
}
function replace(start, end, newLines, label, asserts = []) {
  for (const a of asserts) a();
  ops.push({ start, end, label, newLines: Array.isArray(newLines) ? newLines : newLines.split(/\r?\n/) });
}

// CSS vars
del(32, 34, 'css vars dark', [() => assertIncludes(32, '--spotify', 'vars dark')]);
del(59, 61, 'css vars light', [() => assertIncludes(59, '--spotify', 'vars light')]);
del(252, 256, 'css spotify-mini btn', [() => assertIncludes(252, '.hud-btn.spotify-mini', 'spotify-mini')]);
del(cssStart, cssEnd + 1, 'css spotify block');

// HTML
del(1332, 1333, 'html hud sp btn', [() => assertIncludes(1332, 'sp-drawer-toggle', 'hud sp')]);
del(1340, 1404, 'html spotify section', [
  () => assertIncludes(1340, 'Spotify Widget', 'html start'),
  () => assertLine(1403, '    </section>', 'html end'),
]);

// JS estado
del(2293, 2294, 'js SPOTIFY_KEY', [() => assertIncludes(2293, 'SPOTIFY_KEY', 'SPOTIFY_KEY')]);
del(2390, 2391, 'js DEFAULT_SPOTIFY_CLIENT_ID', [() => assertIncludes(2390, 'DEFAULT_SPOTIFY_CLIENT_ID', 'spotify client id')]);
{
  let s = 2472; // línea 2473 (0-based)
  if (lines[2471] && /spotify/i.test(lines[2471])) s = 2471;
  del(s, 2505, 'js spotify cfg', [
    () => assertIncludes(2473, 'function loadSpotifyCfg', 'loadSpotifyCfg'),
    () => assertIncludes(2504, 'let spotifyCfg = loadSpotifyCfg()', 'let spotifyCfg'),
  ]);
}
del(4025, 4028, 'js sección 10 headers', [() => assertIncludes(4026, '10. SPOTIFY WIDGET', 'sec10 header')]);
del(4037, 4338, 'js sección 10 body', [
  () => assertIncludes(4038, 'const spDrawer', 'sec10 body start'),
  () => { if (lines[4337] && lines[4337].trim() !== '') failures.push(`[sec10 body end] línea 4338 no está en blanco: "${lines[4337]}"`); },
  () => assertIncludes(4339, '11. GOOGLE SHEETS', 'sec11 header'),
]);
// init (incluye la limpieza de las líneas de Spotify)
replace(4613, 4634, [
  '      function init() {',
  '        updateSyncStatusUI();',
  '        updateHistoryCount();',
  '        crossDayLoadSync();',
  '        renderWorkoutClock();',
  '        renderRestBar();',
  '        renderActiveView();',
  '        if (supaLoggedIn() && navigator.onLine) {',
  '          fetchPlanFromSupabase().then((ok) => { if (ok) applyPlanToState(); });',
  '          fetchWeeklyReviews();',
  '        }',
  '      }',
], 'init', [
  () => assertIncludes(4613, 'function init()', 'init start'),
  () => assertIncludes(4620, 'activateSpTab', 'init spotify dentro del rango'),
  () => assertLine(4633, '      }', 'init end'),
]);
replace(2594, 2600, [
  '            if (!bestSource) {',
  '              const planEx = planBaselineFor(ex);',
  '              if (planEx && planEx.weight !== undefined && planEx.weight !== null) {',
  '                bestSource = { weight: planEx.weight, weightMode: planEx.weightMode };',
  '              }',
  '            }',
], 'crossDay ghost -> plan', [
  () => assertLine(2594, '            if (!bestSource) {', 'crossDay start'),
  () => assertLine(2599, '            }', 'crossDay end'),
]);

// computeOverloadSuggestion: borrar función completa (2611-2664, 1-based 2612-2664)
del(2610, 2664, 'computeOverloadSuggestion', [
  () => assertIncludes(2611, 'function computeOverloadSuggestion', 'overload start'),
  () => assertIncludes(2665, 'WAKE LOCK', 'overload end'),
]);

// ghost box: coach -> planEx
replace(3220, 3221, ['        // Ghost (último registro, solo informativo) — la sobrecarga la propone la revisión semanal'],
  'ghost comment', [() => assertLine(3220, '        // Ghost & Overload Coach Box', 'ghost comment')]);
replace(3222, 3223, ['        const planEx = planBaselineFor(ex);'],
  'coach -> planEx', [() => assertLine(3222, '        const coach = computeOverloadSuggestion(ex, exactGhost);', 'coach line')]);
replace(3257, 3277, [
  '        const deltaRow = document.createElement(\'div\');',
  '        deltaRow.className = \'delta-pill maintain\';',
  '        const deltaSpan = document.createElement(\'span\');',
  '        deltaSpan.textContent = planEx',
  '          ? \'📌 Plan oficial: \' + (planEx.sets_expr || \'\') + (planEx.target_weight_expr ? \' · \' + planEx.target_weight_expr : \'\')',
  '          : (\'📌 Referencia: \' + (ex.refS7 || \'Base Sistema Maestro\'));',
  '        deltaRow.appendChild(deltaSpan);',
], 'deltaRow -> plan reference', [
  () => assertLine(3257, '        const deltaRow = document.createElement(\'div\');', 'deltaRow start'),
  () => assertLine(3276, '        ghostBox.appendChild(deltaRow);', 'deltaRow end'),
]);

// updateSyncStatusUI
replace(4465, 4481, [
  '      function updateSyncStatusUI() {',
  '        const badge = document.getElementById(\'app-version-badge\');',
  '        const box = document.getElementById(\'sync-status-box\');',
  '        const ver = planVersionLabel();',
  '        if (badge) badge.textContent = ver ? \'· \' + ver : \'\';',
  '        if (box) {',
  '          if (supaLoggedIn()) {',
  '            box.innerHTML = \'<strong>Forma Cloud conectado.</strong> Plan: \' + (ver || \'local\') + \'. Los cambios se sincronizan al abrir con internet.\';',
  '          } else {',
  '            box.innerHTML = \'<strong>Sin sesión.</strong> Conectá tu cuenta desde la app principal (Home → píldora de sync) para bajar el plan oficial y las revisiones.\';',
  '          }',
  '        }',
  '      }',
], 'updateSyncStatusUI', [
  () => assertIncludes(4465, 'function updateSyncStatusUI', 'statusUI start'),
  () => assertLine(4480, '      }', 'statusUI end'),
]);

// sync bindings (modal)
replace(4582, 4610, [
  '      const syncModal = document.getElementById(\'sync-modal\');',
  '      document.getElementById(\'open-sync-btn\').addEventListener(\'click\', () => {',
  '        updateSyncStatusUI();',
  '        syncModal.classList.add(\'open\');',
  '      });',
  '      document.getElementById(\'close-sync-btn\').addEventListener(\'click\', () => {',
  '        syncModal.classList.remove(\'open\');',
  '      });',
  '      document.getElementById(\'sync-now-btn\').addEventListener(\'click\', async () => {',
  '        updateSyncStatusUI();',
  '        if (!supaLoggedIn()) { showToast(\'Conectá tu cuenta en la app principal (Home → píldora de sync).\'); return; }',
  '        const ok = await fetchPlanFromSupabase();',
  '        if (ok) { applyPlanToState(); fetchWeeklyReviews(); showToast(\'Plan actualizado (\' + planVersionLabel() + \')\'); }',
  '        else showToast(\'Sin conexión con Forma Cloud\');',
  '      });',
  '      document.getElementById(\'sync-logout-btn\').addEventListener(\'click\', () => {',
  '        supaLogout();',
  '        updateSyncStatusUI();',
  '        syncModal.classList.remove(\'open\');',
  '        showToast(\'Sesión cerrada\');',
  '      });',
  '      document.getElementById(\'apply-pending-sync-btn\').addEventListener(\'click\', () => {',
  '        if (pendingSyncPayload) applySheetsPayload(pendingSyncPayload);',
  '      });',
], 'sync bindings', [
  () => assertIncludes(4582, "syncModal = document.getElementById('sync-modal')", 'bindings start'),
  () => assertIncludes(4606, 'apply-pending-sync-btn', 'bindings end'),
]);

if (failures.length) {
  console.error('ABORTADO — límites no coinciden:');
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}

// aplicar descendente
ops.sort((a, b) => b.start - a.start);
for (const op of ops) {
  lines.splice(op.start, op.end - op.start, ...op.newLines);
}
text = lines.join('\n');

// ---- 4) reemplazos de texto (strings exactos) ----
const swaps = [
  ['<meta name="apple-mobile-web-app-title" content="Gym v7.1">', '<meta name="apple-mobile-web-app-title" content="Gym">'],
  ['Gym Tracker <span id="app-version-badge">· v7.1</span>', 'Gym Tracker <span id="app-version-badge"></span>'],
  ['<p id="day-subtitle">Sistema Maestro v7.1 · Blindaje C1-C3 activo</p>', '<p id="day-subtitle">Sistema Maestro · Blindaje C1-C3 activo</p>'],
  ['Catálogo Sistema Maestro (v7.1 + Extras):', 'Catálogo Sistema Maestro + Extras:'],
  ['<h3 id="sync-title">🔄 Sync Automático Sistema Maestro</h3>', '<h3 id="sync-title">🔄 Forma Cloud (Supabase)</h3>'],
  [
    '        Al abrir la app con internet, inspecciona tu Google Sheets más reciente (<code>Sistema Maestro v...</code>). Si no cambió el contenido, no toca nada; si detecta una nueva versión (ej. <code>v7.2</code>) o una actualización semanal de sobrecarga progresiva, actualiza tus objetivos automáticamente.',
    '        Al abrir con internet, baja la versión vigente del Sistema Maestro y las revisiones semanales pendientes. La sesión se guarda offline y se sincroniza cuando vuelve la señal.',
  ],
  ['        Estado: Sin configurar (usando base local v7.1)', '        Estado: sin conexión a Forma Cloud.'],
  [
    '      <div style="font-size:12px;font-weight:750;margin-bottom:4px;">URL de tu Google Apps Script (<code>/exec</code>):</div>\n      <div class="sp-input-row" style="margin-bottom:10px;">\n        <input class="text-input" id="sync-url-input" type="url" placeholder="https://script.google.com/macros/s/.../exec" />\n        <button class="hud-btn primary" id="sync-save-btn" type="button">Guardar</button>\n      </div>',
    '',
  ],
  [
    '        <button class="big-btn primary" id="sync-now-btn" type="button">🔄 Inspeccionar Sheets ahora</button>',
    '        <button class="big-btn primary" id="sync-now-btn" type="button">🔄 Actualizar plan ahora</button>\n        <button class="big-btn" id="sync-logout-btn" type="button">Cerrar sesión</button>',
  ],
  ["subtitle: 'Sistema Maestro v7.1 · Blindaje C1-C3 y Straps obligatorios',", "subtitle: 'Sistema Maestro · Blindaje C1-C3 y Straps obligatorios',"],
  ["subtitle: 'Sistema Maestro v7.1 · Cuádriceps, Femorales, Estabilidad BIT y Core',", "subtitle: 'Sistema Maestro · Cuádriceps, Femorales, Estabilidad BIT y Core',"],
  ["subtitle: 'Sistema Maestro v7.1 · Remo antes del Jalón + Straps obligatorios',", "subtitle: 'Sistema Maestro · Remo antes del Jalón + Straps obligatorios',"],
  ["subtitle: 'Sistema Maestro v7.1 · Glúteo, Isquios, Sóleo y Core anti-rotación',", "subtitle: 'Sistema Maestro · Glúteo, Isquios, Sóleo y Core anti-rotación',"],
  ["const defaults = { url: sharedUrl || DEFAULT_SYNC_URL, version: 'v7.1', lastHash: '', lastSyncIso: '', cachedDays: null };", "const defaults = { url: sharedUrl || DEFAULT_SYNC_URL, version: '', lastHash: '', lastSyncIso: '', cachedDays: null };"],
  ["📌 <strong>Referencia:</strong> ${ex.refS7 || 'Base Sistema Maestro v7.1'}", "📌 <strong>Referencia:</strong> ${ex.refS7 || 'Base Sistema Maestro'}"],
  ["'📋 AUDITORÍA POST-ENTRENO (19:00 hs) — Sistema Maestro v7.1',", "'📋 AUDITORÍA POST-ENTRENO (19:00 hs) — Sistema Maestro',"],
  ["'¿Restaurar los ejercicios, series y pesos base del Sistema Maestro v7.1 para este día?'", "'¿Restaurar los ejercicios, series y pesos base del Sistema Maestro para este día?'"],
  ["showToast('Rutina restaurada a v7.1');", "showToast('Rutina restaurada a la base oficial');"],
  ["syncCfg.version = payload.version || 'v7.1';", "syncCfg.version = payload.version || '';"],
  ['// 1. CATALOGO MAESTRO & RUTINA v7.1 (SPORTCLUB PERGAMINO)', '// 1. CATALOGO MAESTRO & RUTINA (SPORTCLUB PERGAMINO)'],
];
let swapCount = 0;
for (const [from, to] of swaps) {
  if (!text.includes(from)) {
    console.warn('WARN: no encontrado para reemplazar: ' + from.slice(0, 60));
    continue;
  }
  text = text.split(from).join(to);
  swapCount++;
}

// ---- 5) inserción de la sección 13 antes de INIT ----
const marker = '      // ============================================================\n      // 12. INIT (RENDER INMEDIATO SIN BLOQUEOS)';
if (!text.includes(marker)) {
  console.error('ABORTADO: no se encontró el header de INIT para insertar la sección 13.');
  process.exit(1);
}
text = text.split(marker).join(SECTION13.trimEnd() + '\n\n' + marker);

// ---- 6) sesión -> cloud al finalizar ----
const finMarker = '        history.unshift(record);\n        saveHistory();';
if (!text.includes(finMarker)) {
  console.error('ABORTADO: no se encontró el punto de guardado de sesión.');
  process.exit(1);
}
text = text.split(finMarker).join(finMarker + '\n        pushSessionToSupabase(record);');

fs.writeFileSync(FILE, text, 'utf8');
console.log(`PATCH OK: gym/index.html (${ops.length} operaciones de rango, ${swapCount}/${swaps.length} swaps de texto, sección 13 insertada).`);

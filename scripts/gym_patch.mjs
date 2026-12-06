// Aplica las cirugÃ­as planificadas a gym/index.html (Spotify out, versiÃ³n dinÃ¡mica,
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
    failures.push(`[${label}] esperado en lÃ­nea ${idx0 + 1}:\n  "${expected}"\n  encontrado: "${actual}"`);
    return false;
  }
  return true;
}
function assertIncludes(idx0, needle, label) {
  const actual = lines[idx0];
  if (actual === undefined || !actual.includes(needle)) {
    failures.push(`[${label}] lÃ­nea ${idx0 + 1} no contiene "${needle}": "${actual}"`);
    return false;
  }
  return true;
}

// ---- 1) lÃ­mite dinÃ¡mico del CSS de Spotify (.sp-panel.active + su '}') ----
const cssStart = 280; // lÃ­nea 281 (0-based)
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
if (cssEnd < 0) failures.push('[css spotify end] no se encontrÃ³ el cierre del bloque');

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
  let s = 2472; // lÃ­nea 2473 (0-based)
  if (lines[2471] && /spotify/i.test(lines[2471])) s = 2471;
  del(s, 2505, 'js spotify cfg', [
    () => assertIncludes(2473, 'function loadSpotifyCfg', 'loadSpotifyCfg'),
    () => assertIncludes(2504, 'let spotifyCfg = loadSpotifyCfg()', 'let spotifyCfg'),
  ]);
}
del(4025, 4028, 'js secciÃ³n 10 headers', [() => assertIncludes(4026, '10. SPOTIFY WIDGET', 'sec10 header')]);
del(4037, 4338, 'js secciÃ³n 10 body', [
  () => assertIncludes(4038, 'const spDrawer', 'sec10 body start'),
  () => { if (lines[4337] && lines[4337].trim() !== '') failures.push(`[sec10 body end] lÃ­nea 4338 no estÃ¡ en blanco: "${lines[4337]}"`); },
  () => assertIncludes(4339, '11. GOOGLE SHEETS', 'sec11 header'),
]);
// init (incluye la limpieza de las lÃ­neas de Spotify)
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

// computeOverloadSuggestion: borrar funciÃ³n completa (2611-2664, 1-based 2612-2664)
del(2610, 2664, 'computeOverloadSuggestion', [
  () => assertIncludes(2611, 'function computeOverloadSuggestion', 'overload start'),
  () => assertIncludes(2665, 'WAKE LOCK', 'overload end'),
]);

// ghost box: coach -> planEx
replace(3220, 3221, ['        // Ghost (Ãºltimo registro, solo informativo) â€” la sobrecarga la propone la revisiÃ³n semanal'],
  'ghost comment', [() => assertLine(3220, '        // Ghost & Overload Coach Box', 'ghost comment')]);
replace(3222, 3223, ['        const planEx = planBaselineFor(ex);'],
  'coach -> planEx', [() => assertLine(3222, '        const coach = computeOverloadSuggestion(ex, exactGhost);', 'coach line')]);
replace(3257, 3277, [
  '        const deltaRow = document.createElement(\'div\');',
  '        deltaRow.className = \'delta-pill maintain\';',
  '        const deltaSpan = document.createElement(\'span\');',
  '        deltaSpan.textContent = planEx',
  '          ? \'ðŸ“Œ Plan oficial: \' + (planEx.sets_expr || \'\') + (planEx.target_weight_expr ? \' Â· \' + planEx.target_weight_expr : \'\')',
  '          : (\'ðŸ“Œ Referencia: \' + (ex.refS7 || \'Base Sistema Maestro\'));',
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
  '        if (badge) badge.textContent = ver ? \'Â· \' + ver : \'\';',
  '        if (box) {',
  '          if (supaLoggedIn()) {',
  '            box.innerHTML = \'<strong>Forma Cloud conectado.</strong> Plan: \' + (ver || \'local\') + \'. Los cambios se sincronizan al abrir con internet.\';',
  '          } else {',
  '            box.innerHTML = \'<strong>Sin sesiÃ³n.</strong> ConectÃ¡ tu cuenta desde la app principal (Home â†’ pÃ­ldora de sync) para bajar el plan oficial y las revisiones.\';',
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
  '        if (!supaLoggedIn()) { showToast(\'ConectÃ¡ tu cuenta en la app principal (Home â†’ pÃ­ldora de sync).\'); return; }',
  '        const ok = await fetchPlanFromSupabase();',
  '        if (ok) { applyPlanToState(); fetchWeeklyReviews(); showToast(\'Plan actualizado (\' + planVersionLabel() + \')\'); }',
  '        else showToast(\'Sin conexiÃ³n con Forma Cloud\');',
  '      });',
  '      document.getElementById(\'sync-logout-btn\').addEventListener(\'click\', () => {',
  '        supaLogout();',
  '        updateSyncStatusUI();',
  '        syncModal.classList.remove(\'open\');',
  '        showToast(\'SesiÃ³n cerrada\');',
  '      });',
  '      document.getElementById(\'apply-pending-sync-btn\').addEventListener(\'click\', () => {',
  '        if (pendingSyncPayload) applySheetsPayload(pendingSyncPayload);',
  '      });',
], 'sync bindings', [
  () => assertIncludes(4582, "syncModal = document.getElementById('sync-modal')", 'bindings start'),
  () => assertIncludes(4606, 'apply-pending-sync-btn', 'bindings end'),
]);

if (failures.length) {
  console.error('ABORTADO â€” lÃ­mites no coinciden:');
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
  ['Gym Tracker <span id="app-version-badge">Â· v7.1</span>', 'Gym Tracker <span id="app-version-badge"></span>'],
  ['<p id="day-subtitle">Sistema Maestro v7.1 Â· Blindaje C1-C3 activo</p>', '<p id="day-subtitle">Sistema Maestro Â· Blindaje C1-C3 activo</p>'],
  ['CatÃ¡logo Sistema Maestro (v7.1 + Extras):', 'CatÃ¡logo Sistema Maestro + Extras:'],
  ['<h3 id="sync-title">ðŸ”„ Sync AutomÃ¡tico Sistema Maestro</h3>', '<h3 id="sync-title">ðŸ”„ Forma Cloud (Supabase)</h3>'],
  [
    '        Al abrir la app con internet, inspecciona tu Google Sheets mÃ¡s reciente (<code>Sistema Maestro v...</code>). Si no cambiÃ³ el contenido, no toca nada; si detecta una nueva versiÃ³n (ej. <code>v7.2</code>) o una actualizaciÃ³n semanal de sobrecarga progresiva, actualiza tus objetivos automÃ¡ticamente.',
    '        Al abrir con internet, baja la versiÃ³n vigente del Sistema Maestro y las revisiones semanales pendientes. La sesiÃ³n se guarda offline y se sincroniza cuando vuelve la seÃ±al.',
  ],
  ['        Estado: Sin configurar (usando base local v7.1)', '        Estado: sin conexiÃ³n a Forma Cloud.'],
  [
    '      <div style="font-size:12px;font-weight:750;margin-bottom:4px;">URL de tu Google Apps Script (<code>/exec</code>):</div>\n      <div class="sp-input-row" style="margin-bottom:10px;">\n        <input class="text-input" id="sync-url-input" type="url" placeholder="https://script.google.com/macros/s/.../exec" />\n        <button class="hud-btn primary" id="sync-save-btn" type="button">Guardar</button>\n      </div>',
    '',
  ],
  [
    '        <button class="big-btn primary" id="sync-now-btn" type="button">ðŸ”„ Inspeccionar Sheets ahora</button>',
    '        <button class="big-btn primary" id="sync-now-btn" type="button">ðŸ”„ Actualizar plan ahora</button>\n        <button class="big-btn" id="sync-logout-btn" type="button">Cerrar sesiÃ³n</button>',
  ],
  ["subtitle: 'Sistema Maestro v7.1 Â· Blindaje C1-C3 y Straps obligatorios',", "subtitle: 'Sistema Maestro Â· Blindaje C1-C3 y Straps obligatorios',"],
  ["subtitle: 'Sistema Maestro v7.1 Â· CuÃ¡driceps, Femorales, Estabilidad BIT y Core',", "subtitle: 'Sistema Maestro Â· CuÃ¡driceps, Femorales, Estabilidad BIT y Core',"],
  ["subtitle: 'Sistema Maestro v7.1 Â· Remo antes del JalÃ³n + Straps obligatorios',", "subtitle: 'Sistema Maestro Â· Remo antes del JalÃ³n + Straps obligatorios',"],
  ["subtitle: 'Sistema Maestro v7.1 Â· GlÃºteo, Isquios, SÃ³leo y Core anti-rotaciÃ³n',", "subtitle: 'Sistema Maestro Â· GlÃºteo, Isquios, SÃ³leo y Core anti-rotaciÃ³n',"],
  ["const defaults = { url: sharedUrl || DEFAULT_SYNC_URL, version: 'v7.1', lastHash: '', lastSyncIso: '', cachedDays: null };", "const defaults = { url: sharedUrl || DEFAULT_SYNC_URL, version: '', lastHash: '', lastSyncIso: '', cachedDays: null };"],
  ["ðŸ“Œ <strong>Referencia:</strong> ${ex.refS7 || 'Base Sistema Maestro v7.1'}", "ðŸ“Œ <strong>Referencia:</strong> ${ex.refS7 || 'Base Sistema Maestro'}"],
  ["'ðŸ“‹ AUDITORÃA POST-ENTRENO (19:00 hs) â€” Sistema Maestro v7.1',", "'ðŸ“‹ AUDITORÃA POST-ENTRENO (19:00 hs) â€” Sistema Maestro',"],
  ["'Â¿Restaurar los ejercicios, series y pesos base del Sistema Maestro v7.1 para este dÃ­a?'", "'Â¿Restaurar los ejercicios, series y pesos base del Sistema Maestro para este dÃ­a?'"],
  ["showToast('Rutina restaurada a v7.1');", "showToast('Rutina restaurada a la base oficial');"],
  ["syncCfg.version = payload.version || 'v7.1';", "syncCfg.version = payload.version || '';"],
  ['// 1. CATALOGO MAESTRO & RUTINA v7.1 (SPORTCLUB )', '// 1. CATALOGO MAESTRO & RUTINA (SPORTCLUB )'],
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

// ---- 5) inserciÃ³n de la secciÃ³n 13 antes de INIT ----
const marker = '      // ============================================================\n      // 12. INIT (RENDER INMEDIATO SIN BLOQUEOS)';
if (!text.includes(marker)) {
  console.error('ABORTADO: no se encontrÃ³ el header de INIT para insertar la secciÃ³n 13.');
  process.exit(1);
}
text = text.split(marker).join(SECTION13.trimEnd() + '\n\n' + marker);

// ---- 6) sesiÃ³n -> cloud al finalizar ----
const finMarker = '        history.unshift(record);\n        saveHistory();';
if (!text.includes(finMarker)) {
  console.error('ABORTADO: no se encontrÃ³ el punto de guardado de sesiÃ³n.');
  process.exit(1);
}
text = text.split(finMarker).join(finMarker + '\n        pushSessionToSupabase(record);');

fs.writeFileSync(FILE, text, 'utf8');
console.log(`PATCH OK: gym/index.html (${ops.length} operaciones de rango, ${swapCount}/${swaps.length} swaps de texto, secciÃ³n 13 insertada).`);


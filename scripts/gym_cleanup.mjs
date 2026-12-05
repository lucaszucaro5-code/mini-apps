// Limpieza post-auditoría de gym/index.html:
// 1) eliminar puente muerto de Google Sheets (checkSheetsSync/applySheetsPayload/pendingSyncPayload/banner)
// 2) XSS: updateSyncStatusUI sin innerHTML con datos externos
// 3) sesiones idempotentes + cola de reintento
// 4) refresh token en supaFetch
// Idempotente. Ejecutar: node scripts/gym_cleanup.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'gym', 'index.html');

let t = fs.readFileSync(FILE, 'utf8');
const applied = [];
function sub(label, from, to) {
  if (from instanceof RegExp) {
    if (!from.test(t)) { console.warn('WARN no encontrado: ' + label); return; }
    t = t.replace(from, to === undefined ? '' : to);
    applied.push(label);
    return;
  }
  if (!t.includes(from)) { console.warn('WARN no encontrado: ' + label); return; }
  const c = t.split(from).length - 1;
  t = to ? t.split(from).join(to) : t.replace(from, '');
  applied.push(`${label} (${c})`);
}

// --- 1) puente Sheets muerto ---
sub('pendingSyncPayload decl', '      let pendingSyncPayload = null;\n\n', '');
sub('banner HTML', /      <div id="sync-update-banner"[\s\S]*?\n      <\/div>\n/, '');
sub('apply-pending listener', '      document.getElementById(\'apply-pending-sync-btn\').addEventListener(\'click\', () => {\n        if (pendingSyncPayload) applySheetsPayload(pendingSyncPayload);\n      });\n', '');
sub('applySheetsPayload+checkSheetsSync', /      function applySheetsPayload\(payload\) \{[\s\S]*?(?=      const syncModal)/, '');
sub('parseSheetRowToExercise', /      function parseSheetRowToExercise\(row\) \{[\s\S]*?(?=      function updateSyncStatusUI)/, '');
sub('fetchWithTimeout', /      async function fetchWithTimeout\(url, options = \{\}, timeoutMs = 6000\) \{[\s\S]*?\n      \}\n/, '');

// --- 2) XSS en updateSyncStatusUI ---
sub('innerHTML -> DOM', "        if (box) {\n          if (supaLoggedIn()) {\n            box.innerHTML = '<strong>Forma Cloud conectado.</strong> Plan: ' + (ver || 'local') + '. Los cambios se sincronizan al abrir con internet.';\n          } else {\n            box.innerHTML = '<strong>Sin sesión.</strong> Conectá tu cuenta desde la app principal (Home → píldora de sync) para bajar el plan oficial y las revisiones.';\n          }\n        }",
  "        if (box) {\n          box.textContent = '';\n          const strong = document.createElement('strong');\n          strong.textContent = supaLoggedIn() ? 'Forma Cloud conectado. ' : 'Sin sesión. ';\n          box.appendChild(strong);\n          box.appendChild(document.createTextNode(\n            supaLoggedIn()\n              ? 'Plan: ' + (ver || 'local') + '. Los cambios se sincronizan al abrir con internet.'\n              : 'Conectá tu cuenta desde la app principal (Home → píldora de sync) para bajar el plan oficial y las revisiones.'\n          ));\n        }");

// --- 3) banner de revisión arriba de la vista ---
sub('review banner insertBefore', "          const view = document.getElementById('workout-view');\n          const banner = document.getElementById('sync-update-banner');\n          view.insertBefore(box, banner || view.firstChild);",
  "          const view = document.getElementById('workout-view');\n          view.insertBefore(box, view.firstChild);");

// --- 4) refresh token en supaFetch ---
sub('supaFetch refresh', "      async function supaFetch(path, options = {}) {\n        const s = getSupaSession();\n        const headers = Object.assign({ apikey: SUPABASE_PUB, 'Content-Type': 'application/json' }, options.headers || {});\n        if (s && s.access_token) headers.Authorization = 'Bearer ' + s.access_token;\n        const res = await fetch(SUPABASE_URL + path, Object.assign({}, options, { headers }));",
  "      async function supaFetch(path, options = {}) {\n        const s = getSupaSession();\n        if (s && s.access_token && s.refresh_token && s.expires_at && Date.now() >= s.expires_at) {\n          try {\n            const r = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {\n              method: 'POST',\n              headers: { apikey: SUPABASE_PUB, 'Content-Type': 'application/json' },\n              body: JSON.stringify({ refresh_token: s.refresh_token })\n            });\n            const d = await r.json();\n            if (d.access_token) {\n              s.access_token = d.access_token;\n              s.refresh_token = d.refresh_token || s.refresh_token;\n              s.expires_at = Date.now() + ((d.expires_in || 3600) * 1000);\n              try { localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(s)); } catch (_) {}\n            }\n          } catch (_) {}\n        }\n        const headers = Object.assign({ apikey: SUPABASE_PUB, 'Content-Type': 'application/json' }, options.headers || {});\n        if (s && s.access_token) headers.Authorization = 'Bearer ' + s.access_token;\n        const res = await fetch(SUPABASE_URL + path, Object.assign({}, options, { headers }));");

// --- 5) sesiones: idempotencia + cola de reintento ---
sub('pushSessionToSupabase', /      async function pushSessionToSupabase\(record\) \{[\s\S]*?\n      \}\n      window\.addEventListener\('online', flushSessionQueue\);/, '');
sub('pushSessionToSupabase2', /      \/\/ --- SESIONES → FORMA CLOUD ---\n[\s\S]*?(?=\n      \/\/ ============================================================\n      \/\/ 12\. INIT)/,
  "      // --- SESIONES → FORMA CLOUD ---\n      const SESSION_QUEUE_KEY = 'forma_session_queue_v1';\n\n      function enqueueSession(record) {\n        try {\n          const q = JSON.parse(localStorage.getItem(SESSION_QUEUE_KEY) || '[]');\n          const fresh = q.filter((r) => !(r && r.id === record.id));\n          fresh.unshift(record);\n          localStorage.setItem(SESSION_QUEUE_KEY, JSON.stringify(fresh.slice(0, 20)));\n        } catch (_) {}\n      }\n\n      async function pushSessionOnce(record) {\n        if (!supaLoggedIn() || !navigator.onLine) return false;\n        try {\n          const dateIso = (record.isoDate || new Date().toISOString()).slice(0, 10);\n          const sessRes = await supaFetch('/rest/v1/sessions?on_conflict=user_id,date,day_key', {\n            method: 'POST',\n            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },\n            body: JSON.stringify({\n              day_key: record.dayId,\n              date: dateIso,\n              duration_min: record.durationSec ? Math.max(1, Math.round(record.durationSec / 60)) : null,\n              notes: record.notes ? String(record.notes).slice(0, 500) : null,\n              source: 'forma'\n            })\n          });\n          if (!sessRes.ok || !Array.isArray(sessRes.data) || !sessRes.data.length) return false;\n          const sessionId = sessRes.data[0].id;\n          await supaFetch('/rest/v1/session_sets?session_id=eq.' + encodeURIComponent(sessionId), { method: 'DELETE' });\n          const rows = [];\n          (record.exercises || []).forEach((ex) => {\n            (ex.sets || []).forEach((s, i) => {\n              const wNum = (s.weight !== undefined && s.weight !== null) ? Number(s.weight) : NaN;\n              rows.push({\n                session_id: sessionId,\n                exercise_ref: String(ex.name || ex.catId).slice(0, 120),\n                set_index: i + 1,\n                reps: s.reps || null,\n                weight_kg: isNaN(wNum) ? null : wNum,\n                rir: ex.rir || null,\n                done: true\n              });\n            });\n          });\n          if (rows.length) {\n            const ins = await supaFetch('/rest/v1/session_sets', { method: 'POST', body: JSON.stringify(rows) });\n            if (!ins.ok) return false;\n          }\n          return true;\n        } catch (_) {\n          return false;\n        }\n      }\n\n      async function pushSessionToSupabase(record) {\n        const ok = await pushSessionOnce(record);\n        if (ok) {\n          showToast('✅ Sesión sincronizada con Forma Cloud');\n        } else {\n          enqueueSession(record);\n          showToast('Sesión guardada local · se sincronizará sola');\n        }\n      }\n\n      async function flushSessionQueue() {\n        if (!supaLoggedIn() || !navigator.onLine) return;\n        let q = [];\n        try { q = JSON.parse(localStorage.getItem(SESSION_QUEUE_KEY) || '[]'); } catch (_) {}\n        if (!q.length) return;\n        const remaining = [];\n        for (const rec of q) {\n          const ok = await pushSessionOnce(rec);\n          if (!ok) remaining.push(rec);\n        }\n        try { localStorage.setItem(SESSION_QUEUE_KEY, JSON.stringify(remaining)); } catch (_) {}\n      }\n\n      window.addEventListener('online', flushSessionQueue);");

// --- 6) flush de cola al iniciar ---
sub('init flush', "          fetchPlanFromSupabase().then((ok) => { if (ok) applyPlanToState(); });\n          fetchWeeklyReviews();",
  "          fetchPlanFromSupabase().then((ok) => { if (ok) applyPlanToState(); });\n          fetchWeeklyReviews();\n          flushSessionQueue();");

fs.writeFileSync(FILE, t, 'utf8');
console.log('CLEANUP OK: gym/index.html — ' + applied.join(' | '));

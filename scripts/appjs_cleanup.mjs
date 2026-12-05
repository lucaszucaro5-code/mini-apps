// Limpieza post-auditoría de app.js: refresh token en supaFetch + eliminar helpers muertos del sync viejo.
// Idempotente. Ejecutar: node scripts/appjs_cleanup.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'app.js');

let t = fs.readFileSync(FILE, 'utf8');
const applied = [];
function sub(label, from, to) {
  if (!t.includes(from)) { console.warn('WARN no encontrado: ' + label); return; }
  const c = t.split(from).length - 1;
  t = t.split(from).join(to);
  applied.push(`${label} (${c})`);
}

// 1) refresh token
sub('supaFetch refresh', "  async function supaFetch(path, options = {}) {\n    const s = getSupaSession();\n    const headers = Object.assign({ apikey: SUPABASE_PUB, 'Content-Type': 'application/json' }, options.headers || {});\n    if (s && s.access_token) headers.Authorization = 'Bearer ' + s.access_token;\n    const res = await fetch(SUPABASE_URL + path, Object.assign({}, options, { headers }));",
  "  async function supaFetch(path, options = {}) {\n    const s = getSupaSession();\n    if (s && s.access_token && s.refresh_token && s.expires_at && Date.now() >= s.expires_at) {\n      try {\n        const r = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {\n          method: 'POST',\n          headers: { apikey: SUPABASE_PUB, 'Content-Type': 'application/json' },\n          body: JSON.stringify({ refresh_token: s.refresh_token })\n        });\n        const d = await r.json();\n        if (d.access_token) {\n          s.access_token = d.access_token;\n          s.refresh_token = d.refresh_token || s.refresh_token;\n          s.expires_at = Date.now() + ((d.expires_in || 3600) * 1000);\n          try { localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(s)); } catch (_) {}\n        }\n      } catch (_) {}\n    }\n    const headers = Object.assign({ apikey: SUPABASE_PUB, 'Content-Type': 'application/json' }, options.headers || {});\n    if (s && s.access_token) headers.Authorization = 'Bearer ' + s.access_token;\n    const res = await fetch(SUPABASE_URL + path, Object.assign({}, options, { headers }));");

// 2) helpers muertos del sync viejo (verificado sin callers antes de borrar)
const tokenHelpers = "  function getSyncToken() {\n    try {\n      return String(localStorage.getItem(KEYS.syncToken) || '').trim();\n    } catch (_) {\n      return '';\n    }\n  }\n\n  function setSyncToken(tok) {\n    try {\n      localStorage.setItem(KEYS.syncToken, String(tok || '').trim());\n    } catch (_) {}\n  }\n\n";
const urlHelpers = "  function getSyncUrl() {\n    const customUrl = localStorage.getItem(KEYS.syncUrl);\n    if (customUrl && customUrl.trim()) return customUrl.trim();\n    const gymSync = readJsonStorage(KEYS.gymSync, null);\n    if (gymSync && gymSync.url && gymSync.url.trim()) return gymSync.url.trim();\n    return DEFAULT_SYNC_URL;\n  }\n\n  function setSyncUrl(url) {\n    const clean = String(url || '').trim();\n    try { localStorage.setItem(KEYS.syncUrl, clean); } catch (_) {}\n    const gymSync = readJsonStorage(KEYS.gymSync, {});\n    if (gymSync && typeof gymSync === 'object') {\n      gymSync.url = clean || DEFAULT_SYNC_URL;\n      writeJsonStorage(KEYS.gymSync, gymSync);\n    }\n  }\n\n";

if (/\bgetSyncToken\(/.test(t.replace(tokenHelpers, ''))) console.warn('WARN: getSyncToken aún tiene callers');
if (/\bgetSyncUrl\(/.test(t.replace(urlHelpers, ''))) console.warn('WARN: getSyncUrl aún tiene callers');
if (/\bsetSyncToken\(/.test(t.replace(tokenHelpers, ''))) console.warn('WARN: setSyncToken aún tiene callers');
if (/\bsetSyncUrl\(/.test(t.replace(urlHelpers, ''))) console.warn('WARN: setSyncUrl aún tiene callers');

sub('token helpers', tokenHelpers, '');
sub('url helpers', urlHelpers, '');

fs.writeFileSync(FILE, t, 'utf8');
console.log('CLEANUP OK: app.js — ' + applied.join(' | '));

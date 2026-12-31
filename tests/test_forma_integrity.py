"""Automated integrity, PWA offline, inline JS, privacy, and real domain math tests for Forma by Luxx."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

REQUIRED_STORAGE_KEYS = (
    "sm_neat_v7_2_logs",
    "sm_neat_v7_2_today",
    "sm_neat_v7_1_state",
    "sm_gym_state_v1",
    "sm_gym_history_v1",
    "sm_gym_sheets_sync_v1",
    "forma_sync_url_v1",
    "forma_sync_token_v1",
    "forma_sync_queue_v1",
)


def _extract_precache_urls(sw_text: str) -> list[str]:
    array_match = re.search(r"const\s+PRECACHE_URLS\s*=\s*\[(.*?)\];", sw_text, re.DOTALL)
    if not array_match:
        raise AssertionError("No se encontro PRECACHE_URLS en sw.js")
    return re.findall(r"['\"]([^'\"]+)['\"]", array_match.group(1))


class FormaIntegrityTests(unittest.TestCase):
    def test_javascript_and_inline_html_scripts_syntax_valid(self) -> None:
        js_files = [
            REPO_ROOT / "sw.js",
            REPO_ROOT / "app.js",
            REPO_ROOT / "neat" / "app.js",
        ]
        for js in js_files:
            self.assertTrue(js.is_file(), f"Falta archivo JS critico: {js}")
            proc = subprocess.run(
                ["node", "--check", str(js)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
            self.assertEqual(proc.returncode, 0, f"Error de sintaxis JS en {js}:\n{proc.stderr}")

        # Validate inline <script> blocks in index.html, neat/index.html, and gym/index.html (173 KB inline app)
        node_inline_checker = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const files = process.argv.slice(1);
let checked = 0;
for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  const re = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let idx = 0;
  while ((m = re.exec(html)) !== null) {
    idx += 1;
    const code = m[1];
    if (!code.trim()) continue;
    new vm.Script(code, { filename: `${file}#inline-${idx}` });
    checked += 1;
  }
}
if (checked < 1) throw new Error('No se encontraron bloques inline <script> para verificar');
"""
        html_files = [
            str(REPO_ROOT / "index.html"),
            str(REPO_ROOT / "neat" / "index.html"),
            str(REPO_ROOT / "gym" / "index.html"),
        ]
        proc_inline = subprocess.run(
            ["node", "-e", node_inline_checker, *html_files],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        self.assertEqual(proc_inline.returncode, 0, f"Error de sintaxis en <script> inline:\n{proc_inline.stderr}")

    def test_manifests_and_json_files_valid(self) -> None:
        required_manifests = [
            REPO_ROOT / "manifest.json",
            REPO_ROOT / "neat" / "manifest.json",
            REPO_ROOT / "gym" / "manifest.json",
        ]
        for jf in required_manifests:
            self.assertTrue(jf.is_file(), f"Falta manifest PWA requerido: {jf}")

        for jf in REPO_ROOT.rglob("*.json"):
            if any(part in {".git", "node_modules", "migration", "scripts", ".venv"} for part in jf.parts):
                continue
            if jf.name == ".secrets.json":
                continue
            data = json.loads(jf.read_text(encoding="utf-8"))
            self.assertIsInstance(data, (dict, list), f"JSON invalido en {jf}")

    def test_service_worker_precache_urls_all_exist_on_disk(self) -> None:
        sw_text = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        cache_match = re.search(r"const\s+CACHE_NAME\s*=\s*['\"](forma-luxx-v\d+)['\"]", sw_text)
        self.assertIsNotNone(cache_match, "CACHE_NAME en sw.js debe seguir el formato 'forma-luxx-vNN'")

        urls = _extract_precache_urls(sw_text)
        self.assertGreaterEqual(len(urls), 15)

        for rel_url in urls:
            clean = rel_url.lstrip("./")
            target = REPO_ROOT if clean == "" else (REPO_ROOT / clean)
            if rel_url.endswith("/"):
                self.assertTrue(
                    target.is_dir() and (target / "index.html").is_file(),
                    f"Ruta directorio en PRECACHE_URLS sin index.html: {rel_url}",
                )
            else:
                self.assertTrue(target.is_file(), f"Archivo inexistente en PRECACHE_URLS (rompe install offline): {rel_url}")

    def test_service_worker_cache_version_bumped_when_assets_change(self) -> None:
        cur_sw_text = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")
        precache_files: set[str] = set()
        for rel_url in _extract_precache_urls(cur_sw_text):
            clean = rel_url.lstrip("./")
            precache_files.add("index.html" if clean == "" else (f"{clean}index.html" if clean.endswith("/") else clean))

        # Check uncommitted working-tree/staged changes against HEAD first;
        # if clean, check the most recent commit (HEAD~1..HEAD) so committing before verify.ps1 cannot bypass the check.
        wt_proc = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "diff", "--name-only", "HEAD"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if wt_proc.returncode != 0:
            return

        wt_changed = {line.strip().replace("\\", "/") for line in wt_proc.stdout.splitlines() if line.strip()}
        wt_precached = wt_changed & precache_files

        if wt_precached:
            base_ref = "HEAD"
            changed_precached = wt_precached
            newer_sw_text = cur_sw_text
        else:
            last_proc = subprocess.run(
                ["git", "-C", str(REPO_ROOT), "diff", "--name-only", "HEAD~1", "HEAD"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            if last_proc.returncode != 0:
                return
            last_changed = {line.strip().replace("\\", "/") for line in last_proc.stdout.splitlines() if line.strip()}
            changed_precached = last_changed & precache_files
            if not changed_precached:
                return
            base_ref = "HEAD~1"
            newer_sw_text = cur_sw_text

        base_sw = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "show", f"{base_ref}:sw.js"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if base_sw.returncode == 0:
            old_m = re.search(r"const\s+CACHE_NAME\s*=\s*['\"]([^'\"]+)['\"]", base_sw.stdout)
            cur_m = re.search(r"const\s+CACHE_NAME\s*=\s*['\"]([^'\"]+)['\"]", newer_sw_text)
            if old_m and cur_m:
                self.assertNotEqual(
                    old_m.group(1),
                    cur_m.group(1),
                    f"Modificaste {sorted(changed_precached)} respecto a {base_ref} sin incrementar CACHE_NAME en sw.js "
                    f"({cur_m.group(1)}). El iPhone quedaria congelado con el cache anterior.",
                )

    def test_public_repo_privacy_and_protocol_v71_invariants(self) -> None:
        app_js = (REPO_ROOT / "app.js").read_text(encoding="utf-8")

        for key in REQUIRED_STORAGE_KEYS:
            self.assertIn(f"'{key}'", app_js, f"Clave critica de localStorage eliminada o alterada: {key}")

        self.assertRegex(
            app_js,
            r"const\s+DEFAULT_SYNC_URL\s*=\s*['\"]['\"]\s*;",
            "DEFAULT_SYNC_URL debe permanecer vacio en el repo.",
        )
        self.assertRegex(
            app_js,
            r"const\s+SEED_PESAJES\s*=\s*\[\s*\]\s*;",
            "SEED_PESAJES debe permanecer vacio en el repo (sin datos personales).",
        )

        self.assertIn("baseKcal: 2316", app_js)
        self.assertIn("baseProtG: 156.4", app_js)
        self.assertIn("goalWeightKg: 70.7", app_js)
        self.assertIn("goalWaistCm: 83.5", app_js)
        self.assertIn("anchorDate: '2026-09-21'", app_js)

    def test_real_domain_formulas_raw_cooked_swaps_and_neat_physics_in_node(self) -> None:
        node_math_runner = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const [appPath, neatPath] = process.argv.slice(1);
const appSrc = fs.readFileSync(appPath, 'utf8');
const neatSrc = fs.readFileSync(neatPath, 'utf8');

function sliceBlock(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  const e = src.indexOf(endMarker, s);
  if (s < 0 || e < 0) throw new Error(`No se pudo extraer bloque: ${startMarker} .. ${endMarker}`);
  return src.slice(s, e);
}

// 1. Test real Meals functions from app.js inside a minimal DOM harness
const elements = {};
function el(id) {
  if (!elements[id]) elements[id] = { value: '', textContent: '', innerHTML: '', className: '', style: {}, options: [] };
  return elements[id];
}
const mealsSandbox = {
  Intl, Math, Number, String, Array, Object,
  document: { getElementById: el }
};
const constantsCode = sliceBlock(appSrc, 'const fmtInt =', '// ==================== STATE ====================');
const parseHelperMatch = appSrc.match(/function parseOptionalNum\([\s\S]*?\n  \}/);
const escMatch = appSrc.match(/function escHtml\([\s\S]*?\n  \}/);
const rawCookedCode = sliceBlock(appSrc, 'function getCurrentCookingFactor()', 'function handleSaveFactor()');
const swapCode = sliceBlock(appSrc, 'function calcPartialSwap()', 'function handleSaveSwapAsEquivalence()');

if (!parseHelperMatch || !escMatch) throw new Error('Faltan helpers parseOptionalNum / escHtml en app.js');

const mealsScript = `
  ${constantsCode}
  let rcMode = 'factor';
  let factors = DEFAULT_FACTORS.slice();
  ${escMatch[0]}
  ${parseHelperMatch[0]}
  ${rawCookedCode}
  ${swapCode}
  globalThis._api = {
    setMode: (m) => { rcMode = m; },
    calcRawCooked,
    calcPartialSwap,
    escHtml
  };
`;
vm.runInNewContext(mealsScript, mealsSandbox);

// Test A: 330g Papa cruda al horno (0.72x) -> 238g cocidos
el('rc-direction').value = 'raw_to_cooked';
el('rc-target-grams').value = '330';
el('rc-factor-select').value = 'papa_horno';
el('rc-plate-check').value = '238';
mealsSandbox._api.calcRawCooked();
assert.match(el('rc-out-main').textContent, /^238\s*g cocidos$/);
assert.match(el('rc-plate-result').textContent, /justo en cuota/);

// Test B: 80g Pollo cocido (0.75x) -> 107g crudos
el('rc-direction').value = 'cooked_to_raw';
el('rc-target-grams').value = '80';
el('rc-factor-select').value = 'pollo_pechuga';
el('rc-plate-check').value = '';
mealsSandbox._api.calcRawCooked();
assert.match(el('rc-out-main').textContent, /^107\s*g crudos$/);

// Test C: Witness calibration (300g raw -> 225g cooked = 0.75x) on 200g raw -> 150g cooked
mealsSandbox._api.setMode('witness');
el('rc-direction').value = 'raw_to_cooked';
el('rc-witness-raw').value = '300';
el('rc-witness-cooked').value = '225';
el('rc-target-grams').value = '200';
mealsSandbox._api.calcRawCooked();
assert.match(el('rc-out-main').textContent, /^150\s*g cocidos$/);

// Test D: Turron (98 kcal, 19g C) vs Avena (75g quota, 369.33 kcal/100g, 66g C/100g)
el('swap-base-select').value = 'avena';
el('swap-item-select').value = 'turron';
el('swap-qty').value = '1';
el('swap-mode').value = 'kcal';
mealsSandbox._api.calcPartialSwap();
assert.match(el('swap-discount-pill').textContent, /27\s*g/);
assert.match(el('swap-out-main').textContent, /^48\s*g de Avena/);

el('swap-mode').value = 'carbs';
mealsSandbox._api.calcPartialSwap();
assert.match(el('swap-discount-pill').textContent, /29\s*g/);
assert.match(el('swap-out-main').textContent, /^46\s*g de Avena/);

// Test E: Anti-XSS escape helper
assert.equal(mealsSandbox._api.escHtml('<img src=x onerror="1">'), '&lt;img src=x onerror=&quot;1&quot;&gt;');

// 2. Test real NEAT physics from neat/app.js (Looney et al. 2019 - LCDA)
const neatPhysicsCode = sliceBlock(neatSrc, 'function calcWalkRate(', '// ====================');
const neatSandbox = {
  Intl, Math, Number, String,
  window: { addEventListener: () => {}, location: { origin: 'http://127.0.0.1' } },
  DEFAULT_STREET_SPEED: 5.0,
  DEFAULT_INCLINE_SPEED: 5.0,
  fmtInt: new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }),
  fmtDec: new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  fmtSpeed: (v) => String(v)
};
vm.runInNewContext(`${neatPhysicsCode}\nglobalThis._neat = { calcWalkRate, calcStreetWalkRate, calcMtbBikeRate, calcActivityMetrics };`, neatSandbox);

const bike = neatSandbox._neat.calcMtbBikeRate(72.5, 20);
assert.ok(bike.watts > 85 && bike.watts < 105, `Watts MTB inesperados: ${bike.watts}`);
assert.ok(bike.kcalPerMin > 7.0 && bike.kcalPerMin < 8.5, `kcal/min MTB inesperadas: ${bike.kcalPerMin}`);

// Puntos de referencia Looney LCDA (72,5 kg, kcal/min brutas, 2 decimales)
const walkRefs = [
  [3.0, 0, '3.48'], [5.0, 0, '4.75'], [6.0, 0, '5.93'], [7.0, 0, '7.75'], [7.5, 0, '8.96'],
  [5.0, 2, '5.43'], [5.0, 6, '7.20'], [5.0, 9, '8.76'], [5.0, 12, '10.40'], [5.0, 15, '12.01'],
  [6.0, 6, '8.87'], [7.0, 6, '11.17']
];
for (const [kmh, grade, expected] of walkRefs) {
  const got = neatSandbox._neat.calcWalkRate(72.5, kmh, grade).kcalPerMin.toFixed(2);
  assert.equal(got, expected, `Looney ${kmh} km/h ${grade}% => ${got}, esperado ${expected}`);
}

// Invariante: cinta al 0% == calle a igual velocidad y peso
assert.equal(
  neatSandbox._neat.calcWalkRate(72.5, 5.0, 0).kcalPerMin,
  neatSandbox._neat.calcStreetWalkRate(72.5, 5.0).kcalPerMin,
  'Cinta al 0% debe rendir exactamente igual que calle'
);

const walk = neatSandbox._neat.calcActivityMetrics('street', 72.5, { minutes: 60, speedKmh: 5.5 });
assert.ok(walk.steps > 6500 && walk.steps < 8000, `Pasos calle inesperados: ${walk.steps}`);
assert.ok(walk.kcalNet > 180 && walk.kcalNet < 260, `kcalNet calle inesperadas: ${walk.kcalNet}`);

const treadmill = neatSandbox._neat.calcActivityMetrics('incline', 72.5, { minutes: 60, grade: 6, speedKmh: 5.0 });
assert.ok(Math.abs(treadmill.kcalGross - 7.20 * 60) < 1.0, `kcal cinta inesperadas: ${treadmill.kcalGross}`);
assert.ok(Math.abs(treadmill.km - 5.0) < 0.01, `Km cinta inesperados: ${treadmill.km}`);
assert.ok(treadmill.steps > 0, `Pasos cinta no calculados: ${treadmill.steps}`);
assert.ok(/5 km\/h/.test(treadmill.detail) && /6%/.test(treadmill.detail), `Detalle cinta sin velocidad: ${treadmill.detail}`);
"""
        proc = subprocess.run(
            [
                "node",
                "-e",
                node_math_runner,
                str(REPO_ROOT / "app.js"),
                str(REPO_ROOT / "neat" / "app.js"),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"Fallo en formulas matematicas reales de Forma:\n{proc.stderr}")


    def test_no_spotify_and_no_legacy_version_hardcoded(self) -> None:
        files = [REPO_ROOT / "app.js", REPO_ROOT / "index.html", REPO_ROOT / "gym" / "index.html"]
        for f in files:
            t = f.read_text(encoding="utf-8")
            self.assertNotIn("spotify", t.lower(), f"Spotify no eliminado en {f.name}")
            self.assertNotIn("v7.1", t, f"Versión legacy v7.1 hardcodeada en {f.name}")

    def test_supabase_bridge_present(self) -> None:
        app = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
        gym = (REPO_ROOT / "gym" / "index.html").read_text(encoding="utf-8")
        shell = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        for needle in ["syncWithSupabase", "SUPABASE_PUB", "supaLogin", "supaLoggedIn"]:
            self.assertIn(needle, app, f"Falta {needle} en app.js")
        for needle in ["fetchPlanFromSupabase", "decideReviewChange", "planBaselineFor", "pushSessionToSupabase", "fetchWeeklyReviews"]:
            self.assertIn(needle, gym, f"Falta {needle} en gym/index.html")
        self.assertNotIn("computeOverloadSuggestion", gym, "La sobrecarga automática no fue eliminada")
        for needle in ['id="supa-email"', 'id="supa-password"', 'btn-supa-login']:
            self.assertIn(needle, shell, f"Falta {needle} en index.html")
        self.assertNotIn("btn-pick-meal-photo", shell, "La UI de foto no fue eliminada de index.html")
        self.assertNotIn("Analizar con Gemini IA", shell, "La UI de foto Gemini sigue en index.html")

    def test_home_weight_chart_full_history_control(self) -> None:
        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        app = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
        css = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
        self.assertIn('data-chart-range="recent"', html, "Falta el control 14 en el gráfico de peso")
        self.assertIn('data-chart-range="all"', html, "Falta el control Todo en el gráfico de peso")
        self.assertIn("let homeChartRange = 'all';", app, "El gráfico debe abrir en histórico completo")
        self.assertIn("homeChartRange === 'recent' ? weightEntriesAsc.slice(-14) : weightEntriesAsc", app,
                      "El gráfico debe poder mostrar todo el histórico")
        self.assertNotIn("const slice = weightEntriesAsc.slice(-14);", app,
                         "El gráfico no debe quedar limitado a 14 pesajes")
        self.assertIn(".chart-range-btn", css)
        self.assertIn(".chart-range-btn.is-active", css)

    def test_v36_simplified_product_surface(self) -> None:
        shell = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        neat_html = (REPO_ROOT / "neat" / "index.html").read_text(encoding="utf-8")
        neat_js = (REPO_ROOT / "neat" / "app.js").read_text(encoding="utf-8")
        for gone in [
            "pillars-grid", "btn-export-csv", "btn-export-json", "btn-sync-now",
            "btn-sheet-csv", "btn-sheet-copy", "btn-sheet-json-out", "btn-sheet-json-in",
            "home-sync-summary", "sync-queue-badge",
        ]:
            self.assertNotIn(gone, shell, f"{gone} debería estar fuera de Home")
        for gone in [
            "close-day-box", "close-weight", "meas-weight", "btn-save-day",
            "btn-save-measures", "btn-export-csv", "btn-export-json", "preset-bar",
            "stat-last-weight", "stat-last-waist", "btn-save-day",
        ]:
            self.assertNotIn(gone, neat_html, f"{gone} debería estar fuera de NEAT")
        self.assertIn("function commitDraftToLog(", neat_js, "NEAT debe autoguardar el día")
        self.assertIn("scheduleAutoSaveToday(", neat_js, "NEAT debe agendar el autoguardado")
        self.assertIn("flushAutoSaveToday", neat_js, "NEAT debe volcar el autoguardado pendiente")
        self.assertIn("getEffectiveWeightKg", neat_js, "NEAT debe tomar el peso desde los registros de Home")
        self.assertIn("explicitClearSteps: true", neat_js,
                      "Borrar los pasos de un día debe marcarse como explícito para que no resuciten al sincronizar")
        self.assertIn("Number.isFinite(existing.bodyFatPct)", neat_js,
                      "El autoguardado debe preservar bodyFatPct igual que peso y cintura")
        self.assertIn("forma_deleted_logs_v1", neat_js,
                      "Borrar el día completo debe dejar tombstone para el merge")
        for gone_fn in ["handleSaveDay", "handleSaveMeasures", "importJsonFile"]:
            self.assertNotIn(gone_fn, neat_js, f"{gone_fn} debería estar eliminado de NEAT")
        self.assertIn('role="progressbar"', shell)
        self.assertIn('aria-valuenow="0"', shell)
        self.assertIn("btn-history-more", shell)
        self.assertIn("KEYS.chartRange", (REPO_ROOT / "app.js").read_text(encoding="utf-8"))

    def test_settings_and_theme_system(self) -> None:
        shell = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        app = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
        css = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
        neat_html = (REPO_ROOT / "neat" / "index.html").read_text(encoding="utf-8")
        neat_css = (REPO_ROOT / "neat" / "styles.css").read_text(encoding="utf-8")
        neat_js = (REPO_ROOT / "neat" / "app.js").read_text(encoding="utf-8")
        gym = (REPO_ROOT / "gym" / "index.html").read_text(encoding="utf-8")

        for needle in [
            'id="btn-open-settings"', 'id="settings-view"', 'id="btn-close-settings"',
            'data-theme-mode="auto"', 'data-theme-mode="light"', 'data-theme-mode="dark"',
            'data-theme-accent="blue"', 'data-theme-accent="green"',
            'data-theme-accent="indigo"', 'data-theme-accent="graphite"',
            'id="btn-export-all-json"', 'id="about-app-version"',
            'id="settings-login-box"', 'id="settings-account-box"',
        ]:
            self.assertIn(needle, shell, f"Falta {needle} en Ajustes")
        for needle in ['id="supa-email"', 'id="supa-password"', 'btn-supa-login', 'btn-supa-logout']:
            self.assertIn(needle, shell, f"Falta el invariante {needle} del login")
        self.assertNotIn('id="sync-sheet"', shell, "El sheet viejo debe estar reemplazado por Ajustes")
        self.assertNotIn('btn-open-sync-sheet', shell, "El pill viejo debe estar reemplazado por el engranaje")

        self.assertIn("forma_theme_v1", app, "Falta la clave de tema")
        self.assertIn("THEME_ACCENTS", app)
        self.assertIn("forma-theme-changed", app, "Falta el postMessage de tema a los iframes")
        self.assertIn('data-theme="dark"', css)
        self.assertNotIn("prefers-color-scheme: dark", css,
                         "El tema debe resolverse por data-theme, no por media query")
        for accent in ("green", "indigo", "graphite"):
            self.assertIn(f'data-accent="{accent}"', css)
        for doc in (shell, neat_html, gym):
            self.assertIn("forma_theme_v1", doc, "Falta el bootstrap anti-FOUC del tema")
            self.assertIn("dataset.theme", doc)
        self.assertIn('data-theme="dark"', neat_css)
        self.assertNotIn("prefers-color-scheme: dark", neat_css)
        self.assertIn("forma-theme-changed", neat_js)
        self.assertNotIn("forma_sw_reset_v37", shell,
                         "El reset nuclear viejo v37 debe estar eliminado")
        self.assertIn("Promise.allSettled", (REPO_ROOT / "sw.js").read_text(encoding="utf-8"),
                      "La instalación del SW debe tolerar assets individuales caídos")

    def test_theme_bootstrap_resolution_in_node(self) -> None:
        html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        scripts = re.findall(r"<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>", html, re.I)
        bootstrap = next((s for s in scripts if "forma_theme_v1" in s), "")
        self.assertTrue(bootstrap, "No se encontró el bootstrap de tema en index.html")
        node_runner = r"""
const vm = require('node:vm');
const assert = require('node:assert');
const source = __SOURCE__;

function run(stored, systemDark) {
  const meta = { content: null, setAttribute(k, v) { if (k === 'content') this.content = v; } };
  const documentElement = { dataset: {} };
  const sandbox = {
    localStorage: { getItem: (key) => (key === 'forma_theme_v1' ? stored : null) },
    window: { matchMedia: () => ({ matches: systemDark }) },
    document: { documentElement, querySelector: () => meta }
  };
  vm.runInNewContext(source, sandbox, { filename: 'theme-bootstrap.js' });
  return { theme: documentElement.dataset.theme, accent: documentElement.dataset.accent, meta: meta.content };
}

assert.equal(run(null, true).theme, 'dark', 'auto + OS oscuro debe dar dark');
assert.equal(run(null, false).theme, 'light', 'auto + OS claro debe dar light');
assert.equal(run(JSON.stringify({ mode: 'light', accent: 'green' }), true).theme, 'light', 'light debe forzar claro');
assert.equal(run(JSON.stringify({ mode: 'dark', accent: 'indigo' }), false).theme, 'dark', 'dark debe forzar oscuro');
assert.equal(run(JSON.stringify({ mode: 'auto', accent: 'graphite' }), true).accent, 'graphite');
const broken = run('{no-json', true);
assert.equal(broken.theme, 'dark', 'JSON corrupto debe caer en auto');
assert.equal(broken.accent, 'blue', 'JSON corrupto debe usar azul');
assert.equal(run(JSON.stringify({ mode: 'dark', accent: 'graphite' }), false).meta, '#000000');
console.log('THEME_BOOTSTRAP_OK');
""".replace("__SOURCE__", json.dumps(bootstrap))
        proc = subprocess.run(["node", "-e", node_runner], capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(proc.returncode, 0, f"Fallo en el bootstrap de tema:\n{proc.stderr}")
        self.assertIn("THEME_BOOTSTRAP_OK", proc.stdout)

    def test_no_missing_dom_ids_or_css_tokens(self) -> None:
        modules = [
            ("root", "index.html", ["app.js"], ["styles.css"]),
            ("gym", "gym/index.html", [], []),
            ("neat", "neat/index.html", ["neat/app.js"], ["neat/styles.css"]),
        ]
        for label, html_rel, js_rels, css_rels in modules:
            html = (REPO_ROOT / html_rel).read_text(encoding="utf-8")
            html_ids = set(re.findall(r'\bid\s*=\s*["\']([^"\']+)["\']', html))
            inline_js = "\n".join(re.findall(r"<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>", html, re.I))
            ext_js = "\n".join((REPO_ROOT / r).read_text(encoding="utf-8") for r in js_rels)
            js = inline_js + "\n" + ext_js
            dyn_ids = set(re.findall(r'\.id\s*=\s*["\']([^"\']+)["\']', js))
            used_ids = sorted(set(re.findall(r'getElementById\(["\']([^"\']+)["\']\)', js)))
            missing_ids = [i for i in used_ids if i not in html_ids and i not in dyn_ids]
            self.assertEqual(missing_ids, [], f"IDs faltantes en {label}: {missing_ids}")

            inline_css = "\n".join(re.findall(r"<style[^>]*>([\s\S]*?)</style>", html, re.I))
            ext_css = "\n".join((REPO_ROOT / r).read_text(encoding="utf-8") for r in css_rels)
            css = inline_css + "\n" + ext_css
            def_vars = set(re.findall(r"(--[a-zA-Z0-9_-]+)\s*:", css))
            used_vars = sorted(set(re.findall(r"var\((--[a-zA-Z0-9_-]+)", css)))
            missing_vars = [v for v in used_vars if v not in def_vars]
            self.assertEqual(missing_vars, [], f"Variables CSS faltantes en {label}: {missing_vars}")

    def test_gym_runtime_boot_interactions_and_supabase_mapping(self) -> None:
        gym_html_path = REPO_ROOT / "gym" / "index.html"
        node_gym_runner = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const gymHtml = fs.readFileSync(process.argv[2] || process.argv[1], 'utf8');
const scripts = [];
const scriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let sm;
while ((sm = scriptRe.exec(gymHtml)) !== null) {
  if (sm[1].trim()) scripts.push(sm[1]);
}
assert.ok(scripts.length >= 2, 'Se esperaban al menos 2 scripts inline en gym/index.html');
const mainScript = scripts[scripts.length - 1];

function makeHarness(seedStorage = {}) {
  const store = { ...seedStorage };
  const byId = new Map();

  class ClassList {
    constructor(el) { this.el = el; this._set = new Set(); }
    _syncFromAttr(val) {
      this._set = new Set(String(val || '').split(/\s+/).filter(Boolean));
    }
    _syncToAttr() {
      this.el._attrs.class = [...this._set].join(' ');
    }
    add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._syncToAttr(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToAttr(); }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
      } else if (force) {
        this._set.add(c);
      } else {
        this._set.delete(c);
      }
      this._syncToAttr();
      return this._set.has(c);
    }
    contains(c) { return this._set.has(c); }
  }

  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentNode = null;
      this._attrs = {};
      this.dataset = {};
      this.style = {};
      this._listeners = {};
      this.classList = new ClassList(this);
      this._text = '';
      this.value = '';
      this.selected = false;
      this.files = [];
      this.rows = 1;
      this.type = '';
      this.min = '';
      this.step = '';
      this.inputMode = '';
      this.placeholder = '';
      this.title = '';
    }
    get id() { return this._attrs.id || ''; }
    set id(v) {
      this._attrs.id = String(v);
      byId.set(String(v), this);
    }
    get className() { return this._attrs.class || ''; }
    set className(v) {
      this._attrs.class = String(v || '');
      this.classList._syncFromAttr(v);
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    get innerHTML() {
      if (!this.children.length) return this._text;
      return this.children.map((c) => `<${c.tagName.toLowerCase()} class="${c.className}">${c.innerHTML}</${c.tagName.toLowerCase()}>`).join('');
    }
    set innerHTML(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    setAttribute(k, v) {
      this._attrs[k] = String(v);
      if (k === 'id') byId.set(String(v), this);
      if (k === 'class') this.classList._syncFromAttr(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) { return this._attrs[k] ?? null; }
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      const refIdx = this.children.indexOf(ref);
      child.parentNode = this;
      if (refIdx < 0) this.children.push(child);
      else this.children.splice(refIdx, 0, child);
      return child;
    }
    replaceWith(next) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) {
        next.parentNode = this.parentNode;
        this.parentNode.children[idx] = next;
        this.parentNode = null;
      }
    }
    addEventListener(ev, fn) {
      if (!this._listeners[ev]) this._listeners[ev] = [];
      this._listeners[ev].push(fn);
    }
    dispatchEvent(evObj) {
      const ev = typeof evObj === 'string' ? { type: evObj } : evObj;
      const list = this._listeners[ev.type] || [];
      for (const fn of list) fn.call(this, ev);
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    blur() {}
    querySelectorAll(sel) {
      const res = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchesSel(ch, sel)) res.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return res;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function matchesSel(el, sel) {
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const mAttr = sel.match(/^\[([^\]]+)\]$/);
    if (mAttr) return Object.prototype.hasOwnProperty.call(el._attrs, mAttr[1]);
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  const doc = {
    body: new El('body'),
    activeElement: null,
    _listeners: {},
    createElement: (tag) => new El(tag),
    createTextNode: (t) => { const e = new El('#text'); e._text = String(t); return e; },
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener: (ev, fn) => {
      if (!doc._listeners[ev]) doc._listeners[ev] = [];
      doc._listeners[ev].push(fn);
    }
  };

  // Parse all elements with id/class/data-* from gym/index.html body
  const bodyOpenIdx = gymHtml.search(/<body[^>]*>/i);
  const bodyTagEnd = gymHtml.indexOf('>', bodyOpenIdx) + 1;
  const lastScriptIdx = gymHtml.lastIndexOf('<script>');
  assert.ok(bodyOpenIdx >= 0 && lastScriptIdx > bodyTagEnd, 'No se pudo extraer <body> de gym/index.html');
  const bodyHtml = gymHtml.slice(bodyTagEnd, lastScriptIdx);
  const tagRe = /<([a-z0-9]+)([^>]*)>/gi;
  let tm;
  while ((tm = tagRe.exec(bodyHtml)) !== null) {
    const tag = tm[1].toLowerCase();
    const attrs = tm[2];
    if (tag === 'script' || tag === 'style') continue;
    const el = new El(tag);
    for (const am of attrs.matchAll(/([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g)) {
      el.setAttribute(am[1], am[2]);
    }
    doc.body.appendChild(el);
  }

  const winListeners = {};
  const intervalFns = [];
  const sandbox = {
    Math, Number, String, Array, Object, JSON, Date, Set, Map, RegExp, Error, Promise,
    URLSearchParams, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN,
    Intl,
    console,
    confirm: () => true,
    setTimeout: (fn) => { return 1; },
    clearTimeout: () => {},
    setInterval: (fn) => { intervalFns.push(fn); return intervalFns.length; },
    clearInterval: () => {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    navigator: { onLine: false, clipboard: { writeText: async () => {} } },
    location: { protocol: 'https:', origin: 'https://example.test', pathname: '/mini-apps/gym/', search: '' },
    // Simulate window.history present in browsers to catch accidental fallback to global history
    history: { length: 7, replaceState: () => {} },
    document: doc,
    window: null,
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:mock' }
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = (ev, fn) => {
    if (!winListeners[ev]) winListeners[ev] = [];
    winListeners[ev].push(fn);
  };

  vm.runInNewContext(mainScript, sandbox, { filename: 'gym-inline-runtime.js' });
  return { sandbox, doc, store, intervalFns };
}

// --- Run 1: Clean boot + day switch + history empty-state + finish workout ---
const r1 = makeHarness();
assert.equal(r1.doc.getElementById('ex-list').children.length, 12, 'Torso A v9 debe renderizar 12 ejercicios');
assert.equal(r1.doc.getElementById('hist-tab-count').textContent, '0 reg.', 'Historial inicial debe ser 0 reg.');
assert.match(r1.doc.getElementById('keep-preview').textContent, /LUNES — TORSO A/);

const firstCard = r1.doc.getElementById('ex-list').children[0];
const prevBox = firstCard.querySelector('.prev-session-box');
assert.ok(prevBox, 'Cada tarjeta debe tener .prev-session-box');
assert.equal(firstCard.querySelector('.delta-pill'), null, 'No debe renderizar Plan base / Referencia');

const dayTabs = r1.doc.querySelectorAll('.day-tab');
const piernaATab = dayTabs.find((t) => t.dataset.day === 'pierna_a');
const histTab = dayTabs.find((t) => t.dataset.day === 'history');
const torsoATab = dayTabs.find((t) => t.dataset.day === 'torso_a');
assert.ok(piernaATab && histTab && torsoATab);

piernaATab.click();
assert.equal(r1.doc.getElementById('day-title').textContent, 'Martes — Pierna Completa');
assert.equal(r1.doc.getElementById('ex-list').children.length, 8, 'Pierna Completa v9 debe renderizar 8 ejercicios');

// Clicking history twice must NOT duplicate empty-state
histTab.click();
histTab.click();
assert.equal(r1.doc.getElementById('history-list').children.length, 1, 'Historial vacío no debe duplicarse');

// Back to Torso A, check first set and finish workout
torsoATab.click();
const firstCheck = r1.doc.getElementById('ex-list').children[0].querySelector('.set-check');
assert.ok(firstCheck, 'Debe existir .set-check');
firstCheck.click();
r1.doc.getElementById('finish-workout-btn').click();
const savedHist = JSON.parse(r1.store['sm_gym_history_v1'] || '[]');
assert.equal(savedHist.length, 1, 'Debe guardar 1 sesión en sm_gym_history_v1');
assert.equal(r1.doc.getElementById('hist-tab-count').textContent, '1 reg.');

// --- Nuevo motor de pesos: persistencia, progresión, auditoría e importación ---
const dbg = r1.sandbox.__formaGymDebug;
assert.ok(dbg, 'Debe existir la API de diagnóstico de Gym');
const st1 = dbg.getState();
const press1 = st1.days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.ok(press1, 'Press Inclinado con Barra (30°) debe existir en Torso A #1');
assert.equal(press1.variants.length, 0, 'Press Inclinado con Barra no debe tener opciones abajo');
assert.equal(press1.userWeight, true, 'Tras finalizar, el peso debe quedar como del usuario');
assert.equal(press1.repMin, 8, 'Press debe conservar el rango 8-10 del catálogo');
assert.equal(press1.repMax, 10);
assert.equal(press1.nextWeightPending, false, 'Terminar sin llegar al tope no debe marcar subida');
assert.equal(st1.days.torso_a.some((e) => e.catId === 'remo_barra'), true, 'Torso A debe usar Remo con Barra');
assert.equal(st1.days.torso_b.some((e) => e.catId === 'remo_barra'), true, 'Torso B debe usar Remo con Barra');
assert.equal(st1.days.pierna_a.some((e) => e.catId === 'puente_gluteos'), true, 'Pierna Única Corredor v9 debe tener Puente de Glúteos');
assert.equal(st1.days.pierna_a.some((e) => e.catId === 'gemelos_prensa'), true, 'Pierna Única Corredor v9 debe tener Gemelos en Prensa');
assert.equal(st1.days.pierna_a.some((e) => e.catId === 'sillon_cuads'), false, 'Pierna Única Corredor v9 ya no tiene Sillón de Cuádriceps');
assert.equal(st1.days.torso_b.some((e) => e.catId === 'dominadas'), false, 'Torso B v9 ya no tiene dominadas');
assert.equal(st1.days.torso_b.some((e) => e.catId === 'jalon_pecho'), true, 'Torso B v9 debe tener Jalón al Pecho');
assert.equal(st1.days.torso_b.some((e) => e.catId === 'crunch_inverso'), true, 'Torso B v9 debe tener Crunch Inverso');
assert.equal(st1.days.torso_a.some((e) => e.catId === 'vuelo_posterior_polea'), true, 'Torso A v9 debe tener Vuelo Posterior Unilateral');
assert.equal(st1.days.torso_a.some((e) => e.catId === 'jalon_cara'), true, 'Torso A v9 debe tener Jalón a la Cara');
assert.equal(st1.days.torso_a.some((e) => e.catId === 'crunch_maquina'), true, 'Torso A v9 debe tener Crunch en Máquina');
assert.equal(st1.days.torso_a.some((e) => e.catId === 'curl_polea_atras'), true, 'Torso A v9 debe tener Curl Bíceps Polea Baja');
assert.equal(st1.days.pierna_b.some((e) => e.catId === 'prensa_45'), false, 'V-Shape v9 no debe tener Prensa');
assert.equal(st1.days.pierna_b.some((e) => e.catId === 'pullover_polea'), true, 'V-Shape v9 debe tener Pullover');
assert.equal(st1.days.pierna_b.some((e) => e.catId === 'curl_invertido'), true, 'V-Shape v9 debe tener Curl Invertido');
assert.equal(st1.days.pierna_b.some((e) => e.catId === 'deadbug'), true, 'V-Shape v9 debe tener Deadbug');
assert.equal(st1.days.pierna_b.some((e) => e.catId === 'hip_thrust_cinturon'), false, 'Hip Thrust no debe estar en V-Shape');

// Segunda sesión: bajar a 20 y marcar subir la próxima
const pressCard1 = r1.doc.getElementById('ex-list').children.find((c) => c.querySelector('.weight-input') && c.querySelectorAll('.qnote-chip').find((b) => b.dataset.qnote === 'up'));
assert.ok(pressCard1, 'Press debe tener control de progresión');
const wInput1 = pressCard1.querySelector('.weight-input');
wInput1.value = '20';
wInput1.dispatchEvent({ type: 'input', target: wInput1 });
wInput1.dispatchEvent({ type: 'change', target: wInput1 });
const progBtn1 = pressCard1.querySelectorAll('.qnote-chip').find((b) => b.dataset.qnote === 'up');
assert.ok(progBtn1, 'Debe existir el chip de subir la próxima');
progBtn1.click();
assert.equal(
  dbg.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra').progressionMark,
  true,
  'El chip debe marcar subir la próxima'
);
r1.doc.getElementById('finish-workout-btn').click();
const st2 = dbg.getState();
const press2 = st2.days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(press2.weight, 20, 'El peso de hoy debe quedar en 20');
assert.equal(press2.workingWeight, 23.5, 'La subida marcada (barra +3,5 kg) debe dejar 23,5 para la próxima');
assert.equal(press2.nextWeightPending, true, 'Debe quedar pendiente aplicar el peso de trabajo');
dbg.applyPendingWorkingWeights('torso_a');
const st3 = dbg.getState();
const press3 = st3.days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(press3.weight, 23.5, 'Al abrir la próxima sesión debe aplicar 23,5');
assert.equal(press3.nextWeightPending, false, 'El pendiente debe limpiarse al aplicarse');

// El plan no debe pisar un peso de usuario
const merged = dbg.mergePreservingUserLoad(
  { catId: 'prensa_45', variant: 'V', weight: 75, sets: [{ reps: 10, weight: 75 }] },
  { catId: 'prensa_45', variant: 'V', weight: 80, workingWeight: 80, userWeight: true, sets: [{ reps: 10, weight: 80 }], notes: 'x' }
);
assert.equal(merged.weight, 80, 'mergePreservingUserLoad debe conservar el peso del usuario');
assert.equal(merged.workingWeight, 80, 'mergePreservingUserLoad debe conservar el workingWeight');
assert.equal(merged.userWeight, true, 'mergePreservingUserLoad debe mantener userWeight');

// Parser de importación
const parsed = dbg.parseImportBlock([
  'FORMA_IMPORT_V1',
  'fecha: 2026-12-10',
  'sesion: pierna_b',
  'peso: 70,5',
  'cintura: 82',
  'grasa: 14,8',
  'puente_gluteos: 22,5 | 10,10,10,10 | Mancuerna sobre cadera',
  'prensa_45: 83,5 | 10,10,10,10'
].join('\n'));
assert.equal(parsed.date, '2026-12-10');
assert.equal(parsed.session, 'pierna_b');
assert.equal(parsed.body.weightKg, 70.5);
assert.equal(parsed.body.waistCm, 82);
assert.equal(parsed.exercises.length, 2);
assert.equal(parsed.exercises[0].catId, 'puente_gluteos');
assert.equal(parsed.exercises[0].reps.join(','), '10,10,10,10');

// Medidas y ejercicios importados
dbg.applyImportedBody({ weightKg: 70.5, waistCm: 82 }, '2026-12-10');
const importedLogs = JSON.parse(r1.store['sm_neat_v7_2_logs'] || '{}');
assert.equal(importedLogs['2026-12-10'].weightKg, 70.5);
assert.equal(importedLogs['2026-12-10'].waistCm, 82);
const appliedCount = dbg.applyImportedExercise({ catId: 'prensa_45', variant: null, weight: 88.5, reps: [10, 10, 10, 10] });
assert.ok(appliedCount >= 1, 'Debe aplicar al menos un ejercicio');
const prensa = dbg.getState().days.pierna_a.find((e) => e.catId === 'prensa_45');
assert.equal(prensa.weight, 88.5);
assert.equal(prensa.workingWeight, 88.5);

// Auditoría
const audit = dbg.buildAudit('last');
assert.ok(audit.sessions.length >= 1);
assert.ok(['verde', 'amarillo', 'rojo'].includes(audit.semaphore));
assert.ok(audit.findings.length > 0, 'La auditoría debe producir hallazgos');

// Botones eliminados y referencia única
const pressCardAfter = r1.doc.getElementById('ex-list').children.find((c) => c.querySelector('.weight-input'));
const qnotes = pressCardAfter.querySelectorAll('.qnote-chip').map((b) => b.textContent);
assert.ok(!qnotes.some((t) => t.includes('Mantener')), 'No debe quedar el botón Mantener peso');
assert.ok(!qnotes.some((t) => t.includes('Rodilla')), 'No debe quedar el botón Rodilla/BIT');
assert.ok(qnotes.some((t) => t.includes('Mala técnica')), 'Debe existir el botón Mala técnica');
assert.ok(pressCardAfter.querySelector('.prev-session-box'), 'Debe existir .prev-session-box');
assert.equal(pressCardAfter.querySelector('.delta-pill'), null, 'No debe existir referencia/plan base');

for (const fn of r1.intervalFns) fn();

// --- Run 2: Preloaded Supabase v8 plan cache + reset day ---
const planCache = {
  version: 'v8.0',
  updatedAt: '2026-12-06T00:00:00Z',
  constants: null,
  days: {
    torso_a: [
      {
        order_key: '1',
        name: 'Press Inclinado con Mancuernas (30°)',
        sets_expr: '3 x 8 parejo (8-8-8) (RIR 1-2)',
        target_sets: 3,
        target_reps_min: 8,
        target_reps_max: 8,
        rir: '1-2',
        target_weight_expr: '22,5 kg c/u (+2,5 kg/manc. vs S7: 3x10 con 20 kg)',
        target_weight_kg: 22.5,
        weight_mode: 'dumbbell',
        notes: 'Pauta técnica test'
      }
    ],
    torso_b: [
      {
        order_key: '1',
        name: 'Press Inclinado en Multipower (30°)',
        sets_expr: '3 x 8 parejo (8-8-8) (RIR 1-2)',
        target_sets: 3,
        target_reps_min: 8,
        target_reps_max: 8,
        rir: '1-2',
        target_weight_expr: '45 kg en discos',
        target_weight_kg: 45,
        weight_mode: 'plate',
        notes: 'Puesto #1'
      }
    ],
    pierna_a: [
      {
        order_key: '2',
        name: 'Step Down en Cajón / Step',
        sets_expr: '3 x 13-14 parejo / pierna (RIR 1-2)',
        target_sets: 3,
        target_reps_min: null,
        target_reps_max: null,
        rir: '1-2',
        target_weight_expr: 'Peso corporal (+1 a +2 reps/pierna vs S7: 3x12)',
        target_weight_kg: 1,
        weight_mode: 'bodyweight',
        notes: 'Progresión limpia sin peso'
      }
    ],
    pierna_b: []
  }
};
const r2 = makeHarness({ forma_plan_cache_v3: JSON.stringify(planCache) });
r2.doc.getElementById('reset-day-btn').click();
const stAfterReset = JSON.parse(r2.store['sm_gym_state_v1']);
const press = stAfterReset.days.torso_a[0];
assert.equal(press.weightMode, 'per_side', 'dumbbell debe mapearse a per_side');
assert.equal(press.weight, 22.5);
assert.equal(press.cue, 'Pauta técnica test');
assert.equal(press.notes, '', 'row.notes de Supabase es cue técnica, no nota de sesión');
assert.equal(press.repMin, 8, 'El plan 8-8 no debe pisar el rango objetivo 8-10');
assert.equal(press.repMax, 10);
assert.equal(press.sets[0].reps, 8, 'Las series sí usan la prescripción de la semana');

r2.doc.querySelectorAll('.day-tab').find((t) => t.dataset.day === 'torso_b').click();
r2.doc.getElementById('reset-day-btn').click();
const multi = JSON.parse(r2.store['sm_gym_state_v1']).days.torso_b[0];
assert.equal(multi.weightMode, 'total', 'plate debe mapearse a total');
assert.equal(multi.weight, 45);

r2.doc.querySelectorAll('.day-tab').find((t) => t.dataset.day === 'pierna_a').click();
r2.doc.getElementById('reset-day-btn').click();
const stepDown = JSON.parse(r2.store['sm_gym_state_v1']).days.pierna_a[0];
assert.equal(stepDown.weightMode, 'bodyweight');
assert.equal(stepDown.weight, 0, 'bodyweight no debe sumar +1 kg por (+1 rep vs S7)');
assert.equal(stepDown.repMin, 12, 'Step Down debe usar el rango 12-15 del catálogo');
assert.equal(stepDown.repMax, 15);
assert.equal(stepDown.sets[0].reps, 13, 'Las reps de la semana salen del sets_expr');

// --- Run 3: estado viejo con peso del plan + historial real => migra al peso real ---
const oldPress = {
  uid: 'old_press', catId: 'press_inclinado_manc', order: '1',
  name: 'Press Inclinado con Mancuernas (30°)', variant: 'Mancuernas (30°)',
  variants: ['Mancuernas (30°)', 'Multipower (30°)', 'Plano con Mancuernas', 'Plano con Barra'],
  weight: 22.5, weightMode: 'per_side', perSetWeight: false, step: 2.5,
  equipType: 'mancuernas', repMin: 8, repMax: 10,
  sets: [{ reps: 8, weight: 22.5, done: false, doneL: false, doneR: false }],
  rir: '1-2', restSec: 120, badges: [], cue: '', refS7: '', notes: ''
};
const oldState = {
  activeDay: 'torso_a',
  catalogRev: 4,
  days: { torso_a: [oldPress] }
};
const histRecord = {
  id: 'sess_old', dayId: 'torso_a', dayTitle: 'Lunes — Torso A',
  isoDate: '2026-12-07T12:00:00.000Z', dateLabel: '07/12',
  durationSec: 3600, keepText: '', exercises: [{
    order: '1', catId: 'press_inclinado_manc', name: 'Press Inclinado con Mancuernas (30°)',
    variant: 'Mancuernas (30°)', weight: 20, weightMode: 'per_side', perSetWeight: false,
    rir: '1-2', notes: '', sets: [{ reps: 10, weight: 20 }]
  }]
};
const r3 = makeHarness({
  sm_gym_state_v1: JSON.stringify(oldState),
  sm_gym_history_v1: JSON.stringify([histRecord])
});
const r3press = r3.sandbox.__formaGymDebug.getState().days.torso_a[0];
assert.equal(r3press.weight, 20, 'La migración debe tomar el peso real del historial (20), no el del plan (22,5)');
assert.equal(r3press.workingWeight, 20, 'La migración debe dejar workingWeight en 20');
assert.equal(r3press.userWeight, true, 'La migración debe marcar el peso como del usuario');

// --- Run 4: el plan nuevo cambia estructura pero no debe pisar el peso del usuario ---
const state20 = {
  activeDay: 'torso_a',
  catalogRev: 4,
  days: { torso_a: [{ ...oldPress, weight: 20, workingWeight: 20, userWeight: true, sets: [{ reps: 8, weight: 20, done: false }] }] }
};
const planCache4 = {
  version: 'v8.0', updatedAt: '2026-12-10T00:00:00Z', constants: null,
  days: {
    torso_a: [{
      order_key: '1', name: 'Press Inclinado con Mancuernas (30°)',
      sets_expr: '3 x 12 parejo', target_sets: 3, target_reps_min: 12, target_reps_max: 12,
      rir: '2', target_weight_expr: '30 kg', target_weight_kg: 30, weight_mode: 'dumbbell',
      notes: 'Plan nuevo'
    }],
    pierna_a: [], torso_b: [], pierna_b: []
  }
};
const r4 = makeHarness({
  sm_gym_state_v1: JSON.stringify(state20),
  forma_plan_cache_v3: JSON.stringify(planCache4)
});
r4.sandbox.__formaGymDebug.applyPlanToState({ force: true });
const p4 = r4.sandbox.__formaGymDebug.getState().days.torso_a[0];
assert.equal(p4.weight, 20, 'El plan nuevo no debe pisar el peso 20 del usuario');
assert.equal(p4.workingWeight, 20, 'El plan nuevo no debe pisar el workingWeight');
assert.equal(p4.userWeight, true, 'El peso debe seguir marcado como del usuario');
assert.equal(p4.repMin, 8, 'El plan no debe pisar el rango objetivo 8-10');
assert.equal(p4.repMax, 10);
assert.equal(p4.sets.length, 3, 'El plan sí debe actualizar la cantidad de series');
assert.equal(p4.sets[0].reps, 12, 'El plan sí define las reps de la semana');
assert.equal(p4.sets[0].weight, 20, 'Las series nuevas deben usar el peso del usuario');

// --- Run 4b: rangos objetivos se corrigen al cargar un estado viejo del plan ---
const staleRanges = {
  activeDay: 'torso_b',
  catalogRev: 4,
  days: {
    torso_a: [{ ...oldPress, repMin: 8, repMax: 8, nextWeightPending: true, workingWeight: 22.5, weight: 22.5, progressionMark: false }],
    pierna_b: [{
      uid: 'stale_hiper', catId: 'hiperextensiones', name: 'Hiperextensiones en Banco a 45°', variant: 'Posición 7 (Glúteo)',
      variants: ['Posición 9 (Lumbar/Isquios)', 'Posición 7 (Glúteo)', 'Con Disco al Pecho'],
      order: '6', weight: 0, weightMode: 'bodyweight', step: 2.5, repMin: 9, repMax: 9,
      nextWeightPending: true, workingWeight: 0, progressionMark: false,
      sets: [{ reps: 9, weight: 0, done: false, doneL: false, doneR: false }]
    }]
  }
};
const rStale = makeHarness({ sm_gym_state_v1: JSON.stringify(staleRanges) });
const stalePress = rStale.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_manc');
assert.equal(stalePress.repMin, 8, 'El estado viejo debe recuperar el rango 8-10');
assert.equal(stalePress.repMax, 10);
assert.equal(stalePress.nextWeightPending, false, 'Un pendiente sin subida real debe limpiarse');
const staleHiper = rStale.sandbox.__formaGymDebug.getState().days.pierna_b.find((e) => e.catId === 'hiperextensiones');
assert.equal(staleHiper.repMin, 8, 'Hiperextensiones Pos. 7 debe usar 8-12');
assert.equal(staleHiper.repMax, 12);

// --- Run 4c: fin de sesión sin llegar al tope no marca subida; al tope sí ---
const rNoTop = makeHarness();
const pressNoTop = rNoTop.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
pressNoTop.sets.forEach((s) => { s.done = true; s.doneL = true; s.doneR = true; s.reps = 8; });
rNoTop.doc.getElementById('finish-workout-btn').click();
const pressNoTopAfter = rNoTop.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(pressNoTopAfter.nextWeightPending, false, 'Sin llegar al tope no debe quedar pendiente');
assert.equal(pressNoTopAfter.workingWeight, 45, 'Debe mantener el peso');
assert.equal(pressNoTopAfter.sets[0].reps, 9, 'Debe apuntar a +1 rep');

const rTop = makeHarness();
const pressTop = rTop.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
pressTop.sets.forEach((s) => { s.done = true; s.doneL = true; s.doneR = true; s.reps = 10; });
rTop.doc.getElementById('finish-workout-btn').click();
const pressTopAfter = rTop.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(pressTopAfter.nextWeightPending, true, 'Al llegar al tope debe quedar pendiente la subida');
assert.equal(pressTopAfter.workingWeight, 48.5, 'Debe subir 3,5 kg (barra)');
assert.equal(pressTopAfter.sets[0].reps, 8, 'Debe resetear al piso del rango');

// --- Run 5: editar el peso debe actualizar workingWeight y sobrevivir a una recarga ---
const b1Card = r1.doc.getElementById('ex-list').children.find((c) => c.querySelector('.weight-input') && c.querySelectorAll('.qnote-chip').find((b) => b.dataset.qnote === 'up'));
assert.ok(b1Card, 'Debe existir una tarjeta con peso y progresión');
const b1Input = b1Card.querySelector('.weight-input');
b1Input.value = '30';
b1Input.dispatchEvent({ type: 'input', target: b1Input });
b1Input.dispatchEvent({ type: 'change', target: b1Input });
const b1Saved = JSON.parse(r1.store['sm_gym_state_v1']);
const b1Press = b1Saved.days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(b1Press.workingWeight, 30, 'Editar el peso debe actualizar workingWeight');
assert.equal(b1Press.userWeight, true, 'Editar el peso debe marcarlo como del usuario');
const b1Reload = makeHarness({ sm_gym_state_v1: r1.store['sm_gym_state_v1'], sm_gym_history_v1: r1.store['sm_gym_history_v1'] });
const b1PressReload = b1Reload.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(b1PressReload.workingWeight, 30, 'El workingWeight editado debe sobrevivir a la recarga');

// --- Run 6: importar sobre un historial existente no debe borrar notas ni el detalle por serie ---
const b2Hist = [{
  id: 'sess_b2', dayId: 'torso_a', dayTitle: 'Lunes — Torso A',
  isoDate: '2026-12-09T12:00:00.000Z', dateLabel: '09/12', durationSec: 3600,
  exercises: [{
    order: '1', catId: 'press_inclinado_manc', name: 'Press Inclinado con Mancuernas (30°)',
    variant: 'Mancuernas (30°)', weight: 25, weightMode: 'per_side', perSetWeight: true,
    rir: '1-2', notes: 'nota original', sets: [{ reps: 10, weight: 25 }, { reps: 8, weight: 25 }]
  }, {
    order: '4', catId: 'pec_deck', name: 'Pec-Deck Pectoral (Vuelos en Máquina)',
    variant: 'Brazos Pos. 4 / Asiento Pos. 5', weight: 32, weightMode: 'total', perSetWeight: false,
    rir: '1-2', notes: 'nota pec', sets: [{ reps: 13, weight: 32 }]
  }]
}];
const b2 = makeHarness({ sm_gym_history_v1: JSON.stringify(b2Hist) });
const b2Parsed = b2.sandbox.__formaGymDebug.parseImportBlock('FORMA_IMPORT_V1\nfecha: 2026-12-09\nsesion: torso_a\npress_inclinado_manc: 27,5 | 10,9 | Mancuernas (30°)');
const b2Rec = b2.sandbox.__formaGymDebug.applyImportedSession(b2Parsed);
const b2Ex = b2Rec.exercises.find((e) => e.catId === 'press_inclinado_manc');
assert.equal(b2Ex.notes, 'nota original', 'La importación no debe borrar las notas del historial');
assert.equal(b2Ex.perSetWeight, true, 'La importación no debe borrar el detalle por serie');
assert.equal(b2Ex.sets.length, 2, 'Debe conservar/actualizar las series existentes');
assert.equal(b2Ex.sets[0].reps, 10, 'Debe actualizar las reps importadas');
assert.equal(b2Ex.sets[1].reps, 9);
const b2Pec = b2Rec.exercises.find((e) => e.catId === 'pec_deck');
assert.ok(b2Pec, 'El otro ejercicio de la sesión debe seguir');
assert.equal(b2Pec.notes, 'nota pec', 'El otro ejercicio debe conservar su nota');
const b2ParsedNoReps = b2.sandbox.__formaGymDebug.parseImportBlock('FORMA_IMPORT_V1\nfecha: 2026-12-09\nsesion: torso_a\npress_inclinado_manc: 28 | | Mancuernas (30°)');
const b2Rec2 = b2.sandbox.__formaGymDebug.applyImportedSession(b2ParsedNoReps);
const b2Ex2 = b2Rec2.exercises.find((e) => e.catId === 'press_inclinado_manc');
assert.equal(b2Ex2.notes, 'nota original');
assert.equal(b2Ex2.sets[0].reps, 10, 'Sin reps nuevas debe conservar las reps existentes');
assert.equal(b2Ex2.sets[0].weight, 28, 'Sin reps nuevas debe actualizar el peso');

// --- Run 7: importar medidas no debe borrar claves desconocidas del log diario ---
const b3 = makeHarness();
b3.store['sm_neat_v7_2_logs'] = JSON.stringify({
  '2026-12-11': { date: '2026-12-11', weightKg: 70, customKey: 'keepme', items: [{ id: 'x' }], totalSteps: 5000 }
});
b3.sandbox.__formaGymDebug.applyImportedBody({ weightKg: 70.5 }, '2026-12-11');
const b3Logs = JSON.parse(b3.store['sm_neat_v7_2_logs']);
assert.equal(b3Logs['2026-12-11'].customKey, 'keepme', 'El import de medidas debe preservar claves desconocidas');
assert.equal(b3Logs['2026-12-11'].items.length, 1, 'El import de medidas debe preservar items');
assert.equal(b3Logs['2026-12-11'].weightKg, 70.5, 'El import de medidas debe actualizar el peso');

// --- Run 8: si el plan insertó el Puente antes de migrar, sacar el Hip Thrust huérfano ---
const b4Hip = {
  uid: 'test_hip_b4', catId: 'hip_thrust_cinturon', name: 'Hip Thrust en Máquina Cinturón', variant: 'Máquina Cinturón',
  order: '2', weight: 25, weightMode: 'total', userWeight: false, notes: 'nota hip',
  sets: [{ reps: 9, weight: 25, done: false, doneL: false, doneR: false }]
};
const b4Puente = {
  uid: 'test_puente_b4', catId: 'puente_gluteos', name: 'Puente de Glúteos en Colchoneta con Mancuerna', variant: 'Mancuerna sobre cadera',
  order: '2', weight: 25, weightMode: 'per_side', userWeight: false, notes: '',
  sets: [{ reps: 10, weight: 25, done: false, doneL: false, doneR: false }]
};
const b4State = { activeDay: 'torso_a', catalogRev: 0, staleNotesCleanedV47: true, days: { pierna_b: [b4Hip, b4Puente] } };
const b4 = makeHarness({ sm_gym_state_v1: JSON.stringify(b4State) });
const b4List = b4.sandbox.__formaGymDebug.getState().days.pierna_b;
assert.equal(b4List.some((e) => e.catId === 'hip_thrust_cinturon'), false, 'El Hip Thrust huérfano debe salir');
assert.equal(b4List.filter((e) => e.catId === 'puente_gluteos').length, 1, 'Debe quedar un solo Puente');
const b4PuenteAfter = b4List.find((e) => e.catId === 'puente_gluteos');
assert.equal(b4PuenteAfter.notes, 'nota hip', 'El Puente debe heredar las notas del Hip Thrust');
assert.equal(b4PuenteAfter.weightMode, 'total', 'El Puente debe quedar en kg total');
assert.equal(b4PuenteAfter.weight, 22.5, 'El Puente debe quedar en 22,5 kg');

// --- Run 9: con Hip Thrust en curso no se toca; al cerrar, se migra ---
const b4bHip = { ...b4Hip, sets: [{ reps: 9, weight: 25, done: true, doneL: true, doneR: true }] };
const b4bState = { activeDay: 'torso_a', catalogRev: 0, days: { pierna_b: [{ ...b4bHip }, { ...b4Puente }] } };
const b4b = makeHarness({ sm_gym_state_v1: JSON.stringify(b4bState) });
let b4bList = b4b.sandbox.__formaGymDebug.getState().days.pierna_b;
assert.equal(b4bList.some((e) => e.catId === 'hip_thrust_cinturon'), true, 'Con sesión en curso no debe migrar');
assert.equal(b4b.sandbox.__formaGymDebug.getState().catalogRev, 0, 'No debe marcar catalogRev si no migró');
b4bList.forEach((e) => { if (e.catId === 'hip_thrust_cinturon') e.sets.forEach((s) => { s.done = false; s.doneL = false; s.doneR = false; }); });
b4b.sandbox.__formaGymDebug.applyCatalogRev();
b4bList = b4b.sandbox.__formaGymDebug.getState().days.pierna_b;
assert.equal(b4bList.some((e) => e.catId === 'hip_thrust_cinturon'), false, 'Al cerrar la sesión debe migrar');
assert.equal(b4b.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 10: el merge del plan también debe sacar el Hip huérfano en el acto ---
const b4cPlan = {
  version: 'v8.0', updatedAt: '2026-12-10T00:00:00Z', constants: null,
  days: {
    torso_a: [], pierna_a: [], torso_b: [],
    pierna_b: [{
      order_key: '2', name: 'Puente de Glúteos en Colchoneta con Mancuerna',
      sets_expr: '4 x 10', target_sets: 4, target_reps_min: 10, target_reps_max: 10,
      rir: '1-2', target_weight_expr: 'Mancuerna 22,5 kg', target_weight_kg: 22.5,
      weight_mode: 'total', notes: 'Pausa 1 s'
    }]
  }
};
const b4c = makeHarness({
  sm_gym_state_v1: JSON.stringify({ activeDay: 'torso_a', catalogRev: 1, staleNotesCleanedV47: true, days: { pierna_b: [{ ...b4Hip }, { ...b4Puente }] } }),
  forma_plan_cache_v3: JSON.stringify(b4cPlan)
});
b4c.sandbox.__formaGymDebug.applyPlanToState({ force: true });
const b4cList = b4c.sandbox.__formaGymDebug.getState().days.pierna_b;
assert.equal(b4cList.some((e) => e.catId === 'hip_thrust_cinturon'), false, 'El merge del plan debe sacar el Hip huérfano');
assert.equal(b4cList.filter((e) => e.catId === 'puente_gluteos').length, 1);
const b4cPuente = b4cList.find((e) => e.catId === 'puente_gluteos');
assert.equal(b4cPuente.weight, 22.5);
assert.equal(b4cPuente.weightMode, 'total');
assert.equal(b4cPuente.notes, 'nota hip');

// --- Run 11: criterio de progresión (tope del rango + RIR 1-2 → subir peso; si no, +1 rep) ---
const mkProgEx = (reps, weight, rir, step, repMin, repMax, mark = false) => ({
  sets: reps.map((r) => ({ reps: r, weight, done: true, doneL: true, doneR: true })),
  weight, weightMode: 'total', perSetWeight: false, step, repMin, repMax, rir,
  progressionMark: mark
});
const prog1 = dbg.computeNextTarget(mkProgEx([12, 12, 12], 20, '1-2', 2.5, 8, 12));
assert.equal(prog1.weight, 22.5, '12-12-12 con RIR 1-2 debe subir 2,5 kg');
assert.equal(prog1.reps, 8, 'Al subir peso debe volver al piso del rango');
assert.equal(prog1.raised, true);
const prog2 = dbg.computeNextTarget(mkProgEx([10, 10, 9], 20, '1-2', 2.5, 8, 12));
assert.equal(prog2.weight, 20, 'Si no llegó al tope debe mantener el peso');
assert.equal(prog2.reps, 10, 'Si no llegó al tope debe apuntar a 1 rep más que la serie más baja');
assert.equal(prog2.raised, false);
const prog3 = dbg.computeNextTarget(mkProgEx([12, 12, 12], 20, '0', 2.5, 8, 12));
assert.equal(prog3.weight, 22.5, '12-12-12 debe subir aunque el RIR sea 0');
assert.equal(prog3.reps, 8, 'Al subir debe volver al piso del rango');
const prog3b = dbg.computeNextTarget(mkProgEx([12, 12, 12], 20, '3', 2.5, 8, 12));
assert.equal(prog3b.weight, 22.5, '12-12-12 debe subir aunque el RIR sea 3');
assert.equal(prog3b.reps, 8);
const prog4 = dbg.computeNextTarget(mkProgEx([10, 10, 9], 20, '1-2', 2.5, 8, 12, true));
assert.equal(prog4.weight, 22.5, 'La marca manual debe forzar la subida');
assert.equal(prog4.reps, 8, 'La marca manual debe resetear al piso del rango');
const prog5 = dbg.computeNextTarget({ ...mkProgEx([5, 5, 4], 0, '1', 2.5, 5, 8), weightMode: 'bodyweight' });
assert.equal(prog5.weight, 0, 'Bodyweight sin llegar al tope no debe sumar lastre');
assert.equal(prog5.reps, 5, 'Bodyweight sin llegar al tope debe apuntar a 5');
const prog6 = dbg.computeNextTarget({ ...mkProgEx([8, 8, 8], 0, '1', 2.5, 5, 8), weightMode: 'bodyweight' });
assert.equal(prog6.weight, 2.5, 'Bodyweight al tope con step > 0 debe sumar lastre');
assert.equal(prog6.reps, 5);
const dom5 = dbg.computeNextTarget({ ...mkProgEx([5, 5, 5, 5], 0, '1', 0, 5, 12), weightMode: 'bodyweight' });
assert.equal(dom5.weight, 0, 'Dominadas sin lastre no deben inventar peso');
assert.equal(dom5.reps, 6, 'Dominadas 5-5-5-5 deben apuntar a 6');
const dom12 = dbg.computeNextTarget({ ...mkProgEx([12, 12, 12, 12], 0, '1', 0, 5, 12), weightMode: 'bodyweight' });
assert.equal(dom12.weight, 0, 'Dominadas 4x12 siguen sin lastre');
assert.equal(dom12.reps, 12, 'Dominadas 4x12 se mantienen en 12');
const prog7 = dbg.computeNextTarget({
  sets: [{ reps: 12, weight: 20, done: true }, { reps: 12, weight: 20, done: false }, { reps: 12, weight: 20, done: false }],
  weight: 20, weightMode: 'total', perSetWeight: false, step: 2.5, repMin: 8, repMax: 12, rir: '1-2', progressionMark: false
});
assert.equal(prog7.weight, 20, 'Con series sin completar no debe subir');
assert.equal(prog7.reps, 12, 'Con series sin completar debe mantener el objetivo');
const prog0 = dbg.computeNextTarget(mkProgEx([15, 15, 15], 0, '1-2', 3.5, 12, 15));
assert.equal(prog0.weight, 0, 'Sin peso inicial cargado no debe inventar una carga');
assert.equal(prog0.reps, 15, 'Sin peso inicial debe mantener el tope de reps');

// --- Run 12: Gemelos Step se reemplaza por Gemelo Multipower en Pierna A ---
const gStep = {
  uid: 'test_gemelos', catId: 'gemelos_step', name: 'Gemelos Parado a 1 Pierna en Step', variant: 'Con Disco al Pecho',
  order: '5', weight: 20, weightMode: 'total', userWeight: true, notes: 'nota gemelo',
  sets: [{ reps: 14, weight: 20, done: false, doneL: false, doneR: false }]
};
const gState = { activeDay: 'torso_a', catalogRev: 1, days: { pierna_a: [gStep] } };
const g = makeHarness({ sm_gym_state_v1: JSON.stringify(gState) });
const gList = g.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(gList.some((e) => e.catId === 'gemelos_step'), false, 'El Step debe salir de Pierna A');
assert.equal(gList.filter((e) => e.catId === 'gemelo_multipower').length, 1, 'Debe quedar el Gemelo Multipower');
const gMulti = gList.find((e) => e.catId === 'gemelo_multipower');
assert.equal(gMulti.weightMode, 'total');
assert.equal(gMulti.step, 3.5);
assert.equal(gMulti.weight, 40, 'El peso inicial bilateral debe quedar en 40 kg totales');
assert.equal(g.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 12a: si el Multipower ya existe con peso 0, la migración lo completa a 40 ---
const gZero = makeHarness({ sm_gym_state_v1: JSON.stringify({
  activeDay: 'torso_a', catalogRev: 1,
  days: { pierna_a: [{ ...gMulti, weight: 0, workingWeight: 0, userWeight: false, sets: [{ reps: 12, weight: 0, done: false, doneL: false, doneR: false }] }] }
}) });
const gZeroEx = gZero.sandbox.__formaGymDebug.getState().days.pierna_a.find((e) => e.catId === 'gemelo_multipower');
assert.equal(gZeroEx.weight, 40, 'El peso 0 de la migración anterior debe completarse a 40');
assert.equal(gZeroEx.workingWeight, 40);
assert.equal(gZeroEx.userWeight, true);
const gOld = makeHarness({ sm_gym_state_v1: JSON.stringify({
  activeDay: 'torso_a', catalogRev: 1,
  days: { pierna_a: [{
    uid: 'test_gem_old', catId: 'gemelo_multipower', name: 'Gemelo Parado en Multipower (Agarre desde Abajo)',
    variant: 'Barra desde abajo', variants: ['Barra desde abajo'], order: '5', weight: 0, weightMode: 'total',
    userWeight: false, notes: '', sets: [{ reps: 12, weight: 0, done: false, doneL: false, doneR: false }]
  }] }
}) });
const gOldEx = gOld.sandbox.__formaGymDebug.getState().days.pierna_a.find((e) => e.catId === 'gemelo_multipower');
assert.equal(gOldEx.variants.includes('Bilateral (ambas piernas)'), true, 'Debe migrar la variante vieja a Bilateral');
assert.equal(gOldEx.variants.includes('Unilateral (una pierna)'), true, 'Debe agregar la variante Unilateral');
assert.equal(gOldEx.variant, 'Bilateral (ambas piernas)');
assert.equal(gOldEx.weight, 40);

// --- Run 13: con Gemelos Step en curso no se toca; al cerrar, migra ---
const gStepBusy = { ...gStep, sets: [{ reps: 14, weight: 20, done: true, doneL: true, doneR: true }] };
const g2 = makeHarness({ sm_gym_state_v1: JSON.stringify({ activeDay: 'torso_a', catalogRev: 1, days: { pierna_a: [gStepBusy] } }) });
let g2List = g2.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(g2List.some((e) => e.catId === 'gemelos_step'), true, 'Con Step en curso no debe migrar');
assert.equal(g2.sandbox.__formaGymDebug.getState().catalogRev, 1, 'No debe avanzar catalogRev si no migró');
g2List.forEach((e) => { if (e.catId === 'gemelos_step') e.sets.forEach((s) => { s.done = false; s.doneL = false; s.doneR = false; }); });
g2.sandbox.__formaGymDebug.applyCatalogRev();
g2List = g2.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(g2List.some((e) => e.catId === 'gemelos_step'), false, 'Al cerrar debe migrar a Multipower');
assert.equal(g2List.some((e) => e.catId === 'gemelo_multipower'), true);
assert.equal(g2.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 12b: si el plan ya insertó el Multipower, sacar el Step huérfano ---
const gBothState = {
  activeDay: 'torso_a', catalogRev: 1, staleNotesCleanedV47: true,
  days: { pierna_a: [{ ...gMulti, notes: 'nota multi' }, { ...gStep }] }
};
const gBoth = makeHarness({ sm_gym_state_v1: JSON.stringify(gBothState) });
const gBothList = gBoth.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(gBothList.some((e) => e.catId === 'gemelos_step'), false, 'El Step huérfano debe salir');
assert.equal(gBothList.filter((e) => e.catId === 'gemelo_multipower').length, 1);
assert.equal(gBothList.find((e) => e.catId === 'gemelo_multipower').notes, 'nota multi', 'No debe pisar notas propias del Multipower');
assert.equal(gBoth.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 12c: con Step huérfano en curso no se toca; al cerrar, sale ---
const gBothBusy = makeHarness({ sm_gym_state_v1: JSON.stringify({
  activeDay: 'torso_a', catalogRev: 1,
  days: { pierna_a: [{ ...gMulti }, { ...gStepBusy }] }
}) });
let gBothBusyList = gBothBusy.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(gBothBusyList.some((e) => e.catId === 'gemelos_step'), true, 'Con Step en curso no debe sacarlo');
assert.equal(gBothBusy.sandbox.__formaGymDebug.getState().catalogRev, 1);
gBothBusyList.forEach((e) => { if (e.catId === 'gemelos_step') e.sets.forEach((s) => { s.done = false; s.doneL = false; s.doneR = false; }); });
gBothBusy.sandbox.__formaGymDebug.applyCatalogRev();
gBothBusyList = gBothBusy.sandbox.__formaGymDebug.getState().days.pierna_a;
assert.equal(gBothBusyList.some((e) => e.catId === 'gemelos_step'), false, 'Al cerrar debe salir el Step huérfano');
assert.equal(gBothBusy.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 12d: con catalogRev 2, un Gemelo viejo (0 kg / variante Barra) se repara ---
const gRev2 = makeHarness({ sm_gym_state_v1: JSON.stringify({
  activeDay: 'torso_a', catalogRev: 2,
  days: { pierna_a: [{
    uid: 'test_gem_rev2', catId: 'gemelo_multipower', name: 'Gemelo Parado en Multipower (Agarre desde Abajo)',
    variant: 'Barra desde abajo', variants: ['Barra desde abajo'], order: '5', weight: 0, weightMode: 'total',
    userWeight: false, notes: '', sets: [{ reps: 12, weight: 0, done: false, doneL: false, doneR: false }]
  }] }
}) });
const gRev2Ex = gRev2.sandbox.__formaGymDebug.getState().days.pierna_a.find((e) => e.catId === 'gemelo_multipower');
assert.equal(gRev2Ex.weight, 40, 'Con rev 2 el Gemelo viejo debe repararse a 40');
assert.equal(gRev2Ex.variant, 'Bilateral (ambas piernas)');
assert.equal(gRev2Ex.variants.includes('Unilateral (una pierna)'), true);

// --- Run 14: el fin de sesión aplica el criterio automático ---
const rProg = makeHarness();
const stProg = rProg.sandbox.__formaGymDebug.getState();
const pressProg = stProg.days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
pressProg.weight = 45;
pressProg.workingWeight = 45;
pressProg.rir = '1-2';
pressProg.sets.forEach((s) => { s.reps = 12; s.weight = 45; s.done = true; s.doneL = true; s.doneR = true; });
rProg.doc.getElementById('finish-workout-btn').click();
const pressAfterProg = rProg.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(pressAfterProg.workingWeight, 48.5, 'El fin de sesión debe aplicar la subida por criterio (barra +3,5 kg)');
assert.equal(pressAfterProg.sets[0].reps, 8, 'El fin de sesión debe resetear el objetivo al piso del rango');
assert.equal(pressAfterProg.nextWeightPending, true);
const histAfterFirst = rProg.sandbox.__formaGymDebug.getHistory().length;
rProg.doc.getElementById('finish-workout-btn').click();
const pressAfterDouble = rProg.sandbox.__formaGymDebug.getState().days.torso_a.find((e) => e.catId === 'press_inclinado_barra');
assert.equal(pressAfterDouble.workingWeight, 48.5, 'El doble fin no debe revertir la subida');
assert.equal(pressAfterDouble.sets[0].reps, 8, 'El doble fin no debe cambiar el objetivo de reps');
assert.equal(rProg.sandbox.__formaGymDebug.getHistory().length, histAfterFirst, 'El doble fin no debe duplicar la sesión vacía');

// --- Run 15: dominadas viejas (3x8, step 2,5) migran a 4x5-12 peso corporal ---
const oldDom = {
  uid: 'test_dom_old', catId: 'dominadas', name: 'Dominadas', variant: 'Agarre Prono',
  variants: ['Agarre Neutro'], order: '3', weight: 0, weightMode: 'weighted', userWeight: true,
  step: 2.5, repMin: 8, repMax: 8, rir: '1', notes: '',
  sets: [8, 8, 8].map((r) => ({ reps: r, weight: 0, done: false, doneL: false, doneR: false }))
};
const domMig = makeHarness({ sm_gym_state_v1: JSON.stringify({ activeDay: 'torso_a', catalogRev: 2, days: { torso_b: [oldDom] } }) });
const domMigrated = domMig.sandbox.__formaGymDebug.getState().days.torso_b.find((e) => e.catId === 'dominadas');
assert.equal(domMigrated.sets.length, 4, 'Dominadas viejas deben migrar a 4 series');
assert.equal(domMigrated.sets.map((s) => s.reps).join(','), '5,5,5,5');
assert.equal(domMigrated.sets.every((s) => s.weight === 0), true, 'Dominadas migradas sin lastre');
assert.equal(domMigrated.step, 0, 'Dominadas migradas sin salto de lastre');
assert.equal(domMigrated.repMin, 5);
assert.equal(domMigrated.repMax, 12);
assert.equal(domMigrated.weightMode, 'bodyweight');
assert.equal(domMig.sandbox.__formaGymDebug.getState().catalogRev, 4);

// --- Run 16: si hay una sesión de dominadas en curso, la migración espera ---
const domBusy = { ...oldDom, sets: oldDom.sets.map((s) => ({ ...s, done: true, doneL: true, doneR: true })) };
const domWait = makeHarness({ sm_gym_state_v1: JSON.stringify({ activeDay: 'torso_b', catalogRev: 2, days: { torso_b: [domBusy] } }) });
assert.equal(domWait.sandbox.__formaGymDebug.getState().days.torso_b[0].sets.length, 3, 'Con dominadas en curso no debe migrar');
assert.equal(domWait.sandbox.__formaGymDebug.getState().catalogRev, 2);

// --- Run 17: plan v9.0 reemplaza oficiales viejos, conserva custom y pesos, y mapea ejercicios nuevos ---
const v9PlanCache = {
  version: 'v9.0', updatedAt: '2026-12-17T12:00:00Z', constants: null,
  days: {
    torso_a: [
      { order_key: '1', name: 'Press Inclinado con Mancuernas (30°)', sets_expr: '3 x 8 parejo (RIR 1-2)', target_sets: 3, target_reps_min: 8, target_reps_max: 8, rir: '1-2', target_weight_expr: '22,5 kg c/u', target_weight_kg: 22.5, weight_mode: 'dumbbell', notes: 'n' },
      { order_key: '8A', name: 'Vuelo Posterior Unilateral en Polea (Brazo Extendido)', sets_expr: '3 x 15 parejo / lado (RIR 1)', target_sets: 3, target_reps_min: 15, target_reps_max: 15, rir: '1', target_weight_expr: 'Carga base', target_weight_kg: null, weight_mode: null, notes: 'a' },
      { order_key: '8B', name: 'Jalón a la Cara — Retracción Escapular (Sin Rotación Externa)', sets_expr: '2 x 10-12 parejo (RIR 1-2)', target_sets: 2, target_reps_min: 10, target_reps_max: 12, rir: '1-2', target_weight_expr: '15-18 kg', target_weight_kg: 15, weight_mode: null, notes: 'b' }
    ],
    pierna_a: [
      { order_key: '7', name: 'Gemelos en Prensa Sentado', sets_expr: '2 x 12-15 parejo (RIR 1-2)', target_sets: 2, target_reps_min: 12, target_reps_max: 15, rir: '1-2', target_weight_expr: 'Carga progresiva', target_weight_kg: null, weight_mode: null, notes: 'g' }
    ],
    torso_b: [
      { order_key: '7', name: 'Crunch Inverso en Colchoneta (Retroversión Pélvica)', sets_expr: '4 x 12-15 controladas (RIR 1-2)', target_sets: 4, target_reps_min: 12, target_reps_max: 15, rir: '1-2', target_weight_expr: 'Peso corporal', target_weight_kg: null, weight_mode: 'bodyweight', notes: 'c' }
    ],
    pierna_b: [
      { order_key: '2', name: 'Extensión de Tríceps en Polea Barra Plana', sets_expr: '3 x 10 parejo (RIR 1)', target_sets: 3, target_reps_min: 10, target_reps_max: 10, rir: '1', target_weight_expr: '40 kg', target_weight_kg: 40, weight_mode: null, notes: 't' },
      { order_key: '4', name: 'Pullover en Polea Alta (Brazo Casi Recto)', sets_expr: '3 x 12-15 parejo (RIR 1-2)', target_sets: 3, target_reps_min: 12, target_reps_max: 15, rir: '1-2', target_weight_expr: '15-22,5 kg', target_weight_kg: 15, weight_mode: null, notes: 'p' },
      { order_key: '6', name: 'Curl Invertido en Polea Baja o Barra W (Antebrazo)', sets_expr: '2 x 12-15 parejo (RIR 1-2)', target_sets: 2, target_reps_min: 12, target_reps_max: 15, rir: '1-2', target_weight_expr: 'Carga ligera', target_weight_kg: null, weight_mode: null, notes: 'ci' },
      { order_key: '7B', name: 'Deadbug Controlado', sets_expr: '2 x 12 / lado (Control)', target_sets: 2, target_reps_min: 12, target_reps_max: 12, rir: null, target_weight_expr: 'Peso corporal', target_weight_kg: null, weight_mode: 'bodyweight', notes: 'd' }
    ]
  }
};
const oldV8State = {
  activeDay: 'torso_a', catalogRev: 4, appliedPlanSig: {},
  planMigrationOfficial: { torso_a: ['press_inclinado_manc'], pierna_b: ['prensa_45'] },
  days: {
    torso_a: [
      { ...oldPress, weight: 20, workingWeight: 20, userWeight: true, sets: [{ reps: 8, weight: 20, done: false }] },
      { uid: 'custom1', catId: '__custom__', name: 'Mi ejercicio', variant: 'Estándar', order: '•', weight: 10, weightMode: 'total', sets: [{ reps: 10, weight: 10, done: false }], repMin: 8, repMax: 12 },
      { uid: 'extra_sillon', catId: 'sillon_cuads', name: 'Sillón de Cuádriceps', variant: 'Bilateral (Pausa 1s arriba)', variants: ['Bilateral (Pausa 1s arriba)'], order: '10', weight: 38, weightMode: 'total', sets: [{ reps: 12, weight: 38, done: false }], repMin: 10, repMax: 12 }
    ],
    torso_b: [
      { uid: 'old_dom', catId: 'dominadas', name: 'Dominadas Pronas (o Neutras)', variant: 'Agarre Prono', variants: ['Agarre Prono'], order: '3', weight: 0, weightMode: 'bodyweight', step: 0, repMin: 5, repMax: 12, sets: [{ reps: 5, weight: 0, done: false, doneL: false, doneR: false }] },
      { uid: 'manual_extra', catId: 'silla_romana', name: 'Elevaciones de Piernas en Silla Romana', variant: 'Silla Romana (Apoyo codos)', variants: ['Silla Romana (Apoyo codos)'], order: '11', manual: true, weight: 0, weightMode: 'bodyweight', sets: [{ reps: 12, weight: 0, done: false }], repMin: 12, repMax: 15 }
    ],
    pierna_b: [{ uid: 'old_prensa_b', catId: 'prensa_45', name: 'Prensa a 45°', variant: 'Pies ancho cadera, puntas rotadas', variants: ['Pies ancho cadera, puntas rotadas'], order: '1', weight: 75, weightMode: 'total', sets: [{ reps: 10, weight: 75, done: false }] }]
  }
};
const rV9 = makeHarness({ sm_gym_state_v1: JSON.stringify(oldV8State), forma_plan_cache_v3: JSON.stringify(v9PlanCache) });
rV9.sandbox.__formaGymDebug.applyPlanToState({ force: true });
const v9st = rV9.sandbox.__formaGymDebug.getState();
assert.equal(v9st.appliedPlanVersions.torso_a, 'v9.0', 'Debe registrar la versión v9.0 aplicada');
assert.equal(v9st.days.torso_a.some((e) => e.catId === 'vuelo_posterior_polea'), true, 'Vuelo Posterior debe mapear a su catálogo');
assert.equal(v9st.days.torso_a.some((e) => e.catId === 'jalon_cara'), true, 'Jalón a la Cara debe mapear a su catálogo');
const v9Press = v9st.days.torso_a.find((e) => e.catId === 'press_inclinado_manc');
assert.equal(v9Press.weight, 20, 'El peso del usuario debe sobrevivir al cambio de versión');
assert.equal(v9Press.userWeight, true);
assert.equal(v9st.days.torso_a.some((e) => e.catId === '__custom__' && e.name === 'Mi ejercicio'), true, 'El ejercicio personalizado debe sobrevivir');
assert.equal(v9st.days.torso_a.some((e) => e.catId === 'sillon_cuads'), true, 'El extra agregado desde catálogo (no oficial) debe sobrevivir con guard');
assert.equal(v9st.days.torso_b.some((e) => e.catId === 'silla_romana' && e.manual === true), true, 'El extra manual del catálogo debe sobrevivir');
assert.equal(v9st.days.torso_b.some((e) => e.catId === 'dominadas'), false, 'Los ejercicios oficiales viejos deben salir al cambiar a v9');
assert.equal(v9st.days.torso_b.some((e) => e.catId === 'crunch_inverso'), true);
assert.ok(!v9st.planMigrationOfficial || !v9st.planMigrationOfficial.torso_a, 'El guard de migración debe consumirse por día');
assert.equal(v9st.days.pierna_b.some((e) => e.catId === 'prensa_45'), false, 'La Prensa oficial vieja de pierna_b no debe quedar como extra');
assert.equal(v9st.days.pierna_a.some((e) => e.catId === 'gemelos_prensa'), true, 'Gemelos en Prensa no debe confundirse con Prensa 45');
assert.equal(v9st.days.pierna_a.some((e) => e.catId === 'prensa_45'), false);
const v9Triceps = v9st.days.pierna_b.find((e) => e.catId === 'triceps_polea_alta');
assert.ok(v9Triceps && v9Triceps.variant.includes('Barra Plana'), 'Tríceps Barra Plana debe usar la variante de barra plana');
assert.equal(v9st.days.pierna_b.some((e) => e.catId === 'pullover_polea'), true);
const v9Inv = v9st.days.pierna_b.find((e) => e.catId === 'curl_invertido');
assert.ok(v9Inv, 'Curl Invertido debe tener su propio catálogo, no Curl Barra W');
assert.ok(v9Inv.variant.includes('Polea Baja'), 'Curl Invertido con Polea en el nombre usa la variante de polea');

// --- Run 18: DAYS_TEMPLATE v9 alineado al plan oficial (series, reps, peso, RIR) ---
const rTpl = makeHarness();
const tplSt = rTpl.sandbox.__formaGymDebug.getState();
const tplPA = tplSt.days.pierna_a;
const tplPrensa = tplPA.find((e) => e.catId === 'prensa_45');
assert.equal(tplPrensa.sets.length, 3, 'Prensa v9: 3 series');
assert.equal(tplPrensa.sets[0].reps, 10, 'Prensa v9: 10 reps');
assert.equal(tplPrensa.weight, 80, 'Prensa v9: 80 kg');
const tplPuente = tplPA.find((e) => e.catId === 'puente_gluteos');
assert.equal(tplPuente.sets.length, 3, 'Puente v9: 3 series');
assert.equal(tplPuente.sets[0].reps, 12, 'Puente v9: 12 reps');
assert.equal(tplPuente.weight, 25, 'Puente v9: 25 kg');
const tplStep = tplPA.find((e) => e.catId === 'step_down');
assert.equal(tplStep.sets.length, 2, 'Step Down v9: 2 series');
assert.equal(tplStep.sets[0].reps, 15, 'Step Down v9: 15 reps');
assert.equal(tplStep.weight, 0);
const tplTob = tplPA.find((e) => e.catId === 'elev_pierna_tobillera');
assert.equal(tplTob.sets.length, 3, 'Tobillera v9: 3 series');
assert.equal(tplTob.sets[0].reps, 11, 'Tobillera v9: 11 reps');
assert.equal(tplTob.weight, 3);
const tplJB = tplSt.days.torso_b.find((e) => e.catId === 'jalon_pecho');
assert.equal(tplJB.sets.length, 4, 'Jalón Torso B v9: 4 series');
assert.equal(tplJB.sets[0].reps, 10, 'Jalón Torso B v9: 10 reps');
assert.equal(tplJB.weight, 66);
const tplEB = tplSt.days.torso_b.find((e) => e.catId === 'elev_laterales_polea');
assert.equal(tplEB.sets.length, 3, 'Elev. laterales Torso B v9: 3 series');
assert.equal(tplEB.sets[0].reps, 10);
assert.equal(tplEB.weight, 15);
assert.equal(tplEB.rir, '2');
const tplJA = tplSt.days.torso_a.find((e) => e.catId === 'jalon_pecho');
assert.equal(tplJA.sets.length, 3, 'Jalón Torso A v9: 3 series');
assert.equal(tplJA.sets[0].reps, 11);
const tplEL = tplSt.days.torso_a.find((e) => e.catId === 'elev_laterales_polea');
assert.equal(tplEL.sets.length, 4);
assert.equal(tplEL.sets[0].reps, 10);
assert.equal(tplEL.weight, 10);
const tplCA = tplSt.days.torso_a.find((e) => e.catId === 'crunch_maquina');
assert.equal(tplCA.sets.length, 4);
assert.equal(tplCA.sets[0].reps, 10);
assert.equal(tplCA.weight, 52);
const tplTri = tplSt.days.pierna_b.find((e) => e.catId === 'triceps_polea_alta');
assert.ok(tplTri.variant.includes('Barra Plana'), 'Tríceps V-Shape: variante Barra Plana');
assert.equal(tplTri.sets.length, 3, 'Tríceps barra plana v9: 3 series');
assert.equal(tplTri.sets[0].reps, 10);
assert.equal(tplTri.weight, 40);
assert.equal(tplTri.rir, '1');
const tplHead = tplSt.days.pierna_b.find((e) => e.catId === 'triceps_sobre_cabeza');
assert.equal(tplHead.sets.length, 3, 'Tríceps sobre cabeza v9: 3 series');
assert.equal(tplHead.sets[0].reps, 12);
assert.equal(tplHead.weight, 15);
const tplEV = tplSt.days.pierna_b.find((e) => e.catId === 'elev_laterales_polea');
assert.equal(tplEV.sets.length, 4, 'Elev. laterales V-Shape v9: 4 series');
assert.equal(tplEV.sets[0].reps, 10);
assert.equal(tplEV.weight, 10, 'Elev. laterales V-Shape: peso 10 kg del plan, no 15');
const tplCV = tplSt.days.pierna_b.find((e) => e.catId === 'crunch_maquina');
assert.equal(tplCV.sets.length, 3, 'Crunch V-Shape v9: 3 series');
assert.equal(tplCV.sets[0].reps, 12);
assert.equal(tplCV.weight, 52);
const tplDead = tplSt.days.pierna_b.find((e) => e.catId === 'deadbug');
assert.equal(tplDead.sets.length, 2, 'Deadbug v9: 2 series');
assert.equal(tplDead.sets[0].reps, 12);

// --- Run 18 (v42): Mala técnica frena subida automática ---
const btEx = {
  catId: 'press_inclinado_barra', weight: 45, weightMode: 'total', step: 3.5,
  repMin: 8, repMax: 10, rir: '1-2', progressionMark: false,
  notes: 'Mala técnica',
  sets: [{ reps: 10, weight: 45, done: true }, { reps: 10, weight: 45, done: true }, { reps: 10, weight: 45, done: true }]
};
const btTarget = dbg.computeNextTarget(btEx);
assert.equal(btTarget.raised, false, 'Mala técnica debe frenar subida automática');
assert.equal(btTarget.weight, 45);

// --- Run 19 (v42): catalogRev 3 -> 4 migra Torso A #1 y Remo a Barra W ---
const rev3State = {
  activeDay: 'torso_a', catalogRev: 3,
  days: {
    torso_a: [
      { ...oldPress, order: '1', catId: 'press_inclinado_manc' },
      { uid: 'r5a', order: '5', catId: 'remo_esternal', name: 'Remo en Máquina', variant: 'Agarre Neutro (Pos. 1)', variants: ['Agarre Neutro (Pos. 1)'], weight: 52, weightMode: 'total', sets: [{ reps: 12, weight: 52, done: false }] }
    ],
    torso_b: [
      { uid: 'r5b', order: '5', catId: 'remo_esternal', name: 'Remo en Máquina', variant: 'Agarre Neutro (Pos. 1)', variants: ['Agarre Neutro (Pos. 1)'], weight: 45, weightMode: 'total', sets: [{ reps: 11, weight: 45, done: false }] }
    ]
  }
};
const rRev4 = makeHarness({ sm_gym_state_v1: JSON.stringify(rev3State) });
const sRev4 = rRev4.sandbox.__formaGymDebug.getState();
assert.equal(sRev4.catalogRev, 4);
assert.equal(sRev4.days.torso_a[0].catId, 'press_inclinado_barra');
assert.equal(sRev4.days.torso_a[0].variants.length, 0);
assert.equal(sRev4.days.torso_a[1].catId, 'remo_barra');
assert.equal(sRev4.days.torso_a[1].variant, 'Barra W');
assert.equal(sRev4.days.torso_b[0].catId, 'remo_barra');
assert.equal(sRev4.days.torso_b[0].variant, 'Barra W');

// --- Run 20 (v42): findLastGhost / Sesión anterior dentro de la misma semana ---
const sameWeekHist = [{
  id: 'sess_mon', dayId: 'torso_a', dayTitle: 'Lunes — Torso A',
  isoDate: new Date(Date.now() - 2 * 86400000).toISOString(), dateLabel: '29/12',
  durationSec: 3600, keepText: '',
  exercises: [{ order: '5', catId: 'remo_barra', name: 'Remo con Barra', variant: 'Barra W', weight: 42.5, weightMode: 'total', rir: '1-2', notes: '', sets: [{ reps: 12, weight: 42.5 }, { reps: 12, weight: 42.5 }, { reps: 11, weight: 42.5 }] }]
}];
const rSameWk = makeHarness({ sm_gym_history_v1: JSON.stringify(sameWeekHist) });
rSameWk.doc.querySelectorAll('.day-tab').find((t) => t.dataset.day === 'torso_b').click();
const remoCardB = rSameWk.doc.getElementById('ex-list').children.find((c) => c.querySelector('.prev-session-kicker') && c.querySelector('.prev-session-kicker').textContent.includes('29/12'));
assert.ok(remoCardB, 'Torso B debe mostrar la Sesión anterior de Remo con Barra del mismo lunes (29/12)');
assert.match(remoCardB.querySelector('.prev-session-values').textContent, /42,5/);

// --- Run 21 (v47): cleanupStaleSessionNotesOnce limpia notas viejas en días inactivos sin tocar sesión en curso ---
const legacyNotesState = {
  activeDay: 'torso_a',
  catalogRev: 4,
  workoutTimer: { status: 'idle', startedAt: null, accumulatedMs: 0 },
  days: {
    torso_a: [{
      uid: 'ln_a1', order: '1', catId: 'press_inclinado_barra', name: 'Press Inclinado con Barra (30°)',
      variant: '', variants: [], weight: 45, weightMode: 'total', step: 2.5, repMin: 8, repMax: 9,
      sets: [{ reps: 8, weight: 45, done: false, doneL: false, doneR: false }],
      rir: '1-2', notes: 'Nota vieja pre-v43'
    }],
    torso_b: [{
      uid: 'ln_b1', order: '5', catId: 'remo_barra', name: 'Remo con Barra',
      variant: 'Barra W', variants: ['Barra W', 'Barra Plana'], weight: 42.5, weightMode: 'total', step: 2.5, repMin: 11, repMax: 12,
      sets: [{ reps: 11, weight: 42.5, done: true, doneL: false, doneR: false }],
      rir: '1-2', notes: 'Nota en sesion activa'
    }],
    pierna_a: [],
    pierna_b: []
  }
};
const rNotes = makeHarness({ sm_gym_state_v1: JSON.stringify(legacyNotesState) });
const sNotes1 = rNotes.sandbox.__formaGymDebug.getState();
assert.equal(sNotes1.days.torso_a[0].notes, '', 'Debe limpiar notas viejas en día inactivo');
assert.equal(sNotes1.days.torso_b[0].notes, 'Nota en sesion activa', 'No debe tocar notas de un día con series hechas');
assert.ok(!sNotes1.staleNotesCleanedV47, 'No debe marcar staleNotesCleanedV47 mientras haya un día ocupado');
sNotes1.days.torso_b[0].sets[0].done = false;
rNotes.sandbox.__formaGymDebug.cleanupStaleSessionNotesOnce();
assert.equal(sNotes1.days.torso_b[0].notes, '', 'Al liberar torso_b debe limpiar la nota vieja pendiente');
assert.equal(sNotes1.staleNotesCleanedV47, true, 'Debe marcar staleNotesCleanedV47=true al quedar todo limpio');
sNotes1.days.torso_a[0].notes = 'Nota nueva real';
rNotes.sandbox.__formaGymDebug.cleanupStaleSessionNotesOnce();
assert.equal(sNotes1.days.torso_a[0].notes, 'Nota nueva real', 'No debe volver a borrar notas nuevas tras limpiar una vez');
"""
        runner_fd, runner_path = tempfile.mkstemp(suffix="-gym-runtime.js", text=True)
        try:
            with os.fdopen(runner_fd, "w", encoding="utf-8") as runner_file:
                runner_file.write(node_gym_runner)
            proc = subprocess.run(
                ["node", runner_path, str(gym_html_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
        finally:
            try:
                os.unlink(runner_path)
            except OSError:
                pass
        self.assertEqual(proc.returncode, 0, f"Fallo en runtime de Gym:\n{proc.stderr}")
        gym_src = gym_html_path.read_text(encoding="utf-8")
        self.assertRegex(
            gym_src,
            r'data-day="pierna_a"[\s\S]{0,160}?Pierna Completa',
            "La pestaña de pierna debe llamarse Pierna Completa",
        )

    def test_gym_inputs_weights_and_no_sync_overwrite_loop(self) -> None:
        app_js = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
        # 1) app.js: forma-gym-updated must NOT trigger scheduleCloudPush
        msg_block_match = re.search(
            r"window\.addEventListener\('message',\s*\(e\)\s*=>\s*\{([\s\S]*?)\}\);",
            app_js,
        )
        self.assertIsNotNone(msg_block_match, "No se encontro listener de message en app.js")
        msg_block = msg_block_match.group(1)
        self.assertIn("forma-logs-updated", msg_block)
        self.assertIn("forma-gym-updated", msg_block)
        gym_branch = re.search(r"forma-gym-updated[\s\S]*?(?=else\s+if|\}\);|$)", msg_block)
        self.assertIsNotNone(gym_branch)
        self.assertNotIn(
            "scheduleCloudPush",
            gym_branch.group(0),
            "forma-gym-updated en app.js no debe disparar scheduleCloudPush (causa bucle infinito)",
        )

        # 2) gym/index.html: live inputs, comma decimals, focus preservation & no sync overwrite
        gym_html_path = REPO_ROOT / "gym" / "index.html"
        node_runner = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const gymHtml = fs.readFileSync(process.argv[2] || process.argv[1], 'utf8');
const scripts = [];
const scriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let sm;
while ((sm = scriptRe.exec(gymHtml)) !== null) {
  if (sm[1].trim()) scripts.push(sm[1]);
}
const mainScript = scripts[scripts.length - 1];

(async () => {
  const store = {
    forma_supabase_session_v1: JSON.stringify({
      access_token: 'tok_test',
      refresh_token: 'ref_test',
      expires_at: Date.now() + 3600000
    })
  };
  let remoteWeightKg = 22.5;
  const parentMessages = [];
  const winListeners = {};
  const byId = new Map();

  class ClassList {
    constructor(el) { this.el = el; this._set = new Set(); }
    _syncFromAttr(val) { this._set = new Set(String(val || '').split(/\s+/).filter(Boolean)); }
    _syncToAttr() { this.el._attrs.class = [...this._set].join(' '); }
    add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._syncToAttr(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToAttr(); }
    toggle(c, force) {
      if (force === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); }
      else if (force) this._set.add(c); else this._set.delete(c);
      this._syncToAttr();
      return this._set.has(c);
    }
    contains(c) { return this._set.has(c); }
  }

  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentNode = null;
      this._attrs = {};
      this.dataset = {};
      this.style = {};
      this._listeners = {};
      this.classList = new ClassList(this);
      this._text = '';
      this.value = '';
      this.selected = false;
      this.files = [];
      this.rows = 1;
      this.type = '';
      this.min = '';
      this.step = '';
      this.inputMode = '';
      this.autocomplete = '';
      this.spellcheck = true;
      this.placeholder = '';
      this.title = '';
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v); byId.set(String(v), this); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this._attrs.class = String(v || ''); this.classList._syncFromAttr(v); }
    get isConnected() {
      let cur = this;
      while (cur) { if (cur === doc.body) return true; cur = cur.parentNode; }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get textContent() {
      if (!this.children.length) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this.children = []; this._text = String(v ?? ''); }
    get innerHTML() {
      if (!this.children.length) return this._text;
      return this.children.map((c) => `<${c.tagName.toLowerCase()} class="${c.className}">${c.innerHTML}</${c.tagName.toLowerCase()}>`).join('');
    }
    set innerHTML(v) { this.children = []; this._text = String(v ?? ''); }
    setAttribute(k, v) {
      this._attrs[k] = String(v);
      if (k === 'id') byId.set(String(v), this);
      if (k === 'class') this.classList._syncFromAttr(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) { return this._attrs[k] ?? null; }
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      const refIdx = this.children.indexOf(ref);
      child.parentNode = this;
      if (refIdx < 0) this.children.push(child); else this.children.splice(refIdx, 0, child);
      return child;
    }
    replaceWith(next) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) {
        next.parentNode = this.parentNode;
        this.parentNode.children[idx] = next;
        this.parentNode = null;
      }
    }
    addEventListener(ev, fn) {
      if (!this._listeners[ev]) this._listeners[ev] = [];
      this._listeners[ev].push(fn);
    }
    dispatchEvent(evObj) {
      const ev = typeof evObj === 'string' ? { type: evObj } : evObj;
      const list = this._listeners[ev.type] || [];
      for (const fn of list) fn.call(this, ev);
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
    querySelectorAll(sel) {
      const res = [];
      const walk = (n) => {
        for (const ch of n.children) { if (matchesSel(ch, sel)) res.push(ch); walk(ch); }
      };
      walk(this);
      return res;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function matchesSel(el, sel) {
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    const mAttr = sel.match(/^\[([^\]]+)\]$/);
    if (mAttr) return Object.prototype.hasOwnProperty.call(el._attrs, mAttr[1]);
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  const doc = {
    body: new El('body'),
    activeElement: null,
    _listeners: {},
    createElement: (tag) => new El(tag),
    createTextNode: (t) => { const e = new El('#text'); e._text = String(t); return e; },
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener: (ev, fn) => {
      if (!doc._listeners[ev]) doc._listeners[ev] = [];
      doc._listeners[ev].push(fn);
    }
  };

  const bodyOpenIdx = gymHtml.search(/<body[^>]*>/i);
  const bodyTagEnd = gymHtml.indexOf('>', bodyOpenIdx) + 1;
  const lastScriptIdx = gymHtml.lastIndexOf('<script>');
  const bodyHtml = gymHtml.slice(bodyTagEnd, lastScriptIdx);
  const tagRe = /<([a-z0-9]+)([^>]*)>/gi;
  let tm;
  while ((tm = tagRe.exec(bodyHtml)) !== null) {
    const tag = tm[1].toLowerCase();
    if (tag === 'script' || tag === 'style') continue;
    const el = new El(tag);
    for (const am of tm[2].matchAll(/([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g)) el.setAttribute(am[1], am[2]);
    doc.body.appendChild(el);
  }

  const pendingTimers = [];
  const sandbox = {
    Math, Number, String, Array, Object, JSON, Date, Set, Map, RegExp, Error, Promise,
    URLSearchParams, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN,
    Intl, console,
    confirm: () => true,
    setTimeout: (fn) => { pendingTimers.push(fn); return pendingTimers.length; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    navigator: { onLine: true, clipboard: { writeText: async () => {} } },
    location: { protocol: 'https:', origin: 'https://example.test', pathname: '/mini-apps/gym/', search: '' },
    history: { length: 1, replaceState: () => {} },
    document: doc,
    window: null,
    parent: { postMessage: (msg, origin) => parentMessages.push({ msg, origin }) },
    fetch: async (url) => {
      if (url.includes('routine_days')) {
        return { ok: true, status: 200, json: async () => [{ id: 1, day_key: 'torso_a', label: 'Torso A' }] };
      }
      if (url.includes('routine_exercises')) {
        return {
          ok: true, status: 200,
          json: async () => [{
            day_id: 1, order_key: '1', name: 'Press Inclinado con Mancuernas (30°)',
            sets_expr: '3 x 8 parejo', target_sets: 3, target_reps_min: 8, target_reps_max: 8,
            rir: '1-2', target_weight_expr: '22,5 kg c/u', target_weight_kg: remoteWeightKg,
            weight_mode: 'dumbbell', notes: 'Pauta'
          }]
        };
      }
      if (url.includes('plan_versions')) {
        return { ok: true, status: 200, json: async () => [{ version: 'v8.0', constants: {} }] };
      }
      if (url.includes('weekly_reviews')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:mock' }
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = (ev, fn) => {
    if (!winListeners[ev]) winListeners[ev] = [];
    winListeners[ev].push(fn);
  };

  vm.runInNewContext(mainScript, sandbox, { filename: 'gym-inline-runtime.js' });
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));

  // Locate Press Inclinado card (only card in torso_a after initial Supabase sync, or index 1 if default)
  const cards = doc.getElementById('ex-list').children;
  const pressCard = cards.find((c) => c.querySelector('.weight-input') && !c.classList.contains('posture-card')) || cards[0];
  assert.ok(pressCard, 'Debe existir tarjeta de Press Inclinado');

  const wInput = pressCard.querySelector('.weight-input');
  const nInput = pressCard.querySelector('.notes-input');

  // 1) Comma decimal weight input + change must keep DOM nodes connected (no focus loss)
  doc.activeElement = wInput;
  wInput.value = '25,5';
  wInput.dispatchEvent({ type: 'input', target: wInput });
  wInput.dispatchEvent({ type: 'change', target: wInput });
  while (pendingTimers.length) pendingTimers.shift()();
  assert.equal(wInput.isConnected, true, 'wInput no debe destruirse al cambiar peso');
  assert.equal(nInput.isConnected, true, 'nInput no debe destruirse al cambiar peso');
  assert.match(doc.getElementById('keep-preview').textContent, /25,5/, 'Keep preview debe reflejar 25,5');

  // 2) Focus notes, type, and receive forma-cloud-synced: must NOT overwrite weight/notes or destroy nInput or loop postMessage
  doc.activeElement = nInput;
  nInput.value = 'Nota de prueba larga';
  nInput.dispatchEvent({ type: 'input', target: nInput });
  const msgsBefore = parentMessages.length;

  for (const fn of (winListeners.message || [])) {
    fn({ origin: 'https://example.test', data: { type: 'forma-cloud-synced' } });
  }
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
  while (pendingTimers.length) pendingTimers.shift()();

  assert.equal(nInput.isConnected, true, 'nInput debe seguir conectado tras forma-cloud-synced');
  assert.equal(nInput.value, 'Nota de prueba larga', 'La nota escrita no debe perderse');
  const stAfter = JSON.parse(store['sm_gym_state_v1']);
  const pressState = stAfter.days.torso_a.find((e) => e.weightEdited);
  assert.ok(pressState, 'El ejercicio editado debe conservar weightEdited=true');
  assert.equal(pressState.weight, 25.5, 'El peso 25.5 no debe ser pisado por el plan remoto');
  assert.equal(parentMessages.length, msgsBefore, 'forma-cloud-synced no debe re-disparar postMessage forma-gym-updated en bucle');

  // 3) Rep input and per-set weight input with comma decimal must keep nodes connected
  const rInput = pressCard.querySelector('.rep-input');
  doc.activeElement = rInput;
  rInput.value = '11';
  rInput.dispatchEvent({ type: 'input', target: rInput });
  rInput.dispatchEvent({ type: 'change', target: rInput });
  while (pendingTimers.length) pendingTimers.shift()();
  assert.equal(rInput.isConnected, true, 'rInput no debe destruirse tras input/change');

  const perWeightBtn = pressCard.querySelectorAll('.tiny-btn').find((b) => b.textContent.includes('Peso x serie'));
  assert.ok(perWeightBtn);
  perWeightBtn.click();
  const updatedPressCard = doc.getElementById('ex-list').children.find((c) => c.querySelector('.set-weight-input'));
  const swInput = updatedPressCard.querySelector('.set-weight-input');
  assert.ok(swInput, 'Debe aparecer .set-weight-input al activar Peso x serie');
  doc.activeElement = swInput;
  swInput.value = '17,5';
  swInput.dispatchEvent({ type: 'input', target: swInput });
  swInput.dispatchEvent({ type: 'change', target: swInput });
  while (pendingTimers.length) pendingTimers.shift()();
  assert.equal(swInput.isConnected, true, 'swInput no debe destruirse tras input/change');
  assert.match(doc.getElementById('keep-preview').textContent, /17,5/, 'Keep preview debe reflejar 17,5 kg por serie');
})();
"""
        proc = subprocess.run(
            ["node", "-e", node_runner, str(gym_html_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"Fallo en test de inputs/pesos/loop de Gym:\n{proc.stderr}")


    def test_sheet_bridge_syntax_and_mock_runtime(self) -> None:
        bridge = REPO_ROOT / "scripts" / "forma_sheet_bridge.gs"
        self.assertTrue(bridge.is_file(), "Falta scripts/forma_sheet_bridge.gs")
        fd, check_path = tempfile.mkstemp(suffix="-sheet-bridge.js", text=True)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(bridge.read_text(encoding="utf-8"))
            syntax = subprocess.run(
                ["node", "--check", check_path],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
        finally:
            try:
                os.unlink(check_path)
            except OSError:
                pass
        self.assertEqual(syntax.returncode, 0, f"Error de sintaxis en el puente Sheet:\n{syntax.stderr}")

        runtime = subprocess.run(
            ["node", str(REPO_ROOT / "tests" / "test_sheet_bridge.mjs")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
            cwd=str(REPO_ROOT),
        )
        self.assertEqual(runtime.returncode, 0, f"Fallo el runtime mock del puente Sheet:\n{runtime.stderr}\n{runtime.stdout}")

    def test_migrate_v9_parser_rules(self) -> None:
        import importlib.util

        script = REPO_ROOT / "scripts" / "migrate_v9.py"
        self.assertTrue(script.is_file(), "Falta scripts/migrate_v9.py")
        spec = importlib.util.spec_from_file_location("migrate_v9_test", script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)

        self.assertEqual(mod.day_key_for_label("LUNES — TORSO A + ABDOMEN 1"), "torso_a")
        self.assertEqual(mod.day_key_for_label("MARTES — PIERNA ÚNICA CORREDOR"), "pierna_a")
        self.assertEqual(mod.day_key_for_label("JUEVES — TORSO B + ABDOMEN 2"), "torso_b")
        self.assertEqual(mod.day_key_for_label("VIERNES/SÁBADO — ESPECIALIZACIÓN V-SHAPE"), "pierna_b")

        self.assertEqual(mod.parse_reps("3 x 10 reps (5 s)"), (10, 10))
        self.assertEqual(mod.parse_reps("4 x 10-12 parejo (RIR 1-2)"), (10, 12))
        self.assertEqual(mod.parse_reps("3 x 15 parejo / lado (RIR 1)"), (15, 15))
        self.assertEqual(mod.parse_reps("2 x 15 / pierna (Control)"), (15, 15))
        self.assertEqual(mod.parse_reps("4 x 12-15 controladas (RIR 1-2)"), (12, 15))

        self.assertEqual(mod.parse_weight("Peso corporal"), (None, "bodyweight"))
        self.assertEqual(mod.parse_weight("22,5 kg c/u"), (22.5, "dumbbell"))
        self.assertEqual(mod.parse_weight("10-15 kg"), (10.0, None))
        self.assertEqual(mod.parse_weight("38-45 kg"), (38.0, None))
        self.assertEqual(mod.parse_weight("10 kg/lado"), (10.0, "per_side"))
        self.assertEqual(mod.parse_weight("45 kg en discos"), (45.0, "plate"))
        self.assertEqual(mod.parse_weight("Tobillera Verde (#3)"), (3.0, "ankle"))
        self.assertEqual(mod.parse_weight("Carga progresiva"), (None, None))

        # Separador de miles es-AR: "2.316 kcal" es 2316, no 2.316
        self.assertEqual(mod.parse_number_es("2.316 kcal"), 2316.0)
        self.assertEqual(mod.parse_number_es("2860 kcal"), 2860.0)
        self.assertEqual(mod.parse_number_es("-544 kcal"), -544.0)
        self.assertEqual(mod.parse_number_es("156,4 g"), 156.4)
        self.assertEqual(mod.parse_number_es("70,70 kg"), 70.7)

        alim_rows = [
            ["Presupuesto Calórico y Macros", "", "", "Horario", "Bloque de Comida", "Alimentos", "Regla", "Kcal", "Proteína g", "Carbos g", "Grasas g"],
            ["TDEE", "2860 kcal"],
            ["Objetivo", "2.316 kcal"],
            ["Déficit", "-544 kcal"],
            ["Proteína", "156,4 g"],
            ["Grasas", "~64-67 g"],
            ["Carbohidratos", "288 g"],
            ["Fibra", "36 g"],
            ["", "", "", "09:30 hs", "Desayuno", "Pan 50g", "Regla", "450", "33", "42", "16"],
        ]
        pes_rows = [
            ["Estatura:", "1,75 m", "Fecha de Inicio Oficial:", "21/09/2026 (v8.0 desde 22/11/2026) / v9.0 V-Shape desde 17/12/2026"],
            ["Objetivo Fase 1 / Hito 1 (15% GC):", "~69,90 - 70,70 kg | Cintura: ~81,2 - 83,5 cm"],
        ]
        consts, summary = mod.build_constants(alim_rows, pes_rows)
        self.assertEqual(consts["base_kcal"], 2316.0)
        self.assertEqual(consts["tdee_kcal"], 2860.0)
        self.assertEqual(consts["deficit_kcal"], -544.0)
        self.assertEqual(consts["prot_g"], 156.4)
        self.assertEqual(consts["meal_schedule"][0]["kcal"], "450")
        self.assertEqual(summary["v9_since"], "2026-12-17")
        const_errors = [e for e in mod.validate_parsed([], summary, consts) if "constants" in e]
        self.assertEqual(const_errors, [])

        sample_rows = [
            ["Día/Bloque", "Orden", "Ejercicio", "Series x Reps (RIR)", "Carga/Peso Objetivo", "Notas Técnicas"],
            ["VIERNES/SÁBADO — ESPECIALIZACIÓN V-SHAPE", "1", "Curl Bíceps Barra W Parado", "3 x 9-10 parejo (RIR 1)", "5 kg/lado", "Puesto #1"],
            ["MARTES — PIERNA ÚNICA CORREDOR", "7", "Gemelos en Prensa Sentado", "2 x 12-15 parejo (RIR 1-2)", "Carga progresiva", "Pausa 2 s abajo"],
        ]
        parsed = mod.parse_rutina_v9(sample_rows)
        self.assertEqual(len(parsed), 2)
        self.assertEqual(parsed[0]["day_key"], "pierna_b")
        self.assertEqual(parsed[0]["target_reps_min"], 9)
        self.assertEqual(parsed[0]["target_reps_max"], 10)
        self.assertEqual(parsed[0]["target_weight_kg"], 5.0)
        self.assertEqual(parsed[0]["weight_mode"], "per_side")
        self.assertEqual(parsed[1]["day_key"], "pierna_a")
        self.assertIsNone(parsed[1]["target_weight_kg"])

    def test_v42_redesign_gym_and_fixes(self) -> None:
        shell = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        app_js = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
        styles = (REPO_ROOT / "styles.css").read_text(encoding="utf-8")
        neat_html = (REPO_ROOT / "neat" / "index.html").read_text(encoding="utf-8")
        neat_css = (REPO_ROOT / "neat" / "styles.css").read_text(encoding="utf-8")
        neat_js = (REPO_ROOT / "neat" / "app.js").read_text(encoding="utf-8")
        gym = (REPO_ROOT / "gym" / "index.html").read_text(encoding="utf-8")
        sw = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")

        # Version & SW
        self.assertIn("forma-luxx-v47", sw)
        self.assertIn("const APP_VERSION = 'v47';", app_js)
        self.assertIn('id="about-app-version">v47<', shell)
        self.assertIn("function cleanupStaleSessionNotesOnce()", gym)
        self.assertIn('id="topbar-app-version"', shell)
        self.assertIn('id="btn-topbar-reset"', shell)
        self.assertIn("ex-select-display", gym)
        self.assertNotIn("notationBadge", gym)
        self.assertIn("async function autoApplyProposedReviews(", gym)
        self.assertIn("ex.notes = '';", gym)
        self.assertIn("Anotación para revisar:", gym)
        self.assertNotIn("forma_sw_reset_v37", shell)

        # Meals: 22:55 eliminado, 14g G en cena 21:30, 36g Fibra
        self.assertNotIn("22:55 hs", app_js)
        self.assertNotIn("Chocolate 80%.", app_js)
        self.assertIn("14g G", app_js)
        self.assertIn("36 g Fibra", shell)

        # NEAT cinta intacto + contrast fix + iOS auto-zoom fix
        self.assertIn('min="2" max="9"', neat_html)
        self.assertIn("Óptimo: 6%–7%", neat_html)
        self.assertRegex(neat_css, r"\.btn-primary\s*\{[^}]*background:\s*var\(--btn-primary\)")
        self.assertRegex(neat_css, r"\.date-input\s*\{[^}]*font-size:\s*16px")
        self.assertIn("forma_deleted_logs_v1", neat_js)

        # Shell & security fixes
        self.assertIn("refreshSupaSessionSingleFlight", app_js)
        self.assertIn("method: 'DELETE'", app_js)
        self.assertNotIn("location.origin === 'null' ? '*' : location.origin", app_js)
        self.assertIn("flex: 1 1 auto", styles)
        self.assertIn("color-scheme: dark", styles)
        self.assertIn("weightKg: w,", app_js)
        self.assertIn("note: note,", app_js)

        # Gym: panel fijo único, sin dock flotante, sin plan base, con Mala técnica y catálogo limpio
        self.assertIn('class="gym-sticky-top"', gym)
        self.assertNotIn('id="rest-bar"', gym)
        self.assertNotIn('id="dock-workout-clock"', gym)
        self.assertIn('id="rest-subpanel"', gym)
        self.assertNotIn("delta-pill", gym)
        self.assertIn("prev-session-box", gym)
        self.assertIn("key: 'bad_tech', label: 'Mala técnica'", gym)
        self.assertIn("press_inclinado_barra:", gym)
        self.assertIn("press_plano_barra:", gym)
        self.assertIn("press_plano_manc:", gym)
        self.assertIn("remo_barra:", gym)
        self.assertIn("remo_mancuernas:", gym)
        self.assertIn("name: 'Barra W'", gym)
        self.assertIn("name: 'Barra Plana'", gym)
        self.assertIn("name: 'Mancuernas Parado'", gym)
        self.assertIn("name: 'Mancuernas Sentado'", gym)
        self.assertIn("name: 'Polea Baja con Soga'", gym)
        self.assertIn("elev_laterales_manc:", gym)
        self.assertIn("femoral_acostado:", gym)
        self.assertIn("crunch_polea_alta:", gym)
        self.assertIn("refreshSupaSessionSingleFlight", gym)
        self.assertIn("deleteSessionInSupabase", gym)
        self.assertIn("active=eq.true&plan_version_id=eq.", gym)
        self.assertIn("catalogRev = 4", gym)

        # Node runtime check: Mala técnica frena subida automática + catálogo limpio
        runner = r"""
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync(process.argv[2], 'utf8');
const s = html.match(/<script>([\s\S]*?)<\/script>/gi).find((x) => x.includes('EXERCISE_CATALOG'));
assert.ok(s);
// Verificar que curl_polea_atras no incluya Barra W en sus variantes
const curlBlock = html.match(/curl_polea_atras:\s*\{[\s\S]*?variants:\s*\[([\s\S]*?)\]/);
assert.ok(curlBlock && !/Barra W/i.test(curlBlock[1]), 'Curl Polea Baja no puede tener Barra W');
// Verificar que press_inclinado_barra tenga variants: []
const pressBlock = html.match(/press_inclinado_barra:\s*\{[\s\S]*?variants:\s*(\[[\s\S]*?\])/);
assert.ok(pressBlock && pressBlock[1].trim() === '[]', 'Press Inclinado con Barra no debe tener variantes');
// Verificar que jalon_cara tenga isBack: false
const jcBlock = html.match(/jalon_cara:\s*\{[\s\S]*?isBack:\s*(true|false)/);
assert.ok(jcBlock && jcBlock[1] === 'false', 'jalon_cara no debe pedir straps');
// Verificar que deadbug tenga 2 series por defecto
const dbBlock = html.match(/deadbug:\s*\{[\s\S]*?defaultSets:\s*(\[[^\]]*\])/);
assert.ok(dbBlock && dbBlock[1].trim() === '[12, 12]', 'deadbug debe tener 2 series');
"""
        tmp_js = Path(tempfile.gettempdir()) / "forma-v42-check.js"
        tmp_js.write_text(runner, encoding="utf-8")
        try:
            proc = subprocess.run(["node", str(tmp_js), str(REPO_ROOT / "gym" / "index.html")], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)
        finally:
            tmp_js.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()

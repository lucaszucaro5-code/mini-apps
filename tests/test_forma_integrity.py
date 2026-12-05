"""Automated integrity, PWA offline, inline JS, privacy, and real domain math tests for Forma by Luxx."""

from __future__ import annotations

import json
import re
import subprocess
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
        self.assertIn("goalWaistCm: 84.5", app_js)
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

// 2. Test real NEAT physics from neat/app.js
const neatPhysicsCode = sliceBlock(neatSrc, 'function calcStreetWalkRate(', '// ====================');
const neatSandbox = {
  Intl, Math, Number, String,
  window: { addEventListener: () => {}, location: { origin: 'http://127.0.0.1' } },
  DEFAULT_STREET_SPEED: 5.0,
  fmtDec: new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  fmtSpeed: (v) => String(v)
};
vm.runInNewContext(`${neatPhysicsCode}\nglobalThis._neat = { calcStreetWalkRate, calcMtbBikeRate, calcActivityMetrics };`, neatSandbox);

const bike = neatSandbox._neat.calcMtbBikeRate(72.5, 20);
assert.ok(bike.watts > 85 && bike.watts < 105, `Watts MTB inesperados: ${bike.watts}`);
assert.ok(bike.kcalPerMin > 7.0 && bike.kcalPerMin < 8.5, `kcal/min MTB inesperadas: ${bike.kcalPerMin}`);

const walk = neatSandbox._neat.calcActivityMetrics('street', 72.5, { minutes: 60, speedKmh: 5.5 });
assert.ok(walk.steps > 6500 && walk.steps < 8000, `Pasos calle inesperados: ${walk.steps}`);
assert.ok(walk.kcalNet > 180 && walk.kcalNet < 260, `kcalNet calle inesperadas: ${walk.kcalNet}`);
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


if __name__ == "__main__":
    unittest.main()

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

const gymHtml = fs.readFileSync(process.argv[1], 'utf8');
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
assert.equal(r1.doc.getElementById('ex-list').children.length, 10, 'Torso A debe renderizar 10 ejercicios');
assert.equal(r1.doc.getElementById('hist-tab-count').textContent, '0 reg.', 'Historial inicial debe ser 0 reg.');
assert.match(r1.doc.getElementById('keep-preview').textContent, /LUNES — TORSO A/);

const firstCard = r1.doc.getElementById('ex-list').children[0];
const ghostBox = firstCard.querySelector('.ghost-box');
assert.ok(ghostBox, 'Cada tarjeta debe tener .ghost-box');
assert.ok(ghostBox.querySelector('.delta-pill'), '.delta-pill debe estar montado dentro de .ghost-box');

const dayTabs = r1.doc.querySelectorAll('.day-tab');
const piernaATab = dayTabs.find((t) => t.dataset.day === 'pierna_a');
const histTab = dayTabs.find((t) => t.dataset.day === 'history');
const torsoATab = dayTabs.find((t) => t.dataset.day === 'torso_a');
assert.ok(piernaATab && histTab && torsoATab);

piernaATab.click();
assert.equal(r1.doc.getElementById('day-title').textContent, 'Martes — Pierna A + Abdomen 1');
assert.equal(r1.doc.getElementById('ex-list').children.length, 9, 'Pierna A debe renderizar 9 ejercicios');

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

// Tick interval must not throw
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
assert.equal(stepDown.repMin, 13);
assert.equal(stepDown.repMax, 14);
assert.equal(stepDown.sets[0].reps, 14);
"""
        proc = subprocess.run(
            ["node", "-e", node_gym_runner, str(gym_html_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"Fallo en runtime de Gym:\n{proc.stderr}")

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

const gymHtml = fs.readFileSync(process.argv[1], 'utf8');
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
  const pressCard = cards.find((c) => c.querySelector('.weight-input') && c.querySelector('.notation-badge') && !c.classList.contains('posture-card')) || cards[0];
  assert.ok(pressCard, 'Debe existir tarjeta de Press Inclinado');

  const wInput = pressCard.querySelector('.weight-input');
  const nInput = pressCard.querySelector('.notes-input');
  const badge = pressCard.querySelector('.notation-badge');

  // 1) Comma decimal weight input + change must keep DOM nodes connected (no focus loss)
  doc.activeElement = wInput;
  wInput.value = '25,5';
  wInput.dispatchEvent({ type: 'input', target: wInput });
  wInput.dispatchEvent({ type: 'change', target: wInput });
  while (pendingTimers.length) pendingTimers.shift()();
  assert.equal(wInput.isConnected, true, 'wInput no debe destruirse al cambiar peso');
  assert.equal(nInput.isConnected, true, 'nInput no debe destruirse al cambiar peso');
  assert.match(badge.textContent, /25,5/, 'Badge debe reflejar 25,5 kg inmediatamente');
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
  assert.match(updatedPressCard.querySelector('.notation-badge').textContent, /17,5/, 'Badge debe reflejar 17,5 kg por serie');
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


if __name__ == "__main__":
    unittest.main()

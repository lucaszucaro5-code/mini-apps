// Pass de pulido UX del Gym (impeccable · Operate · refinamiento iOS HIG) + limpiezas del dictamen.
// Idempotente. Ejecutar: node scripts/gym_polish.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'gym', 'index.html');

let t = fs.readFileSync(FILE, 'utf8');
const applied = [];
function sub(label, from, to) {
  if (!t.includes(from)) { console.warn('WARN no encontrado: ' + label); return; }
  const c = t.split(from).length - 1;
  t = t.split(from).join(to);
  applied.push(`${label} (${c})`);
}

// 1) llave huérfana (residuo del borrado de .hud-btn.spotify-mini)
sub('stray brace', "      border-color: transparent;\n    }\n    }\n    .hud-stats {", "      border-color: transparent;\n    }\n    .hud-stats {");

// 2) clase CSS huérfana .sp-input-row (nota del dictamen)
sub('orphan .sp-input-row', "    .sp-input-row {\n      display: flex;\n      gap: 6px;\n      margin: 8px 0;\n    }\n", "");

// 3) bloque global de pulido (browser surfaces + microinteracciones + reduced motion)
sub('polish block', "    /* Prevent iOS Safari zoom on input focus */\n    input, textarea, select {\n      font-size: 16px;\n      max-width: 100%;\n    }\n",
  "    /* Prevent iOS Safari zoom on input focus */\n    input, textarea, select {\n      font-size: 16px;\n      max-width: 100%;\n    }\n\n    /* — Polish: browser surfaces & micro-interactions (iOS HIG) — */\n    ::selection {\n      background: var(--accent-container);\n      color: var(--on-surface);\n    }\n    :focus-visible {\n      outline: 2px solid var(--primary);\n      outline-offset: 2px;\n      border-radius: 6px;\n    }\n    ::-webkit-scrollbar { width: 8px; height: 8px; }\n    ::-webkit-scrollbar-thumb { background: var(--surface-dim); border-radius: var(--r-full); }\n    ::-webkit-scrollbar-track { background: transparent; }\n    .hud-btn, .big-btn, .tiny-btn, .icon-mini-btn, .step-btn, .rep-btn, .rest-btn, .dock-mini-btn,\n    .chip, .mode-pill, .rir-pill, .qnote-chip, .day-tab, .pill-btn, .back-link, .delta-apply-btn, .set-check {\n      transition: transform 0.12s cubic-bezier(0.2, 0.8, 0.2, 1), background-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;\n    }\n    .hud-btn:active, .big-btn:active, .tiny-btn:active, .icon-mini-btn:active, .step-btn:active, .rep-btn:active,\n    .rest-btn:active, .dock-mini-btn:active, .chip:active, .mode-pill:active, .rir-pill:active, .qnote-chip:active,\n    .pill-btn:active, .back-link:active, .delta-apply-btn:active, .set-check:active {\n      transform: scale(0.95);\n    }\n    @media (prefers-reduced-motion: reduce) {\n      *, *::before, *::after { transition: none !important; animation: none !important; }\n    }\n");

// 4) HUD: jerarquía de sesión más clara
sub('hud-btn touch', "      border-radius: var(--r-s);\n      padding: 5px 8px;\n      font-size: 11.5px;\n      font-weight: 700;\n      cursor: pointer;\n      min-height: 30px;",
  "      border-radius: var(--r-s);\n      padding: 6px 10px;\n      font-size: 11.5px;\n      font-weight: 700;\n      cursor: pointer;\n      min-height: 34px;");
sub('hud-clock size', "      font-variant-numeric: tabular-nums;\n      font-size: 17px;\n      font-weight: 800;\n      letter-spacing: -0.02em;",
  "      font-variant-numeric: tabular-nums;\n      font-size: 18px;\n      font-weight: 800;\n      letter-spacing: -0.02em;");
sub('hud primary shadow', "    .hud-btn.primary {\n      background: var(--primary);\n      color: #ffffff;\n      border-color: transparent;\n    }",
  "    .hud-btn.primary {\n      background: var(--primary);\n      color: #ffffff;\n      border-color: transparent;\n      box-shadow: 0 2px 8px rgba(0, 122, 255, 0.24);\n    }");
sub('hud progress ease', "      transition: width 0.25s ease;", "      transition: width 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);");

// 5) day tabs: objetivos táctiles + sombra coherente con el tinte
sub('day-tab touch', "      padding: 8px 2px;\n      border-radius: var(--r-m);\n      border: 1px solid var(--border);\n      background: var(--surface-bright);\n      color: var(--on-surface-variant);\n      cursor: pointer;\n      min-width: 0;",
  "      padding: 8px 2px;\n      min-height: 46px;\n      border-radius: var(--r-m);\n      border: 1px solid var(--border);\n      background: var(--surface-bright);\n      color: var(--on-surface-variant);\n      cursor: pointer;\n      min-width: 0;");
sub('day-tab active shadow', "      box-shadow: 0 3px 10px rgba(37, 99, 235, 0.25);", "      box-shadow: 0 3px 10px rgba(0, 122, 255, 0.28);");

// 6) tarjetas: elevación sutil al tocar
sub('ex-card transition', "    .ex-list {", "    .ex-card {\n      transition: box-shadow 0.18s ease, transform 0.1s ease;\n    }\n    .ex-card:active {\n      transform: scale(0.995);\n    }\n    .ex-list {");

// 7) estado vacío del historial (jerarquía + iconografía)
sub('history empty state', "'<div class=\"history-card\" style=\"text-align:center;color:var(--on-surface-variant);\">Todavía no guardaste sesiones. Completá un entrenamiento y tocá <strong>Finalizar y Guardar Sesión</strong>.</div>'",
  "'<div class=\"history-card empty-state\"><div class=\"empty-state-icon\">🏋️</div><div class=\"empty-state-title\">Todavía no hay sesiones</div><div class=\"empty-state-sub\">Completá un entrenamiento y tocá <strong>Finalizar y Guardar Sesión</strong> para guardar la primera.</div></div>'");

// 8) CSS del estado vacío (junto a .history-card)
sub('empty state css', "    .history-card {", "    .empty-state {\n      text-align: center;\n      padding: 28px 16px;\n    }\n    .empty-state-icon {\n      width: 52px;\n      height: 52px;\n      margin: 0 auto 10px;\n      display: flex;\n      align-items: center;\n      justify-content: center;\n      font-size: 24px;\n      background: var(--accent-container);\n      border-radius: 50%;\n    }\n    .empty-state-title {\n      font-size: 15px;\n      font-weight: 700;\n      color: var(--on-surface);\n      margin-bottom: 4px;\n    }\n    .empty-state-sub {\n      font-size: 12.5px;\n      color: var(--on-surface-variant);\n      line-height: 1.45;\n    }\n    .history-card {");

fs.writeFileSync(FILE, t, 'utf8');
console.log('POLISH OK: gym/index.html — ' + applied.join(' | '));

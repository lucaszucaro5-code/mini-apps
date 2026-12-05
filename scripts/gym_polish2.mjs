// Fixes del detector impeccable sobre gym/index.html (contraste AA, texto funcional, padding).
// Idempotente. Ejecutar: node scripts/gym_polish2.mjs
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

// 1) tokens de contraste AA para botones tintados
sub('tokens light', "      --r-full: 999px;\n    }", "      --r-full: 999px;\n      --btn-primary: #0066CC;\n      --on-primary: #ffffff;\n      --on-positive: #000000;\n    }");
sub('tokens dark', "        --border: rgba(255, 255, 255, 0.14);\n        --shadow: none;\n      }", "        --border: rgba(255, 255, 255, 0.14);\n        --shadow: none;\n        --btn-primary: #0A84FF;\n        --on-primary: #000000;\n        --on-positive: #000000;\n      }");

// 2) todos los botones/tabs/pills con fondo primario: tinte AA + texto AA
sub('primary pair replaceAll', "      background: var(--primary);\n      color: #ffffff;", "      background: var(--btn-primary);\n      color: var(--on-primary);");

// 3) big-btn.positive: verde con texto oscuro (AA en ambos modos)
sub('positive btn', "    .big-btn.positive {\n      background: var(--positive-bright);\n      color: #ffffff;\n      border-color: transparent;\n    }", "    .big-btn.positive {\n      background: var(--positive);\n      color: var(--on-positive);\n      border-color: transparent;\n    }");

// 4) texto funcional: day-tab-sub 9.5px -> 11px y sub activo opaco
sub('day-tab-sub size', "    .day-tab-sub {\n      font-size: 9.5px;\n      opacity: 0.85;\n      margin-top: 2px;\n      white-space: nowrap;\n    }", "    .day-tab-sub {\n      font-size: 11px;\n      opacity: 0.85;\n      margin-top: 2px;\n      white-space: nowrap;\n    }\n    .day-tab.active .day-tab-sub {\n      opacity: 1;\n      color: var(--on-primary);\n    }");

// 5) padding del stepper (detector: cramped-padding)
sub('rep-stepper padding', "      background: var(--surface-bright);\n      padding: 2px 4px;\n      border-radius: var(--r-s);\n      border: 1px solid var(--border);\n    }", "      background: var(--surface-bright);\n      padding: 6px;\n      border-radius: var(--r-s);\n      border: 1px solid var(--border);\n    }");
sub('week stepper inline', '<div class="rep-stepper" style="padding:1px 3px;">', '<div class="rep-stepper">');

// 6) sombra del botón primario coherente con el tinte nuevo
sub('hud primary shadow aa', "      box-shadow: 0 2px 8px rgba(0, 122, 255, 0.24);", "      box-shadow: 0 2px 8px rgba(37, 99, 235, 0.24);");

fs.writeFileSync(FILE, t, 'utf8');
console.log('POLISH2 OK: gym/index.html — ' + applied.join(' | '));

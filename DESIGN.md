# Design System — Forma by Luxx

## Direction & Aesthetic Thesis
**Opción A — iOS Nativa Ultra Limpia (Apple HIG)**: Superficie silenciosa, táctica y unificada en **Home**, **Gym**, **NEAT**, **Meals** y **Ajustes**. Pensada para uso con una sola mano en iPhone (`390px–430px`, hasta `680px` en escritorio), con números tabulares, íconos vectoriales SVG (`stroke-width: 1.8`, **cero emojis en botones**), objetivos táctiles `>= 44×44 px` y un único sistema de acentos en modo claro y oscuro.

## Palette Tokens

### Light Mode (Cocina / Calle / Día)
- **Canvas (`--bg`):** `#F2F4F8`
- **Card Surface (`--surface` / `--surface-bright`):** `#FFFFFF`
- **Nested Surface (`--surface-3`):** `#F8F9FC`
- **Control / Track Fill (`--surface-2` / `--surface-dim`):** `#ECEDF4`
- **Primary Label (`--label` / `--on-surface`):** `#181C23`
- **Secondary Label (`--label-2` / `--on-surface-variant`):** `#5B5E68`
- **Tertiary Label (`--label-3`):** `#717786`
- **Hairline Separator (`--separator` / `--border`):** `rgba(24, 28, 35, 0.12)`
- **Primary Cobalt Accent (`--accent` / `--primary` / `--btn-primary`):** `#0058BC` (`--accent-soft`: `#E8F0FE`, `--accent-ink`: `#002E69`)
- **Positive (`--green` / `--positive`):** `#15803D` (`--green-soft`: `#DCFCE7`)
- **Warning (`--amber` / `--warning` / `--warn`):** `#B45309` (`--amber-soft`: `#FEF3C7`)
- **Danger (`--red` / `--error` / `--danger`):** `#BA1A1A` (`--red-soft`: `#FDECEA`)

### Dark Mode (`data-theme="dark"` — Gimnasio / Noche OLED)
- **Canvas (`--bg`):** `#000000`
- **Card Surface (`--surface` / `--surface-bright`):** `#16181D`
- **Nested Surface (`--surface-3`):** `#1C1F26`
- **Control / Track Fill (`--surface-2` / `--surface-dim`):** `#22252D`
- **Primary Label (`--label` / `--on-surface`):** `#F5F5F7`
- **Secondary Label (`--label-2` / `--on-surface-variant`):** `#B8BCC8`
- **Tertiary Label (`--label-3`):** `#8E93A2`
- **Hairline Separator (`--separator` / `--border`):** `rgba(255, 255, 255, 0.12)`
- **Primary Accent (`--accent` / `--primary`):** `#5AC8FA` (`--btn-primary`: `#0062CC`, `--accent-soft`: `#102642`, `--accent-ink`: `#8CD8FF`)
- **Positive (`--green` / `--positive`):** `#30D158`
- **Warning (`--amber` / `--warning` / `--warn`):** `#FF9F0A`
- **Danger (`--red` / `--error` / `--danger`):** `#FF453A`

### Accents (`data-accent="blue|green|indigo|graphite"`)
Todos los botones primarios usan **`--btn-primary`** (garantizando contraste `>= 4.5:1` con texto blanco en Light y Dark, incluyendo `graphite` y `green`).

## Typography
- **Font Stack (100% offline):** `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', system-ui, sans-serif`
- **Monospace / Timers:** `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`
- **Numerals:** `font-variant-numeric: tabular-nums` en pesos, gramos, kcal, pasos, fechas y cronómetros.
- **Scale:**
  - Large Title: `28px`, `700`, tracking `-0.025em`
  - Hero Metric: `32px`, `700`, tracking `-0.02em`
  - Section Title: `18px–20px`, `700`, tracking `-0.015em`
  - Card Title: `15px–16px`, `650`
  - Body / Inputs: `15px–16px` (**`16px` obligatorio en todo `<input>`, `<select>` y `<textarea>`** para evitar auto-zoom en iOS Safari)
  - Footnote / Meta: `12px–13px`

## Layout & Spacing
- **Max Shell Width:** `680px` centrado con márgenes laterales `16px`.
- **Iframe Views (`Gym`, `NEAT`):** layout flex (`height: 100dvh`, `flex: 1; min-height: 0;`), sin alturas mágicas `calc(...)`.
- **Gym Sticky Header:** panel de control en vivo (`#session-hud` con descanso integrado `#rest-subpanel`) + selector de días (`.day-tabs`) fijos arriba (`sticky; top: 0;`). **Sin dock flotante inferior.**
- **Bottom Tab Bar:** translúcida (`backdrop-filter: saturate(180%) blur(20px)`), `4` pestañas (`Home`, `Gym`, `NEAT`, `Meals`), `aria-current="page"`, targets `>= 44×44 px`.
- **Corner Radii:** `16px` (cards), `12px` (inputs y sub-cards), `10px` (botones), `999px` (pills/chips).
- **Scrollbars:** `color-scheme: light` / `color-scheme: dark`. En Ajustes (`#settings-view`), scroll único (bloqueo del `body`).

## Temas y sincronización
- Clave: `forma_theme_v1` → `{"mode":"auto|light|dark","accent":"blue|green|indigo|graphite"}`.
- Bootstrap síncrono en `<head>` de `index.html`, `neat/index.html` y `gym/index.html` (anti-FOUC).
- Propagación por `postMessage({ type: 'forma-theme-changed', mode, accent }, location.origin)` (nunca `'*'`).

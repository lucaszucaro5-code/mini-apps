# Spec — Forma by Luxx v42 (Opción A · iOS Nativa Ultra Limpia + Gym + Fixes de Sync/Seguridad)

- **Fecha:** 2026-12-31
- **Talla:** L (rediseño unificado + reestructuración de catálogo Gym + correcciones de sincronización y seguridad)
- **Estado:** Aprobado por Lucas (`2026-12-31`)
- **Alcance:** Solo PWA web (`C:\dev\apps\mini-apps\`). **Forma iOS** queda para otra etapa. Simulador de cinta en **NEAT** queda intacto (`min=2`, `max=9`, `"Óptimo: 6%–7%"`).

---

## Sección 1 — Para Lucas (Resumen en lenguaje llano)

### Qué cambia
1. **Estética unificada Opción A (iOS Nativa Ultra Limpia):** Home, Gym, NEAT, Meals y Ajustes comparten la misma paleta clara/oscura, tipografía limpia con números alineados, un solo color de acento coherente, íconos vectoriales simples (sin emojis en botones) y botones cómodos para el pulgar (`>= 44 px`).
2. **Home y Meals al día con v9.0:**
   - Meta de cintura actualizada a `81,2–83,5 cm` (peso `69,9–70,7 kg`).
   - Registro Diario ordenado sin campos huérfanos ni textos cortados; podés vaciar cualquier campo (peso, cintura, % grasa o nota) y guardar para borrarlo de verdad.
   - Filtros de Historial ocultos cuando no hay registros.
   - En Meals: pestañas y accesos sin cortes, macros del menú en una línea, `+14 g G` en la cena `21:30`, `36 g Fibra` en el subtítulo, y **se elimina por completo la fila `22:55`**.
3. **NEAT:**
   - Se arregla el contraste ilegible de botones en modo oscuro (Grafito y Verde), el botón principal entra en una línea y la fecha no hace zoom automático en Safari iPhone. El simulador de cinta queda igual.
4. **Gym:**
   - El panel de control en vivo (cronómetro, iniciar/pausar, reiniciar, series hechas y descanso) **queda fijo arriba junto con las pestañas de sesión**. Se elimina la barra flotante inferior; el descanso corre integrado dentro del mismo panel fijo.
   - Se elimina la línea de "Plan base / Referencia" de cada tarjeta y queda destacada la **Sesión anterior** (incluyendo sesiones de la **misma semana**).
   - Se agrega el botón **Mala técnica** en todos los ejercicios (excluyente con **Técnica limpia**; frena la subida automática de peso y se reporta en Auditoría).
   - Catálogo depurado sin mezclar aparatos: **Torso A #1** pasa a **Press Inclinado con Barra (30°)** sin opciones; **Remo con Barra** reemplaza a Remo en Máquina en Torso A y B (con **Barra W** por defecto y **Barra Plana**); se suma **Remo con Mancuernas** (`Unilateral` / `Bilateral`); **Curl de Bíceps en Polea Baja** solo con accesorios de polea; **Curl Martillo** como básico (`Mancuernas Parado`, `Mancuernas Sentado`, `Polea Baja con Soga`); **Extensión de Tríceps en Polea Alta** mantiene su lógica; y el resto del catálogo queda separado por ejercicio real.
5. **Arreglos de datos y seguridad:**
   - Borrar un registro en Home, NEAT o una sesión en Historial de Gym también lo borra en Forma Cloud.
   - Renovación coordinada de sesión para evitar cierres aleatorios.
   - Entrenamientos después de las 21:00 hs (Argentina `GMT-3`) se guardan en el día correcto.
   - Notas por ejercicio de Gym se suben a la nube; quitar un ejercicio pide confirmación; se protegen importaciones/backups; se quita la doble recarga vieja.
6. **Plan en la nube (Supabase v9.0):** actualización quirúrgica de `('torso_a', '1')`, `('torso_a', '5')`, `('torso_b', '5')` y remoción de `22:55` en `meal_schedule`, preservando todas las demás progresiones activas.

### Qué queda intacto
- Claves de `localStorage` y todos los datos guardados en el iPhone.
- Funcionamiento 100% offline y rutas `/gym/` y `/neat/`.
- Simulador de cinta en NEAT.
- Repositorio `C:\dev\apps\forma-ios\`.

### Cómo se verifica
- Suite automática `verify.ps1` (`exit 0`, 0 hallazgos de seguridad) con tests nuevos para cada cambio y bug.
- Revisión visual en vivo (`390×844`, Claro y Oscuro, incluyendo acento Grafito en NEAT).
- Auditoría Ciega independiente antes de cerrar.

---

## Sección 2 — Especificación Técnica para IAs

### 2.1 Sistema de Diseño (Opción A — iOS Nativa Ultra Limpia)
- Light: `--bg: #F2F4F8`, `--surface: #FFFFFF`, `--surface-2: #ECEDF4`, `--surface-3: #F8F9FC`, `--label: #181C23`, `--label-2: #5B5E68`, `--label-3: #717786`, `--separator: rgba(24,28,35,0.12)`, `--accent: #0058BC`, `--accent-btn: #0058BC`, `--accent-soft: #E8F0FE`, `--accent-ink: #002E69`, `--green: #15803D`, `--green-soft: #DCFCE7`, `--amber: #B45309`, `--amber-soft: #FEF3C7`, `--red: #BA1A1A`, `--red-soft: #FDECEA`.
- Dark: `--bg: #000000`, `--surface: #16181D`, `--surface-2: #22252D`, `--surface-3: #1C1F26`, `--label: #F5F5F7`, `--label-2: #B8BCC8`, `--label-3: #8E93A2`, `--separator: rgba(255,255,255,0.12)`, `--accent: #5AC8FA`, `--accent-btn: #0062CC`, `--accent-soft: #102642`, `--accent-ink: #8CD8FF`, `--green: #30D158`, `--amber: #FF9F0A`, `--red: #FF453A`.
- Acentos preservados: `blue`, `green`, `indigo`, `graphite`. Swatch Grafito visible en Dark (`#636366` + borde `rgba(255,255,255,0.35)`).
- Sin CDNs externos en producción: tipografía SF Pro del sistema + `tabular-nums` + SVGs inline (`stroke-width: 1.8`).
- `color-scheme: light` / `color-scheme: dark`.
- Layout de shell para iframes en `body.is-frame-tab`: flex (`height: 100dvh`, `.forma-main { flex: 1; min-height: 0; }`, `.forma-view.is-frame-view.is-active { flex: 1; min-height: 0; height: 100%; }`).

### 2.2 Supabase (actualización quirúrgica, sin `migrate_v9.py --apply`)
- Plan activo `plan_versions` (`active = true`, `version = 'v9.0'`):
  - `('torso_a', '1')`: `name='Press Inclinado con Barra (30°)'`, `weight_mode='total'`, notas actualizadas (sin tocar `target_sets`, `target_reps_min`, `target_reps_max`, `rir`).
  - `('torso_a', '5')` y `('torso_b', '5')`: `name='Remo con Barra (Barra W)'`, `weight_mode='total'`, notas actualizadas (sin tocar `target_sets`, `target_reps_min`, `target_reps_max`, `rir`).
  - `plan_versions.constants.meal_schedule`: filtrar entradas cuyo `horario` contenga `'22:55'`.

### 2.3 Contratos de Sync y Seguridad
- **Single-flight refresh token (`forma_supa_refresh_lock_v1`):** una única promesa por contexto + coordinación por timestamp corto en `localStorage`; si el refresh falla, limpiar sesión y **nunca** enviar el `access_token` vencido.
- **Tombstones de borrado (`forma_deleted_logs_v1`):** `syncWithSupabase()` envía `DELETE /rest/v1/body_logs?date=eq.<d>` antes del pull y omite filas remotas con `updated_at <= tombstone`.
- **NEAT (`loadInitialDayState`):** respetar `forma_deleted_logs_v1` antes de reinsertar un borrador de un día previo; al borrar en NEAT, registrar tombstone y notificar `forma-logs-updated` con origen estricto (nunca `'*'`).
- **Gym (`pushSessionOnce`, `buildAudit`, `fetchPlanFromSupabase`, `applyReviewChangeToPlan`):**
  - Fecha local `GMT-3` (`getLocalIsoDate`) en vez de `.toISOString().slice(0, 10)`.
  - `fetchPlanFromSupabase` y `applyReviewChangeToPlan` filtran por `plan_versions?active=eq.true` y `routine_days?active=eq.true&plan_version_id=eq.<id>`.
  - Enviar `notes` en `session_sets`, verificar DELETE/POST (y `exercise_ref` único ante duplicados), borrar en Supabase al eliminar sesión del Historial (con cola offline).
  - Cero `innerHTML` sin escapar (usar `textContent` y nodos DOM).
  - `postMessage` siempre con `location.origin` (nunca `'*'`).

### 2.4 Gym — Panel Fijo, Sesión Anterior, Mala Técnica y Catálogo (`catalogRev = 4`)
- Eliminar `<aside class="rest-bar" id="rest-bar">` y dock duplicado. Agrupar `.session-hud` + `.day-tabs` en un único header `sticky` (`top: 0`). Integrar `#rest-subpanel` dentro de `.session-hud`.
- Eliminar `.delta-pill` (`Plan base` / `Referencia`). Destacar `.prev-session-box` usando `findLastGhost(ex)` ordenado por timestamp real descendente (incluye sesiones de la **misma semana**). Fallback al mismo `catId` mostrando la variante previa.
- `QUICK_NOTES`: agregar `{ key: 'bad_tech', label: 'Mala técnica', text: 'Mala técnica' }` en todos los ejercicios, mutuamente excluyente con `clean`; bloquea subida automática en `computeNextTarget()` salvo override manual `progressionMark`; reportado en `buildAudit()`.
- `buildAudit()`: usa `ex.repMax || EXERCISE_CATALOG[ex.catId]?.repMax || 12` (no `12` fijo).
- Catálogo depurado (`catalogRev = 4` migra sin perder pesos ni sesiones en curso):
  - `press_inclinado_barra` (Torso A #1, `variants: []`)
  - `press_inclinado_manc` (`variants: []`), `press_inclinado_multi` (Torso B #1, `variants: []`), `press_plano_barra` (`variants: []`), `press_plano_manc` (`variants: []`)
  - `remo_barra` (Torso A #5 y Torso B #5, `variants: ['Barra W', 'Barra Plana']`, `isBack: true`)
  - `remo_mancuernas` (`variants: ['Unilateral', 'Bilateral']`, `isBack: true`)
  - `remo_esternal` (solo `Agarre Neutro (Pos. 1)` / `Agarre Prono (Pos. 1)`), `remo_polea_baja` (`Triángulo` / `Agarre Ancho`)
  - `curl_polea_atras` → `Curl de Bíceps en Polea Baja` (solo polea: `Brazo Atrás (Unilateral)`, `Con Barra Recta`, `Con Soga`)
  - `curl_barra_w` (solo barra W), `curl_mancuernas` (`Alternado Parado`, `Inclinado en Banco`)
  - `curl_martillo` → `Curl Martillo` (`Mancuernas Parado`, `Mancuernas Sentado`, `Polea Baja con Soga`)
  - `triceps_polea_alta` (sin `Sobre la Cabeza`), `triceps_sobre_cabeza`
  - `elev_laterales_polea` (sin mancuernas), `elev_laterales_manc`, `pec_deck` (`[]`), `cruces_polea_baja` (sin pec-deck), `jalon_pecho` (sin dominadas), `vuelo_posterior_polea` (`[]`), `jalon_cara` (`isBack: false`), `deltoides_post` (`[]`), `pullover_polea`, `femoral_sentado` (`[]`), `femoral_acostado` (`[]`), `soleo_sentado` (`[]`), `elev_pierna_tobillera` (sin polea), `deadbug` (`defaultSets: [12, 12]`, `[]`), `crunch_maquina`, `crunch_polea_alta` (`[]`), `crunch_inverso` (`[]`), `silla_romana` (`[]`), `step_down` (`rirOverride: 'Control'` en `pierna_a`).

### 2.5 Cierre y Versionado
- `sw.js`: `CACHE_NAME = 'forma-luxx-v42'` (`Promise.all` para assets críticos).
- `APP_VERSION = 'v42'`.
- `verify.ps1` `PASS` (`exit 0`, 0 hallazgos de seguridad) + verificación visual `390×844` Claro/Oscuro + Auditoría Ciega `APROBADO`.

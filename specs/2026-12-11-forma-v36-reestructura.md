# Spec Talla L — Forma by Luxx v36/v37 · Reestructura de Producto

- **Fecha:** 2026-12-11
- **Director de Producto:** Lucas
- **Diseño y Arquitectura:** Antigravity
- **Ejecución y QA:** OpenCode
- **Estado:** Esperando confirmación (`"dale"`) de Lucas sobre la **Sección 1** antes de tocar código.

---

## Sección 1 — Resumen para Lucas (lenguaje llano, sin código)

### Objetivo
Acercar **Forma by Luxx** a una aplicación simple, prolija y lista para usar o compartir, mostrando en pantalla únicamente lo que usás todos los días y escondiendo las herramientas técnicas o redundantes en un menú ordenado de **Ajustes**.

### Decisiones resueltas (D1 a D7)

1. **D1 · Nuevo orden del Inicio (Home):**
   Al abrir la app vas a ver solo 3 bloques claros de arriba hacia abajo:
   - **Tarjeta principal de peso y progreso** (peso actual, cintura, promedio de 7 días, barra hacia la meta y gráfico con selector `14` / `Todo`; si todavía no cargaste pesajes, muestra un aviso breve invitándote a cargar el primero abajo).
   - **Registro Diario** (para cargar o editar peso, cintura, grasa, pasos o nota del día).
   - **Historial** (muestra los últimos 15 días para que no sea eterno y, si tenés más, aparece un botón **`Ver todos`**).
   Se elimina por completo la grilla de 4 tarjetas resumen y todo el bloque de respaldo con botones de planillas CSV y JSON.

2. **D2 · Botón de engranaje y pantalla de Ajustes:**
   El botón superior derecho *"Conectar cuenta / Offline listo"* se reemplaza por un ícono limpio de **engranaje**. Al tocarlo se abre **Ajustes** en pantalla completa estilo iPhone (con botón `← Volver` arriba a la izquierda) dividido en 4 secciones claras:
   - **Cuenta y conectividad:** si ya estás conectado muestra tu mail, el último momento de sincronización, el botón **`Sincronizar ahora`** y **`Cerrar sesión`** (sin ocupar espacio con campos de clave encima). Si todavía no conectaste tu cuenta, muestra el ingreso con mail y contraseña.
   - **Apariencia** (ver D3).
   - **Datos** (ver D6).
   - **Acerca de:** muestra nombre, versión de la app, versión del plan activo y si el modo sin conexión está listo.

3. **D3 · Apariencia (Temas y Acentos):**
   En **Ajustes → Apariencia** vas a poder elegir:
   - **Tema:** `Automático` (sigue a tu iPhone), `Claro` u `Oscuro`.
   - **Color principal:** 4 opciones sobrias (`Azul`, `Verde`, `Índigo`, `Grafito`).
   El cambio se ve en el momento en toda la app (**Home**, **Gym**, **NEAT** y **Meals**) y queda guardado aunque cierres o recargues la app. No se agrega selector de densidad para no complicar la pantalla.

4. **D4 · Nuevo NEAT más limpio y con guardado automático:**
   NEAT queda con 2 pestañas simples: **`Hoy`** e **`Historial`**.
   - Se eliminan los botones rápidos (*Día Gym 8k / Descanso 10k / Solo Cinta 6% / Solo Bici 20 km/h*), el bloque de *Cierre del Día*, todo ingreso manual de peso o cintura y los botones locales de respaldo/exportación.
   - **Guardado automático:** apenas sumás o quitás una caminata, cinta, bici o pasos extra, **NEAT guarda el día solo** en menos de un segundo y te muestra un indicador discreto **`Guardado ✓`** (sin tener que tocar ningún botón de "Guardar día").
   - **Peso automático para calorías:** para calcular cuánto gastás en cada actividad, NEAT toma automáticamente tu último peso cargado en Home.
   - **Borrado seguro:** si algún día borrás una actividad o limpiás un día desde el historial de NEAT, se borran solo los pasos de ese día sin tocar el peso ni la cintura que ya tenías guardados.

5. **D5 · Sincronización automática y estado discreto en el encabezado:**
   - Apenas abrís la app con internet y tu cuenta conectada, sincroniza sola en segundo plano sin trabar la pantalla (y también al volver a la app o recuperar señal).
   - En el encabezado superior, el engranaje se ve limpio cuando todo está sincronizado. Solo muestra un **puntito de color** si hace falta atención: azul cuando falta conectar la cuenta o hay cambios pendientes por subir, ámbar cuando estás sin conexión, o rojo si falló el último intento.

6. **D6 · Salida única de datos:**
   Se eliminan todas las descargas en CSV, copiar para Sheets e importaciones sueltas. Queda únicamente un botón discreto **`Exportar mis datos`** dentro de **Ajustes → Datos** por si algún día querés descargar una copia completa de respaldo de tu teléfono, junto con **`Actualizar app`** para forzar una actualización cuando haga falta.

7. **D7 · Ejecución en 2 pases ordenados:**
   - **Pase 1 (v36):** limpieza de Home y simplificación de NEAT con autoguardado.
   - **Pase 2 (v37):** nuevo botón de engranaje, pantalla completa de Ajustes, selector de Apariencia en toda la app y sincronización automática pulida.
   Cada pase se valida con pruebas automáticas y revisión visual en tamaño iPhone antes de cerrar, y al terminar el Pase 2 pasa por una revisión independiente completa.

### Qué queda intacto
- Toda la pestaña **Gym** (rutinas, reloj, descansos, progresión automática, auditoría e importación).
- Toda la pestaña **Meals** (balanza Crudo ↔ Cocido, reemplazos, matriz, extras y menú fijo).
- La física real de **NEAT** (caminata/cinta y bici MTB).
- Todos tus datos históricos guardados en el dispositivo y en Forma Cloud.

### Vista previa de Ajustes

```text
+---------------------------------------+
|  <- Volver         Ajustes            |
+---------------------------------------+
|  CUENTA Y CONECTIVIDAD                |
|  +---------------------------------+  |
|  | (o) Sincronizado                |  |
|  |     usuario@mail · Hoy 14:20    |  |
|  |---------------------------------|  |
|  | [     Sincronizar ahora       ] |  |
|  | [       Cerrar sesión         ] |  |
|  +---------------------------------+  |
|  Sincroniza automaticamente al abrir. |
|                                       |
|  APARIENCIA                           |
|  +---------------------------------+  |
|  | Tema                            |  |
|  | [ Automatico | Claro | Oscuro ] |  |
|  |---------------------------------|  |
|  | Color de acento                 |  |
|  | (Azul) (Verde) (Indigo) (Graf.) |  |
|  +---------------------------------+  |
|                                       |
|  DATOS                                |
|  +---------------------------------+  |
|  | Exportar mis datos            > |  |
|  |---------------------------------|  |
|  | Actualizar app                > |  |
|  +---------------------------------+  |
|                                       |
|  ACERCA DE                            |
|  +---------------------------------+  |
|  | Aplicacion       Forma by Luxx  |  |
|  | Version                    v37  |  |
|  | Plan activo           v8.0 / -  |  |
|  | Modo sin conexion        Listo  |  |
|  +---------------------------------+  |
+---------------------------------------+
```

### Cómo se va a comprobar que funciona
- Pruebas automáticas de sintaxis, fórmulas, guardado automático en NEAT sin perder peso/cintura, cambio de tema y ausencia de botones eliminados.
- Revisión visual real en ancho de teléfono iPhone (`390 px`), en modo claro y oscuro, en todas las pestañas y sin errores en consola.
- Revisión independiente final (Auditoría Ciega) al cerrar ambos pases.

---

## Sección 2 — Especificación Técnica Ejecutable (para OpenCode)

> **Regla de compuerta:** OpenCode **NO** debe editar archivos de `C:\dev\apps\mini-apps\` hasta recibir confirmación explícita (`"dale"`) de Lucas sobre la **Sección 1**.

### 1. Decisiones D1–D7 cerradas

#### D1 — Jerarquía del nuevo Home (`index.html`, `app.js`, `styles.css`)
- **Orden final en `#view-home .view-inner`:**
  1. `.page-header` (`#home-greeting-title`, `#home-subtitle`)
  2. Hero de peso y tendencia (`.card` con `#home-cur-weight`, `#home-delta-pill`, `#home-cur-waist`, `#home-avg-weight`, `#home-to-goal`, `#home-goal-fill`, `#home-goal-pct`, `#home-chart-range` `14` / `Todo`, `#home-weight-chart`)
  3. Sección `Registro Diario` (`#home-log-anchor`, `#log-form-status`, `#hl-date`, `#hl-steps`, `#hl-weight`, `#hl-waist`, `#hl-fat`, `#hl-note`, `#btn-save-home-log`, `#btn-new-home-log`)
  4. Sección `Historial` (`#home-history-count`, filtros `Todos` / `Con peso` / `Auditorías`, `#home-history-list`)
- **Elementos a eliminar del Home:**
  - Bloque `.pillars-grid` completo (`index.html:92-129`), estilos `.pillars-grid` / `.pillar-*` en `styles.css`, listeners `[data-jump-tab]` en `app.js:1656-1666`, y escrituras a `#tile-*` en `renderHome()` (`app.js:629-661`).
  - **Conservar activos** los indicadores del tabbar inferior `#dot-neat-active` y `#dot-gym-active` dentro de `renderHome()` (calculados desde `getTodayLiveSteps(todayIso)` y `getTodayGymSummary()`).
  - Bloque completo `Respaldo y Forma Cloud` (`index.html:179-194`, incluyendo `#sync-queue-badge`, `#home-sync-summary`, `#btn-sync-now`, `#btn-export-csv`, `#btn-export-json`) y sus listeners (`app.js:1704-1706`) y referencias en `updateSyncStatusUI()` (`app.js:1029-1035`).
- **Estado vacío compacto del Hero:**
  - Cuando `!latestW`: `#home-cur-weight` = `--`, `#home-delta-pill` = `Sin datos`, `#home-cur-waist` = `--` (salvo que haya cintura previa), `#home-avg-weight` = `--`, `#home-goal-fill` `width: 0%`, `#home-goal-pct` = `0% del camino a 70,7 kg`.
  - En `renderWeightChart(weightEntriesAsc)`: si `slice.length === 0`, texto SVG `"Cargá tu primer pesaje abajo para ver tu curva."`; si `slice.length === 1`, texto SVG `"Agregá un pesaje más para dibujar la curva."`.
- **Paginación del Historial (`renderHistoryList`):**
  - Declarar `let historyExpanded = false;` en estado de `app.js`.
  - Renderizar `const visibleDates = historyExpanded ? filtered : filtered.slice(0, 15);`.
  - Si `filtered.length > 15`, renderizar debajo de `#home-history-list` (o como fila final / botón dedicado `#btn-toggle-history`) el botón **`Ver todos (${filtered.length})`** cuando está colapsado o **`Mostrar menos`** cuando está expandido; al cambiar de filtro (`data-log-filter`), resetear `historyExpanded = false`.

#### D2 — Header y Pantalla Completa de Ajustes (`index.html`, `app.js`, `styles.css`)
- **Header (`.forma-topbar-actions`):**
  - Reemplazar `#btn-open-sync-sheet` (`sync-pill` con texto) por `#btn-open-settings`:
    - Botón táctil mínimo `40×40 px` (objetivo visual `36×36 px` circular o cuadrado redondeado sutil con `min-width: 40px; min-height: 40px`), ícono SVG de engranaje (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `fill="none"`, `stroke-width="1.8"`), `aria-label="Ajustes"`.
    - Dentro del botón, en esquina superior derecha del ícono, `<span class="settings-status-dot is-hidden" id="topbar-sync-dot" aria-hidden="true"></span>`.
- **Pantalla completa `#settings-view` (reemplaza `#sync-sheet`):**
  - Contenedor full-screen overlay (`role="dialog"`, `aria-modal="true"`, `aria-labelledby="settings-title"`), `position: fixed; inset: 0; z-index: 80; background: var(--bg); overflow-y: auto; display: none;` y `.is-open { display: block; }`.
  - Topbar sticky dentro de `#settings-view`: botón izquierda **`← Volver`** (`#btn-close-settings`), título centrado/izquierda **`Ajustes`** (`#settings-title`), soporte de tecla `Escape` para cerrar y bloqueo de scroll del `body` mientras esté abierto (`body.is-settings-open { overflow: hidden; }`).
  - Secciones agrupadas estilo iOS Inset Grouped List (`.settings-group-title` en uppercase 12 px + `.inset-list`):
    1. **`CUENTA Y CONECTIVIDAD`**
       - Fila de estado: punto `#settings-sync-dot` + título `#settings-sync-title` (`Sincronizado` / `Sincronizando...` / `Pendiente (N)` / `Sin conexión` / `Sin cuenta conectada`) + subtítulo `#settings-sync-sub` (mail conectado + último sync o último error real).
       - **Subbloque `#settings-login-box`** (visible cuando `!supaLoggedIn()`, `hidden` cuando `supaLoggedIn()`):
         - **Invariante T3:** conservar exactamente `id="supa-email"`, `id="supa-password"`, `id="btn-supa-toggle-password"` y `id="btn-supa-login"`.
         - Labels: `Mail` y `Contraseña`; botón primario **`Conectar cuenta`**.
       - **Subbloque `#settings-account-box`** (visible cuando `supaLoggedIn()`, `hidden` cuando `!supaLoggedIn()`):
         - Fila informativa con `#settings-account-email`.
         - Botón primario **`Sincronizar ahora`** (`#btn-supa-sync-now`) y botón secundario/peligro suave **`Cerrar sesión`** (`#btn-supa-logout`).
       - Nota al pie (`.settings-footnote`, `#sheet-sync-detail`): `"Sincroniza automáticamente al abrir la app cuando hay señal."` (cuando hay sesión) o `"Entrá una sola vez por dispositivo para sincronizar con Forma Cloud."` (sin sesión).
    2. **`APARIENCIA`**
       - Fila `Tema`: segmented control (`.segmented`, `role="group"`, `aria-label="Tema visual"`) con botones `[data-theme-mode="auto"]` (**`Automático`**), `[data-theme-mode="light"]` (**`Claro`**), `[data-theme-mode="dark"]` (**`Oscuro`**).
       - Fila `Color de acento`: 4 swatches táctiles (`min-width: 44px; min-height: 44px;` contenedor con círculo visible `28 px`, anillo de selección + `aria-pressed`) con `[data-theme-accent="blue"|"green"|"indigo"|"graphite"]` y labels accesibles `Azul`, `Verde`, `Índigo`, `Grafito`.
    3. **`DATOS`**
       - Fila botón `#btn-export-all-json`: título **`Exportar mis datos`**, subtítulo `Copia completa en formato JSON` (ejecuta `exportJson()`).
       - Fila botón `#btn-force-app-update`: título **`Actualizar app`**, subtítulo `#sheet-cache-info` (`Versión lista` / `Reinicia caché offline`) (ejecuta `clearCacheAndReload()`).
       - Eliminar `#btn-sheet-csv`, `#btn-sheet-copy`, `#btn-sheet-json-in`, `#in-sheet-import-json`, `exportCsv()` y `copySheetsRows()` de la UI activa (sin dejar botones ni listeners huérfanos).
    4. **`ACERCA DE`**
       - Filas solo lectura clave-valor:
         - `Aplicación` → `Forma by Luxx`
         - `Versión` → `#about-app-version` (constante `APP_VERSION = 'v37'` en Pase 2 / `'v36'` si se expone antes)
         - `Plan activo` → `#about-plan-version` (`PLAN_VERSION || 'Sistema Maestro'`)
         - `Modo sin conexión` → `#about-offline-status` (`Listo` cuando `swReady`, si no `Disponible`)

#### Tabla de Copy Exacto
| Ubicación | Elemento | Copy exacto |
|---|---|---|
| Topbar | `aria-label` engranaje | `Ajustes` |
| Ajustes header | Botón volver / Título | `← Volver` / `Ajustes` |
| Ajustes sección 1 | Encabezado | `Cuenta y conectividad` |
| Ajustes estado (OK) | Título / Sub | `Sincronizado` / `<mail> · Último sync: <fecha>` |
| Ajustes estado (Offline) | Título / Sub | `Sin conexión` / `Tus datos siguen guardados en el dispositivo` (si hay cola: `+ N pendientes`) |
| Ajustes estado (Pendiente) | Título / Sub | `Pendiente (<N>)` / `Se sincronizará automáticamente al tener señal` |
| Ajustes estado (Error) | Título / Sub | `Error de sincronización` / `<lastErr>` |
| Ajustes estado (Sin cuenta) | Título / Sub | `Sin cuenta conectada` / `Conectate para respaldar entre dispositivos` |
| Ajustes login | Botón | `Conectar cuenta` |
| Ajustes cuenta | Botones | `Sincronizar ahora` · `Cerrar sesión` |
| Ajustes sección 2 | Encabezado | `Apariencia` |
| Ajustes tema | Opciones | `Automático` · `Claro` · `Oscuro` |
| Ajustes acento | Etiquetas | `Azul` · `Verde` · `Índigo` · `Grafito` |
| Ajustes sección 3 | Encabezado / Acciones | `Datos` / `Exportar mis datos` · `Actualizar app` |
| Ajustes sección 4 | Encabezado / Filas | `Acerca de` / `Aplicación` · `Versión` · `Plan activo` · `Modo sin conexión` |
| Home historial | Paginación | `Ver todos (N)` / `Mostrar menos` |
| NEAT tabs | Tabs | `Hoy` · `Historial` |
| NEAT autoguardado | Badge | `Guardando...` → `Guardado ✓` |
| NEAT peso lectura | Meta calculador | `Peso de referencia: XX,X kg` |

#### D3 — Arquitectura de Apariencia (`forma_theme_v1` en `/`, `/gym/`, `/neat/`)
- **Clave `localStorage`:** `forma_theme_v1` (nueva, sin tocar las claves existentes).
  - Formato JSON: `{"mode":"auto","accent":"blue"}` (`mode` ∈ `auto|light|dark`; `accent` ∈ `blue|green|indigo|graphite`).
- **Bootstrap anti-FOUC síncrono:**
  - Insertar un `<script>` pequeño al inicio de `<head>` (antes del `<link rel="stylesheet">` o `<style>`) en `index.html`, `neat/index.html` y `gym/index.html` que lea `forma_theme_v1`, resuelva `mode === 'auto'` con `window.matchMedia('(prefers-color-scheme: dark)').matches`, aplique `document.documentElement.dataset.theme = 'light' | 'dark'` y `document.documentElement.dataset.accent = accent`, y actualice `<meta name="theme-color">` (`#F2F2F7` en claro, `#000000` en oscuro).
- **Tokens CSS (`styles.css`, `neat/styles.css`, `gym/index.html` `<style>`):**
  - Reemplazar `@media (prefers-color-scheme: dark) { :root { ... } }` por `:root[data-theme="dark"] { ... }`.
  - Mantener `data-accent="blue"` como valores base actuales en `:root` y `:root[data-theme="dark"]`.
  - Definir overrides para `green`, `indigo` y `graphite` en ambos temas (`:root[data-accent="..."]` y `:root[data-theme="dark"][data-accent="..."]`), garantizando contraste AA (`>= 4.5:1`) en texto blanco sobre `--accent-btn` / `--btn-primary` y en enlaces/etiquetas `--accent` / `--primary`:
    - **`blue` (default):** Light `--accent:#0066CC`, `--accent-btn:#0066CC`, `--accent-soft:#E5F1FF`, `--accent-ink:#0055B3` | Dark `--accent:#5AC8FA`, `--accent-btn:#0062CC`, `--accent-soft:#132840`, `--accent-ink:#7CC4FF` (y en `neat`/`gym`: `--primary:#007AFF` / `#0A84FF`, `--primary-strong:#0066CC` / `#409CFF`, `--btn-primary:#0066CC` / `#0062CC`, `--accent-container:rgba(0,122,255,0.12)` / `rgba(10,132,255,0.18)`).
    - **`green`:** Light `--accent:#147A30`, `--accent-btn:#147A30`, `--accent-soft:#E6F6EB`, `--accent-ink:#0F5E24`, `--primary:#147A30`, `--primary-strong:#0F5E24`, `--btn-primary:#147A30`, `--accent-container:rgba(20,122,48,0.12)` | Dark `--accent:#30D158`, `--accent-btn:#187F38`, `--accent-soft:#10321B`, `--accent-ink:#5CE07E`, `--primary:#30D158`, `--primary-strong:#5CE07E`, `--btn-primary:#187F38`, `--accent-container:rgba(48,209,88,0.16)`.
    - **`indigo`:** Light `--accent:#4F46E5`, `--accent-btn:#4F46E5`, `--accent-soft:#EEF2FF`, `--accent-ink:#3730A3`, `--primary:#4F46E5`, `--primary-strong:#3730A3`, `--btn-primary:#4F46E5`, `--accent-container:rgba(79,70,229,0.12)` | Dark `--accent:#818CF8`, `--accent-btn:#4338CA`, `--accent-soft:#1E1B4B`, `--accent-ink:#A5B4FC`, `--primary:#818CF8`, `--primary-strong:#A5B4FC`, `--btn-primary:#4338CA`, `--accent-container:rgba(129,140,248,0.18)`.
    - **`graphite`:** Light `--accent:#2C2C2E`, `--accent-btn:#2C2C2E`, `--accent-soft:#E5E5EA`, `--accent-ink:#1C1C1E`, `--primary:#2C2C2E`, `--primary-strong:#1C1C1E`, `--btn-primary:#2C2C2E`, `--accent-container:rgba(60,60,67,0.12)` | Dark `--accent:#D1D1D6`, `--accent-btn:#48484A`, `--accent-soft:#2C2C2E`, `--accent-ink:#F5F5F7`, `--primary:#D1D1D6`, `--primary-strong:#F5F5F7`, `--btn-primary:#48484A`, `--accent-container:rgba(209,209,214,0.16)`.
- **Sincronización viva en iframes y OS:**
  - En `app.js`: al cambiar tema/acento, guardar en `forma_theme_v1`, aplicar al documento padre y enviar `postMessage({ type: 'forma-theme-changed', mode, accent }, origin)` (con `origin = location.origin === 'null' ? '*' : location.origin`, nunca `'*'` en orígenes HTTP/HTTPS) a `frame-gym` y `frame-neat` si están cargados.
  - En `gym/index.html` y `neat/app.js`: escuchar `forma-theme-changed` (validando `e.origin === location.origin`) y escuchar `matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ...)` para actualizar cuando `mode === 'auto'`.

#### D4 — Nuevo NEAT + Autoguardado (`neat/index.html`, `neat/app.js`, `neat/styles.css`)
- **Tabs:**
  - Tab 1 (`data-tab="today"`): **`Hoy`**
  - Tab 2 (`data-tab="logs"`): **`Historial`** (conservando `#logs-count-badge`)
- **Eliminaciones de UI y lógica obsoleta:**
  - Tab 1: eliminar `#unsaved-past-banner`, `.close-day-box` (`#close-weight`, `#close-waist`, `#close-note`, `#btn-save-day`), `.preset-bar` (`[data-preset]` + `PRESETS`, `detectActivePreset`, `syncPresetButtons`), y la fila del slider `#in-weight` (incluyendo `#val-weight` y botones stepper de peso).
  - Tab 2: eliminar la tira de 3 KPIs de peso/cintura y reemplazar por **2 KPIs solo NEAT** (`Promedio 7 días` `#stat-avg-steps` + `#stat-days-8k`, y `Días ≥ 8k` o `Total días NEAT`); eliminar tarjeta `"Registrar / Editar Peso y Cintura"` (`#meas-date`, `#meas-weight`, `#meas-waist`, `#meas-note`, `#btn-save-measures`) y eliminar tarjeta `"Respaldo y Exportación"` (`#btn-copy-summary`, `#btn-export-csv`, `#btn-export-json`, `#btn-import-json`, `#in-import-json`).
  - Limpiar también todas las referencias DOM y CSS huérfanas (`.preset-bar`, `.close-day-box`, `.export-bar`) para que `test_no_missing_dom_ids_or_css_tokens` pase con `[]`.
- **Solución T2 (Peso para cálculos desde `logs`):**
  - Implementar `getEffectiveWeightKg()`: recorre `Object.keys(logs).sort().reverse()`, devuelve el `weightKg` finito más reciente (`> 0`), o `DEFAULT_WEIGHT` (`72.7`) si no hay registros con peso.
  - Mostrar indicador de lectura en el encabezado de la calculadora: `<span class="lumi-slider-hint" id="neat-ref-weight">Peso de referencia: 72,7 kg</span>`.
  - Actualizar `getEffectiveWeightKg()` y recalcular al recibir `message` `'forma-logs-updated'` o `'forma-cloud-synced'` desde Home/Gym.
  - **Cuidado con tests (`test_forma_integrity.py:306`):** mantener intacto el bloque entre `function calcWalkRate(` y el comentario `// ====================` inmediatamente posterior (para que `sliceBlock` siga extrayendo la física intacta).
- **Solución T1 (Autoguardado sin botón "Guardar día"):**
  - Estado y temporizador: `let autoSaveTimer = null; let autoSavePendingDate = null;`.
  - `scheduleAutoSaveToday(dateIso = activeDate)`:
    - Marca `#today-saved-badge` visible con texto `"Guardando..."` y estilo neutro.
    - Cancela timer anterior y programa `commitDraftToLog(dateIso)` a **`600 ms`**.
  - `commitDraftToLog(dateIso)`:
    - Llama a `upsertDailyLog(dateIso, { items: draft.items, mergeExistingItems: false })` **preservando intactos** `weightKg`, `waistCm`, `bodyFatPct` y `note` de `logs[dateIso]`.
    - Caso borde: si `draft.items.length === 0` y `logs[dateIso]` NO tiene `weightKg`, `waistCm`, `bodyFatPct`, `note` ni pasos previos, no crea entradas vacías espurias; si `logs[dateIso]` **sí** existía con pasos previos (ej. el usuario quitó la última actividad o tocó `Limpiar`), actualiza `items: []`, `totalSteps: 0`, `totalKcalGross: 0`, `totalKcalNet: 0`, `totalMinutes: 0`, `totalKm: 0` (conservando medidas/nota si existían) y marca `explicitClearSteps: true` si aplica para merge remoto (`app.js:850`).
    - Actualiza `#today-saved-badge` a `"Guardado ✓"`, re-renderiza `renderLogs()` y dispara `notifyParentOrStandalone(true, dateIso)`.
  - `flushAutoSaveToday()`: si `autoSaveTimer !== null`, lo cancela y ejecuta `commitDraftToLog(autoSavePendingDate || activeDate)` de inmediato. Invocar en `pagehide`, `visibilitychange` (`document.visibilityState === 'hidden'`) y antes de cambiar `#today-date` o editar otro día desde `Historial`.
  - Disparar `scheduleAutoSaveToday()` en: `addActivityToDraft`, `#btn-add-all`, `removeActivityFromDraft`, y `#btn-clear-today`.
  - En `loadInitialDayState()`: si existe un borrador viejo (`savedDraft.date !== todayIso && savedDraft.items.length > 0`) con diferencias respecto a `logs[savedDraft.date]`, hacer **auto-commit silencioso** en `logs[savedDraft.date]` (preservando sus medidas) en vez de mostrar `#unsaved-past-banner`.
- **Historial solo NEAT + Borrado Seguro en Tab 2 (`renderLogs`):**
  - Filtrar `sortedDates` a días con actividad NEAT real (`e.totalSteps > 0 || (Array.isArray(e.items) && e.items.length > 0)`).
  - No mostrar chips ni botones de edición de peso/cintura en las tarjetas del historial NEAT.
  - **Al tocar `Eliminar` en NEAT (`data-del-del` / `data-del-log`):**
    - Si `logs[d]` tiene `Number.isFinite(e.weightKg) || Number.isFinite(e.waistCm) || Number.isFinite(e.bodyFatPct) || (e.note && e.note.trim())`: **NO borrar `logs[d]`**. Limpiar únicamente los campos NEAT (`items: []`, `totalSteps: 0`, `totalKcalGross: 0`, `totalKcalNet: 0`, `totalMinutes: 0`, `totalKm: 0`, `explicitClearSteps: true`, `updatedAt: new Date().toISOString()`) y guardar. Mostrar toast `"Actividad NEAT eliminada (medidas conservadas)"`.
    - Solo hacer `delete logs[d]` (y tombstone `forma_deleted_logs_v1`) cuando ese día no tenía peso, cintura, grasa ni nota.

#### D5 — Auto-sync al abrir + Punto de estado en header (`app.js`)
- En `init()`: mantener ejecución no bloqueante de `syncWithSupabase(false)` al arranque (`150 ms` tras `renderHome()`) cuando `navigator.onLine && supaLoggedIn()`, manteniendo además `visibilitychange` (>15s) y evento `online`.
- En `updateSyncStatusUI()`:
  - Actualizar `#topbar-sync-dot` en el ícono de engranaje:
    - `!navigator.onLine` → `settings-status-dot is-offline` (ámbar)
    - `lastErr` → `settings-status-dot is-error` (rojo)
    - `!logged || pendTotal > 0` → `settings-status-dot is-pending` (azul)
    - `navigator.onLine && logged && pendTotal === 0 && !lastErr` → `settings-status-dot is-hidden` (`display: none`)
  - Actualizar `#settings-sync-dot`, `#settings-sync-title`, `#settings-sync-sub`, toggle `hidden` entre `#settings-login-box` y `#settings-account-box`, `#settings-account-email`, `#sheet-sync-detail`, `#about-plan-version` y `#about-offline-status`.

#### D6 — Salida única de datos
- En `Ajustes → Datos`: un solo botón `#btn-export-all-json` (`Exportar mis datos`) que llama a `exportJson()`.
- Eliminar exportaciones CSV, copy-for-sheets, y controles redundantes de Home, sheet antiguo y NEAT Tab 2.

#### D7 — Orden de Implementación en 2 Pases

##### Pase 1 (`CACHE_NAME = 'forma-luxx-v36'`) — Limpieza Home + NEAT Autoguardado
1. Limpiar `index.html`, `styles.css`, `app.js`: quitar `.pillars-grid`, bloque Respaldo/CSV/JSON, listeners huérfanos, y agregar paginación `15` + `Ver todos` en Historial y estado vacío compacto en gráfico.
2. Limpiar y refactorizar `neat/index.html`, `neat/app.js`, `neat/styles.css`: pestañas `Hoy` / `Historial`, quitar presets / Cierre del Día / medidas / respaldo local, leer peso desde `logs` (`getEffectiveWeightKg`), implementar autoguardado `600 ms` + `flushAutoSaveToday()` + auto-commit de borradores viejos + borrado seguro que preserva peso/cintura.
3. Incrementar `sw.js` a `forma-luxx-v36`.
4. Actualizar/agregar tests en `tests/test_forma_integrity.py` (incluyendo pruebas runtime Node de autoguardado NEAT, preservación de peso/cintura al borrar actividad NEAT, ausencia de elementos eliminados y 0 IDs/CSS rotos).
5. Ejecutar `.\verify.ps1` (`PASS`, `exit 0`) + verificación visual en navegador a `390 px` sin errores de consola.

##### Pase 2 (`CACHE_NAME = 'forma-luxx-v37'`) — Engranaje + Ajustes + Apariencia + Auto-sync
1. Reemplazar píldora del header y `#sync-sheet` por `#btn-open-settings` (engranaje + punto condicional) y pantalla completa `#settings-view` con las 4 secciones (`Cuenta y conectividad`, `Apariencia`, `Datos`, `Acerca de`), preservando `supa-email`, `supa-password`, `btn-supa-toggle-password` y `btn-supa-login`.
2. Implementar sistema de tema + acentos (`forma_theme_v1`) con bootstrap anti-FOUC y reemplazo de `@media (prefers-color-scheme: dark)` por `[data-theme="dark"]` + `[data-accent="..."]` en `styles.css`, `neat/styles.css`, `gym/index.html`, con `postMessage` vivo (`location.origin`) hacia iframes.
3. Ajustar `init()` (auto-sync `150 ms` no bloqueante) y `updateSyncStatusUI()` para los nuevos IDs de Ajustes y `#topbar-sync-dot`.
4. Incrementar `sw.js` a `forma-luxx-v37`.
5. Actualizar documentación viva (`PRODUCT.md`, `DESIGN.md`, `AGENTS.md`, `README.md`) y agregar tests en `tests/test_forma_integrity.py` (resolución de `forma_theme_v1` auto/light/dark + acentos, presencia de IDs de Ajustes, ausencia de `@media (prefers-color-scheme: dark)` sin soporte manual).
6. Ejecutar `.\verify.ps1` (`PASS`, `exit 0`) + verificación visual en navegador a `390 px` (Modo Claro + Modo Oscuro, 4 tabs + Ajustes, sin desbordes ni errores de consola).
7. **Auditoría Ciega obligatoria (Talla L):** invocar `@reviewer` entregando únicamente pedido original de Lucas, `git diff` y salida de `.\verify.ps1`, esperando dictamen `APROBADO` antes de cerrar y publicar a GitHub Pages.

### 2. Invariantes y Guardrails de Tests (`tests/test_forma_integrity.py`)
- **NO borrar ni renombrar** ninguna clave en `REQUIRED_STORAGE_KEYS` de `app.js` (`sm_neat_v7_2_logs`, `sm_neat_v7_2_today`, `sm_neat_v7_1_state`, `sm_gym_state_v1`, `sm_gym_history_v1`, `sm_gym_sheets_sync_v1`, `forma_sync_url_v1`, `forma_sync_token_v1`, `forma_sync_queue_v1`).
- **NO modificar** `DEFAULT_SYNC_URL = '';`, `SEED_PESAJES = [];`, ni los valores `PROTOCOL` verificados por `test_public_repo_privacy_and_protocol_v71_invariants`.
- **NO introducir** la cadena literal `v7.1` en `app.js`, `index.html` o `gym/index.html` (`test_no_spotify_and_no_legacy_version_hardcoded`).
- **NO romper** el marcador `sliceBlock(neatSrc, 'function calcWalkRate(', '// ====================')` en `neat/app.js`.
- **Validar siempre** `test_no_missing_dom_ids_or_css_tokens` tras limpiar botones/campos en ambos pases.

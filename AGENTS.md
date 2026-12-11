# Forma by Luxx (`mini-apps`) — Reglas Operativas para Agentes

## Qué es
PWA offline-first para iPhone (**Forma by Luxx**), respaldada en repositorio privado (`lucaszucaro5-code/mini-apps`), que centraliza la ejecución física y nutricional diaria de Lucas (**Home**, **Gym**, **NEAT**, **Meals**) bajo el **Sistema Maestro v7.1**, con sincronización híbrida hacia Google Sheets vía Apps Script.

## Stack y Archivos Clave
- App principal: `index.html`, `app.js`, `styles.css`, `manifest.json`, `sw.js`
- Submódulos legacy compatibles con marcadores iOS: `neat/` y `gym/` (puente histórico `apps_script_sync.gs` archivado en `docs/archive/`).
- Identidad de producto y diseño (`impeccable`): `PRODUCT.md`, `DESIGN.md`, `design.json`
- Suite de verificación: `verify.ps1` y `tests/test_forma_integrity.py`

## Invariantes Intocables (NO ROMPER)
1. **Cero secretos ni datos personales hardcodeados:** Jamás hardcodear URLs privadas de Apps Script (`DEFAULT_SYNC_URL` debe ser `''`), tokens, claves ni registros personales de salud/peso (`SEED_PESAJES` debe ser `[]`). Todo dato privado vive en `localStorage` del iPhone o entra por sync autenticado (`POST` con token en JSON body).
2. **Claves de `localStorage` sagradas:** Prohibido renombrar o romper compatibilidad de `sm_neat_v7_2_logs`, `sm_neat_v7_2_today`, `sm_neat_v7_1_state`, `sm_gym_state_v1`, `sm_gym_history_v1`, `sm_gym_sheets_sync_v1`, `forma_sync_url_v1`, `forma_sync_token_v1`, `forma_sync_queue_v1`, `forma_theme_v1`, `forma_home_chart_range_v1`.
3. **Anti-congelamiento de Service Worker en iOS:** Si se modifica cualquier archivo listado en `PRECACHE_URLS` (`.html`, `.css`, `.js`, `manifest.json`), es **obligatorio** incrementar `CACHE_NAME` en `sw.js` (`forma-luxx-vNN`). `verify.ps1` falla automáticamente si se olvida.
4. **Rutas iOS preservadas:** `/neat/` y `/gym/` deben seguir funcionando offline y existir en `PRECACHE_URLS`.
5. **Parámetros congelados v7.1:** `2.316 kcal`, `156,4 g P`, objetivo Hito 1 `70,7 kg` / `84,5 cm` cintura (solo cambiar si Lucas actualiza explícitamente el plan).

## Verificación Obligatoria (Definition of Done)
Antes de dar cualquier cambio por terminado, ejecutar desde `C:\dev\apps\mini-apps`:
```powershell
powershell -ExecutionPolicy Bypass -File .\verify.ps1
```
Debe terminar en `VERIFY PASS` (`exit 0`). Si se modificó interfaz visual, validar además con `impeccable` / navegador en viewport iPhone sin errores de consola (`[VERIFICADO AUTO + UI]`).

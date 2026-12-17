# SUPABASE — Forma by Luxx (mapa lectura/escritura)

Proyecto: `https://eklxzvtujvisvjtblohf.supabase.co` · Postgres 17 · RLS obligatorio.
Esquema versionado: `supabase/schema.sql`. Spec: `specs/2026-12-05-forma-v3-supabase.md`.

## Credenciales (dónde vive cada una)

| Dato | Dónde | ¿Secreto? |
|---|---|---|
| Project URL | código de la app + scripts | No |
| anon / publishable (`sb_publishable_...`) | código de la app (client) | No (público por diseño; RLS protege) |
| key Secret (`sb_secret_...`) | `.secrets.json` (ACL restringida, gitignored) | **SÍ** — nunca en chat/bus/repo público |
| contraseña de la DB | `.secrets.json` | **SÍ** |
| mail + contraseña del login de la app | `.secrets.json` (`supabase_app_email`/`supabase_app_password`) | **SÍ** |

## Tablas (quién lee / quién escribe)

| Tabla | Contenido | Escribe | Lee |
|---|---|---|---|
| `plan_versions` | versión vigente del Sistema Maestro + constantes (kcal, macros, metas) | migración; revisión semanal al cambiar plan | app (Meals/Home), análisis |
| `routine_days` | 4 días oficiales (torso_a/pierna_a/torso_b/pierna_b) | migración; revisión semanal | app (Gym), análisis |
| `routine_exercises` | estructura oficial por día (orden, series, reps, peso, notas) | migración; revisión semanal (al aceptar cambios) | app (Gym), análisis |
| `sessions` | sesión completada (día, fecha, duración, notas) | app (al terminar entreno) | análisis semanal |
| `session_sets` | series reales por ejercicio (reps, peso, RIR, done) | app | análisis semanal |
| `body_logs` | registro diario: peso, cintura, %GC, pasos, notas | app (Home), **Muse** (`forma_write.py`) | app, Muse, análisis |
| `neat_logs` | actividades NEAT por día | app (NEAT) | app |
| `meal_extras` | extras de comidas por día | app (Meals) | app |
| `progress_photos` | registro de fotos de progreso | **Muse** (`forma_write.py foto`) | app (futuro), Muse |
| `weekly_reviews` | análisis semanal + estado (proposed/accepted/rejected/partial) | `weekly_review.py push-proposals` (análisis), `forma_sheet_bridge.gs` (`created_by=gemini`), app (al decidir) | app (Gym), análisis |
| `review_changes` | propuestas granulares (de → a) con estado | idem | app (Gym) |
| Storage bucket `progress-photos` | fotos privadas (carpeta por `auth.uid()`) | **Muse** (script) | usuario autenticado |

`weekly_reviews.source_key` es unique: el puente del Sheet la usa para no duplicar una auditoría de Gemini si el trigger corre varias veces.

## Puente Google Sheet v8.0 → Supabase

- `scripts/forma_sheet_bridge.gs`: Apps Script pegado al Sheet (hoy renombrado Sistema Maestro v9.0). Lee `Pesajes` y `Auditorías`, escribe `body_logs`, `weekly_reviews` y `review_changes`; además escribe `Forma Sesiones` y `Forma Estado` para que Gemini audite con datos reales. **No lee la pestaña Rutina ni Alimentación hacia Supabase**: los cambios de plan se migran con `scripts/migrate_v9.py`.
- El puente usa la secret key (`service_role`): salta RLS, pero necesita grants de tabla. `schema.sql` incluye los `GRANT SELECT, INSERT, UPDATE` para `service_role` en las tablas que usa el puente. Si aparece `42501 permission denied`, faltan esos grants.
- Setup paso a paso: `docs/SHEET_BRIDGE.md`.
- Corre en Google cada 10 minutos; no depende de la PC ni consume tokens de IA.

## Scripts locales (en `scripts/`)

| Script | Uso |
|---|---|
| `setup_venv.ps1` | crea `scripts\.venv` con `psycopg` (una sola vez) |
| `check_supabase.py` | chequeo de conexión (no imprime secretos) |
| `migrate_supabase.py --schema-only` | aplica DDL + RLS + bucket |
| `migrate_supabase.py --apply` | siembra v8.0 (plan, rutina, pesajes) + compuerta 1:1 (histórico) |
| `migrate_v9.py --apply` | migra el plan activo a v9.0 Split 3+1 V-Shape (39 ejercicios, 4 días) + verificación exacta contra el dump v9 |
| `migrate_supabase.py --verify` | solo compuerta 1:1 contra la DB |
| `forma_write.py` | puente Muse: `peso`/`cintura`/`pasos`/`foto`/`ver` (stdlib, corre con `python` del sistema) |
| `weekly_review.py pull --since <ISO>` | vuelca sesiones/sets/body de la semana (para análisis) |
| `weekly_review.py push-proposals <json>` | escribe `weekly_reviews` + `review_changes` |

## Seguridad / invariantes

- RLS en las 11 tablas: `auth.uid() = user_id` (rutina/sets/review por join a su padre).
- Bucket `progress-photos` privado, RLS por carpeta `auth.uid()`.
- `.secrets.json` gitignored + ACL NTFS (`lucas`, SYSTEM, Administrators). Los scripts lo leen sin imprimirlo.
- Migración: fuente `Sistema Maestro v8.0`; compuerta 1:1 obligatoria antes de cortar el sync de la app; Sheets queda como histórico (solo lectura).
- El iPhone sigue offline-first: `localStorage` es la fuente local, Supabase el destino de sync.

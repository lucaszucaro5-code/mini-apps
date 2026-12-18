# Forma by Luxx — Migración Sistema Maestro v9.0 (Split 3+1 V-Shape)

Fecha: 2026-12-17 · Talla L (migración de datos + sync + UI) · Aprobado por Lucas: "Forma solo, Forma iOS lo hacemos después".

## Sección 1 — Para Lucas (sin código)

**Qué cambia en Forma**
- La app pasa a mostrar el plan vigente **Sistema Maestro v9.0** en lugar de v8.0: en Ajustes/Acerca y en el encabezado de Gym aparece `v9.0`.
- Gym queda con los 4 días del split **3+1 V-Shape**:
  - **Torso A · Lunes**: Torso A + Abdomen 1 (12 ejercicios; suma Vuelo Posterior Unilateral, Jalón a la Cara y Crunch en Máquina; Curl de bíceps pasa a Polea Baja).
  - **Pierna Completa · Martes**: Pierna Única Corredor en la planilla v9 (8 ejercicios; sin Sillón de Cuádriceps ni Hiperextensiones; suma Puente de Glúteos, Elevaciones de Pierna con Tobillera, Sóleo y Gemelos en Prensa; Prensa a 3 series). En la app la pestaña y el título se muestran como **Pierna Completa**.
  - **Torso B · Jueves**: Torso B + Abdomen 2 (9 ejercicios; sin Dominadas, sin brazos; suma Jalón al Pecho 4×10-12, Vuelo Posterior, Jalón a la Cara y Crunch Inverso).
  - **V-Shape · Viernes/Sábado**: Especialización V-Shape (10 ejercicios; Curl Barra W, Tríceps Barra Plana, Elevaciones Laterales, Pullover, Curl Martillo, Tríceps Sobre Cabeza, Curl Invertido, Crunch en Polea/Máquina y Deadbug).
- Los ejercicios nuevos tienen su propia ficha (rangos de reps, carga inicial, notas y técnica) para que la app no los confunda ni los mezcle con otros.
- Al abrir la app con internet después de la actualización, reemplaza solo los ejercicios oficiales viejos por los de v9; **conserva tus pesos**, tus notas, los ejercicios personalizados con nombre propio y los extras que hayas sumado a mano desde el catálogo.
- Si tenías una sesión en curso, ese día no se toca hasta que la cierres.
- Lo que no cambia: alimentación (mismas kcal/macros: 2.316 kcal, 156,4 g P, 288 g C, ~65 g G, 36 g fibra), Home, NEAT, Meals y el historial de sesiones.

**Qué queda intacto**
- Forma iOS no se toca en esta entrega (queda para después, aunque comparte la misma nube y ya verá el plan v9 en los datos).
- La planilla v9.0 y sus pestañas no se editan.
- Las claves de `localStorage` y el contrato de subida de sesiones no cambian.

**Pruebas automáticas**
- `verify.ps1` en verde (auditoría de seguridad + 17 tests, incluidos los nuevos de parseo v9 y de reemplazo de plan v8→v9).
- Verificación directa contra Forma Cloud: plan activo `v9.0`, 4 días, 39 ejercicios con series/reps/RIR/peso exactos.
- Prueba visual en navegador (390 px equivalente / escritorio): las 4 pestañas muestran título y cantidad correctos sin errores de consola.

## Sección 2 — Para IAs (técnico)

- Fuente: pestañas de `Sistema Maestro v9.0` volcadas en `migration/input/v9_{rutina,alimentacion,pesajes}.json` (ignoradas por Git).
- `scripts/migrate_v9.py`: parser v9 (día `VIERNES/SÁBADO` → `pierna_b`, reps `3 x 8 parejo (RIR 1-2)`, pesos rango → cota inferior, modos `dumbbell/per_side/plate/bodyweight/ankle`) + `--show/--apply/--verify`. `parse_number_es` interpreta separador de miles es-AR (`2.316 kcal` → `2316`, `-544 kcal` → `-544`, `156,4 g` → `156.4`); `validate_parsed` valida constantes exactas (base 2316 kcal, TDEE 2860, déficit -544, P 156.4, C 288, fibra 36, altura 1.75, metas 69.9/70.7 kg y 81.2/83.5 cm). `--apply` transaccional: consolida `plan_versions` a una sola activa `v9.0` (`valid_from=2026-12-17`), actualiza etiquetas de `routine_days`, reemplaza los 39 `routine_exercises`, enriquece `constants.meal_schedule` con columnas H-K (kcal/proteínas/carbos/grasas por comida; strings crudos, ej. kcal mixta `"611 (pollo) / 573 (carne)"`) y marca `rejected` la revisión parcial `gemini:2026-12-17` generada por el puente con las filas de migración de `Auditorías`.
- `gym/index.html`:
  - `EXERCISE_CATALOG`: altas `gemelos_prensa`, `vuelo_posterior_polea`, `jalon_cara`, `pullover_polea`, `curl_invertido`, `crunch_inverso`; `MUSCLE_GROUPS` suma los 6 catIds.
  - `matchCatalogForSheetRow`: reglas nuevas y orden corregido (`gemelos + prensa` antes de `prensa`; `curl invertido` antes de `curl + barra w`; tríceps `sobre cabeza` sin artículo).
  - `DAYS_TEMPLATE`: días/etiquetas y ejercicios v9 con `setsOverride`/`weightOverride`/`rirOverride` alineados al plan oficial (fallback sin `PLAN`/reset).
  - `detectVariantIdxFromRow`: `curl_invertido` prioriza la variante de polea cuando el nombre menciona polea; `triceps_polea_alta` barra plana → variante 1.
  - `applyPlanToState`: reemplazo estricto por día cuando cambia `PLAN.version` (`state.appliedPlanVersions[dk]`), preservando pesos/notas del usuario por `catId`, `__custom__`, extras `manual: true` (sumados desde catálogo) y extras de catálogo no oficiales detectados con `state.planMigrationOfficial` (guard construido en `fetchPlanFromSupabase` con los catIds del plan anterior antes de pisar `PLAN`); en misma versión mantiene el merge anterior.
  - `getDefaultState().catalogRev = 3` y guarda en `migrateGemelosToMultipower` (`gemelos_prensa` presente) para no inyectar ejercicios legacy en días v9.
  - `sw.js`: `CACHE_NAME` v39 → v40.
- `forma_sheet_bridge.gs` no se modifica en esta entrega: sigue sin leer la pestaña Rutina y solo mapea 5 tipos de campo en Auditorías. Las propuestas de migración no deben cargarse en `Auditorías` como si fueran revisiones semanales.
- Tests: `tests/test_forma_integrity.py` actualizado a expectativas v9 + Run 17 (merge v8→v9, custom, extras de catálogo con guard/manual, mapeos) + Run 18 (series/reps/peso/RIR de `DAYS_TEMPLATE` v9) + `test_migrate_v9_parser_rules` (separador de miles, `build_constants().base_kcal == 2316`).
- iOS: sin cambios en `C:\dev\apps\forma-ios`; pendiente adaptar etiquetas, catálogo/rutina y sábado V-Shape.

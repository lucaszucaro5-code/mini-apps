# Forma by Luxx — Mejoras del apartado Gym

- **Fecha:** 2026-12-10
- **Talla:** L (cambio estructural sobre datos guardados y sincronización)
- **Estado:** en construcción por pedido directo de Lucas. Pendientes marcados al final.

---

## Sección 1 — Contrato en lenguaje llano (para Lucas)

### Qué va a cambiar

1. **Los pesos dejan de perderse.** Cada ejercicio guarda un “peso de trabajo” propio. El plan oficial solo actualiza series, repeticiones y notas; nunca más pisa el peso que levantás. Al terminar una sesión, el peso real queda como base para la próxima.
2. **La subida la hace la app.** Si marcás “Subir la próxima”, la app suma el salto real de esa máquina (bloque, polea, mancuerna o disco) y deja el peso listo para la próxima sesión. Si no marcás nada, todo sigue igual. Desaparecen “Mantener peso” y “Rodilla / BIT ok”.
3. **Se corrige el duplicado de “Referencia”** en cada tarjeta: queda una sola línea de plan/referencia y una de último registro.
4. **Auditoría cuando la pidas.** La app revisa cumplimiento, progresión, RIR, volumen, balance y saltos de peso que no coinciden con la máquina. Muestra un informe con semáforo y acciones sugeridas, y permite copiar un dossier para Gemini.
5. **Puente Gemini → Forma.** Pegás un bloque corto que te devuelve Gemini, ves la vista previa y la app aplica medidas y pesos. No le da a Gemini acceso de escritura a nada.
6. **Puente de Glúteos** en Pierna B, 4×10 con mancuerna de 22,5 kg total, en lugar del Hip Thrust (el plan de Supabase ya lo tenía ahí).
7. **Gemelo Parado en Multipower** queda en Pierna A reemplazando Gemelos Step: 4×12-15, **40 kg totales (20 kg por lado) bilateral** y variante **unilateral 20 kg**.

### Qué queda intacto

- Claves de `localStorage` existentes e historial.
- Funcionamiento offline y sincronización con Forma Cloud.
- Plan oficial como referencia; el peso de trabajo pasa a ser del usuario.
- Cero datos personales nuevos hardcodeados en el repo público.

### Cómo se certifica

- `verify.ps1` en verde con tests nuevos de persistencia, progresión, auditoría e importación.
- Prueba visual en viewport iPhone y modo oscuro.
- Auditoría ciega independiente por ser Talla L.

---

## Sección 2 — Técnica (para IAs)

### Modelo de estado por ejercicio

Campos nuevos en `sm_gym_state_v1.days[day].exercises[]`:

- `workingWeight`: peso de trabajo persistente para la próxima sesión.
- `userWeight`: boolean; true cuando el peso es del usuario y el plan no debe pisarlo.
- `nextWeightPending`: boolean; true cuando hay que aplicar `workingWeight` al abrir la próxima sesión.
- `progressionMark`: boolean; “Subir la próxima”.
- `catalogRev`: marca de migración del catálogo.

### Reglas

1. `applyPlanToState` hace merge por `catId` + variante: actualiza estructura (series, reps, RIR, notas, badges) y conserva peso, `workingWeight`, `userWeight`, `perSetWeight`, pesos por serie y notas del usuario.
2. `crossDayLoadSync` solo comparte peso entre días cuando el ejercicio destino no tiene `userWeight` ni historial. Nunca usa el plan para pisar un peso existente.
3. Migración inicial: si `workingWeight` no existe, se toma del último registro de `sm_gym_history_v1` (misma variante y, si no hay, mismo `catId`); recién después del peso actual del estado y del plan.
4. Editar el peso con el stepper o el input actualiza `weight`, `workingWeight` y `userWeight` en el acto; el valor sobrevive a una recarga.
5. Al finalizar sesión: `workingWeight = peso usado + step` si `progressionMark`, si no `workingWeight = peso usado`; `userWeight = true`; `nextWeightPending = true`.
6. Al abrir un día sin series hechas y con `nextWeightPending`: `weight = workingWeight` en todas las series; se limpia el flag.
7. `reset-day` es el único punto que borra `workingWeight`/`userWeight`, con confirmación explícita.
8. La revisión semanal aceptada actualiza `workingWeight` del ejercicio afectado.
9. La importación sobre una sesión existente hace merge por ejercicio: conserva `notes`, `perSetWeight`, `rir` y el detalle de series si el bloque no trae reps nuevas; el preview avisa que se actualiza.
10. La importación de medidas hace spread del log previo (`{ ...prev, ...overrides }`) para no borrar claves desconocidas de `sm_neat_v7_2_logs`.
11. Progresión automática al finalizar: si todas las series hechas llegaron a `repMax`, sube el `step` de la máquina y resetea el objetivo de reps a `repMin`, **sin condición de RIR** (Lucas entrena casi siempre a RIR 1; el RIR se sigue registrando y auditando). Si no, mantiene el peso y apunta a `min(reps hechas) + 1`, con tope en `repMax`. La marca manual “Subir la próxima” fuerza la subida y el reset. Si el peso usado es 0 y el modo no es `bodyweight`, no inventa una carga: espera que Lucas cargue el peso inicial.
12. La migración de catálogo `catalogRev = 2` reemplaza `gemelos_step` por `gemelo_multipower` en Pierna A; si el Step tiene series tildadas, espera a que se cierre la sesión. La fila de Pierna A en Supabase quedó con 4×12-15, 40 kg totales (20 por lado) y `weight_mode=total`; la variante unilateral usa 20 kg.
13. El doble “Finalizar” sin series nuevas no reescribe el objetivo ni duplica la sesión: si ya hay una sesión guardada del mismo día/día de rutina y no hay marca manual ni ediciones, se ignora con aviso. Si hay marca manual o edición, se permite guardar.
14. Dominadas: 4×5-12 a peso corporal, `step = 0`; sin lastre hasta consolidar 4×12. La progresión sube reps de 5 a 12; la auditoría no sugiere lastre. El día que Lucas consolide 4×12 se habilita lastre en una etapa aparte.

### Auditoría

- Vista propia sin tab extra: `activeDay = 'audit'`, botón “Volver”.
- Datos: historial local + sesión actual. Reglas determinísticas:
  - cumplimiento de series,
  - progresión vs sesión anterior,
  - RIR promedio,
  - volumen semanal por grupo,
  - balance empuje/tirón y cuádriceps/femoral,
  - saltos de peso que no son múltiplo del `step`,
  - récords, frecuencia y duración,
  - Chin Tuck como primer ejercicio.
- Reporte con semáforo (verde/amarillo/rojo), “Lo que funciona”, “Para corregir”, “Acciones sugeridas”.
- Acciones de subida aplican `workingWeight = peso + step` con confirmación.
- “Copiar para Gemini” genera `FORMA_AUDIT_V1` + datos + pedido de respuesta en `FORMA_IMPORT_V1`.

### Importación Gemini

- Modal “Importar de Gemini” con textarea, vista previa y aplicar.
- Formatos aceptados:
  1. `FORMA_IMPORT_V1` con líneas `clave: peso | reps | variante`.
  2. Líneas del estilo Keep del propio Forma.
  3. Medidas: `peso`, `cintura`, `grasa`, `pasos`, `fecha`.
- Matching por `catId`, nombre normalizado y `matchCatalogForSheetRow`.
- Actualiza todos los días donde aparezca el mismo `catId`/variante.
- Si viene `sesion` + `fecha`, crea o fusiona el registro en `sm_gym_history_v1` y lo empuja a Supabase.
- Medidas se escriben en `sm_neat_v7_2_logs[date]` preservando el resto y se notifica a Home con `forma-logs-updated`.
- “Copiar pedido para Gemini” genera el bloque con el estado actual y el formato exacto.

### Invariantes

- No renombrar claves de `localStorage`.
- `CACHE_NAME` a `forma-luxx-v30`.
- No tocar `neat/` ni los cambios de Torso B ya presentes.
- No agregar dependencias externas ni llamadas a IA desde la app.
- No hardcodear medidas corporales ni pesos personales nuevos.

### Pendiente de Lucas

- Confirmación de alcance de importación (medidas + pesos + sesiones ya se implementan; se puede ajustar).

---

## Actualización 2026-12-11 — corrección de rangos y marca de subida

- La “Meta” de reps vuelve a salir del **catálogo de ejercicios** (rango objetivo: 8-10, 10-12, 12-15, etc.). El plan de Supabase queda solo como **prescripción semanal** de series/reps; ya no pisa el rango.
- El estado guardado se normaliza al cargar: recupera el rango del catálogo sin tocar series, pesos ni historial.
- Vuelve el chip **`🔼 Subir peso próx.`** en la fila de notas como único control manual de subida; se elimina el toggle duplicado de la fila de progresión.
- `nextWeightPending` solo queda en `true` cuando la subida es real (tope del rango o marca manual). Si no hay subida, no se marca nada.
- Un pendiente viejo sin subida real se limpia al cargar el estado.
- Hiperextensiones: Pos. 9 = 10-12; Pos. 7 = 8-12. Puente de Glúteos = 10-12.
- Tests nuevos: rangos por ejercicio, limpieza de pendientes y control por chip. `CACHE_NAME` a `forma-luxx-v39`.


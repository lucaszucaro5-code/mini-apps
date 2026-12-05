# Forma by Luxx v3 — Supabase + Gym Profesional

- **Fecha:** 2026-12-05
- **Talla:** L (cambio estructural)
- **Estado:** aprobado en conversación por Lucas (Director No-Programador)

---

## Sección 1 — Contrato en lenguaje llano (para Lucas)

### Qué va a pasar
1. **Base de datos propia (Supabase)** reemplaza a Google Sheets como destino de sincronización. La app sigue funcionando offline en tu iPhone igual que hoy; la nube nueva guarda plan, entrenamientos, pesajes, fotos y revisiones semanales.
2. **La app va a leer siempre la versión vigente del Sistema Maestro** (hoy v8.0), sin etiquetas fijas de v7.1: cuando el plan cambie de versión, la app lo refleja sola.
3. **Tu rutina oficial queda separada de lo que hacés cada día.** Si un día cambiás algo (menos series por cansancio, un peso más bajo), al día siguiente la app te muestra la estructura oficial de siempre. El cambio puntual queda guardado como historia, no como nueva norma.
4. **La sobrecarga progresiva deja de ser matemática automática.** Los sábados a las 20:00 (y cuando me lo pidas), se analiza tu semana y se proponen sobrecargas; vos las ves en la app y las **aceptás o rechazás** una por una. Recién al aceptar cambia la rutina.
5. **Se elimina Spotify** de la app (no lo usás).
6. **Gym se rediseña** más intuitivo, al estilo de apps de entrenamiento profesionales (flujo de sesión, descansos, progreso).
7. **Muse por Telegram** pasa a ser tu vía rápida: le mandás el peso diario, la cintura ocasional y fotos (progreso, máquinas, comida), y queda todo conectado con la misma base.
8. **La App de Gemini no participa** (solo Hydrogen/Neon, sin acceso a Supabase).

### Qué queda intacto
- Los datos actuales de tu iPhone (no se pierde nada; las claves de almacenamiento sagradas no se tocan).
- Las planillas de Google Sheets (quedan como histórico; solo lectura durante la migración).
- El plan v7.1 como referencia histórica; la fuente oficial pasa a ser v8.0.
- Las fórmulas de Meals y NEAT que ya funcionan y están testeadas.

### Qué certifica que anda
- Una **verificación automática 1:1**: cada registro migrado (pesajes desde el 21/09/2026 y la rutina completa) se compara contra la planilla v8.0; si no coincide al 100%, no se cambia el sync de la app.
- La suite `verify.ps1` en verde + **auditoría ciega independiente** (`@reviewer`) + prueba visual en tu iPhone.

---

## Sección 2 — Técnica (para IAs)

### Requisitos de hierro (Antigravity, 2026-12-05)
1. **RLS obligatorio:** todas las tablas con `enable row level security` y política `auth.uid() = user_id` para lectura/escritura. Buckets de Storage privados con RLS.
2. **Cero secretos en GitHub Pages:** en la PWA solo Project URL + anon/publishable key + login del usuario. `sb_secret_` y contraseña de DB viven en `.secrets.json` (gitignored, ACL NTFS restringida) para scripts locales de migración/análisis/puente Muse.
3. **Migración verificada sin tocar Sheets:** importar historial real desde `21/09/2026` y rutina v8.0; compuerta 1:1 contra `Sistema Maestro v8.0` (no v7.1; v7.1 queda como histórico); recién después se cambia el sync de la app.
4. **Esquema documentado:** `supabase/schema.sql` versionado, `docs/SUPABASE.md` con mapa lectura/escritura por tabla, entrada en `BITACORA.md`, y `SOUL.md` de Muse actualizado.

### Invariantes de la app (intocables)
- Claves `localStorage` sagradas (lista en `AGENTS.md`) sin renombrar ni romper.
- `DEFAULT_SYNC_URL = ''`, `SEED_PESAJES = []`, cero datos personales hardcodeados.
- `CACHE_NAME` bump obligatorio ante cambios de assets precacheados.
- Rutas `/neat/` y `/gym/` preservadas.

### Esquema lógico (3 capas)
- **Plan:** `plan_versions` (constantes + metas), `routine_days`, `routine_exercises` (estructura oficial).
- **Sesión:** `sessions`, `session_sets` (lo real, con cambios puntuales).
- **Revisión:** `weekly_reviews`, `review_changes` (propuestas aceptar/rechazar).
- **Diario:** `body_logs` (peso/cintura/GC/pasos), `neat_logs`, `meal_extras`, `progress_photos` (+ bucket Storage `progress-photos`).

### Fuentes de migración
- `migration/input/v8_pesajes.json` — bitácora diaria (21/09/2026 → 05/12/2026).
- `migration/input/v8_rutina.json` — rutina 4 días v8.0 + Bloque 0.
- `migration/input/v8_alimentacion.json` — presupuesto y equivalencias.
- `migration/input/v71_pesajes.json` — solo para verificación de continuidad.

### Flujo semanal
- Automation sábado 20:00 ARG (OpenCode) + manual ("revisá la semana").
- Análisis con `V4.1 Flash` por defecto; `V4 Pro max` solo bajo pedido de Lucas.
- Resultado → `weekly_reviews`/`review_changes` → Lucas acepta/rechaza en la app → al aceptar, actualiza `routine_exercises` y crea nueva versión de plan si corresponde.

### Cierre
`verify.ps1` extendido (migración 1:1, sin v7.1 fijo, Spotify ausente) → Auditoría Ciega `@reviewer` → prueba iPhone → `[VERIFICADO + AUDITORÍA CIEGA]`.

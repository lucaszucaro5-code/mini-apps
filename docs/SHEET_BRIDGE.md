# Puente Google Sheet v8.0 ↔ Supabase (Apps Script)

Este puente hace que lo que Gemini escribe en el **Sistema Maestro v8.0** llegue a Forma, y que Gemini vea tus sesiones reales para auditar. No llama a ninguna IA ni gasta tokens: solo copia datos.

## Qué lee y qué escribe

| Pestaña | Quién escribe | Qué hace el puente |
|---|---|---|
| `Pesajes, Medidas y Proyección` | Gemini / Lucas | Lee peso, cintura, %GC, pasos y notas → `body_logs` de Supabase. |
| `Auditorías` (nueva) | Gemini | Lee el análisis y los cambios propuestos → `weekly_reviews` / `review_changes` (la app los muestra para aceptar/rechazar). |
| `Forma Sesiones` (nueva) | Puente | Escribe las sesiones reales de Supabase (series, reps, pesos, RIR) para que Gemini las lea. |
| `Forma Estado` (nueva) | Puente | Escribe la rutina actual y el último peso real por ejercicio. |
| `Forma Log` (nueva) | Puente | Último resultado de la sincronización. |

Las pestañas `Forma Sesiones`, `Forma Estado` y `Forma Log` son de solo lectura: no las edites. La pestaña `Auditorías` es la única que Gemini debe escribir.

## Instalación (una sola vez)

1. Abrí el Sheet **Sistema Maestro v8.0**.
2. **Extensiones → Apps Script**.
3. Borrá el contenido de `Code.gs` y pegá `scripts/forma_sheet_bridge.gs`.
4. En el engranaje **Configuración del proyecto**, marcá “Mostrar el archivo de manifiesto `appsscript.json`” y reemplazá su contenido por `scripts/forma_sheet_bridge.appsscript.json`.
5. Guardá.
6. En el editor, elegí la función **`configurar`** y ejecutá. Google te va a pedir autorización; aceptá.
   - **Supabase URL:** `https://eklxzvtujvisvjtblohf.supabase.co`
   - **Supabase secret:** el valor `supabase_secret` de `C:\dev\apps\mini-apps\.secrets.json` (no lo compartas ni lo pegues en el chat).
   - **Email o User ID:** el email de Forma (el `supabase_app_email` del mismo archivo) o tu User ID de Supabase en formato UUID. Si usás el User ID no hace falta consultar la API de usuarios.
7. Ejecutá **`probarConexion`**. Tiene que decir “Conexión OK”.
8. Ejecutá **`instalarTrigger`**. Deja la sincronización cada 10 minutos.
9. Cerrá y volvé a abrir el Sheet: arriba aparece el menú **Forma**.

## Uso diario

- **Peso/medidas:** Lucas se lo dice a Gemini como siempre. Gemini lo escribe en `Pesajes`; el puente lo sube a Supabase y la app lo muestra en Home.
- **Sesiones:** Forma las guarda en Supabase; el puente las escribe en `Forma Sesiones` para que Gemini las lea.
- **Auditoría on demand:** Lucas le pide a Gemini que audite. Gemini lee `Forma Sesiones` + `Forma Estado` y escribe el análisis y los cambios en `Auditorías`.
- **La app:** en Gym → Auditoría → **“Buscar auditoría de Gemini”**. Aparece el análisis y los cambios con Aceptar/Rechazar.
- **Forzar sync:** menú **Forma → Sincronizar ahora**.

## Formato de la pestaña `Auditorías`

Encabezados (los crea el puente):

`Fecha | Semana | Análisis | Día | Ejercicio | Campo | Desde | Hasta | Motivo`

- **Fecha:** `yyyy-mm-dd`.
- **Semana:** texto, ej. `Semana 12`.
- **Análisis:** el texto de la auditoría; alcanza con escribirlo en la primera fila del bloque.
- **Día:** `Torso A`, `Pierna A`, `Torso B`, `Pierna B` (o `torso_a`, etc.).
- **Ejercicio:** el nombre exacto que figura en `Forma Estado`.
- **Campo:** `peso`, `series`, `reps_min`, `reps_max` o `notas`.
- **Desde / Hasta:** valores; para peso `40`, para series `4`, para reps `5`/`12`.
- **Motivo:** por qué Gemini lo propone.

Para una auditoría sin cambios, dejá `Fecha`, `Semana` y `Análisis` y nada más. Para varios cambios, una fila por cambio; si querés, repetí Fecha/Semana o dejalas en blanco (el puente arrastra la última).

### Pedido sugerido para Gemini

> “Leé las pestañas **Forma Sesiones** y **Forma Estado** del Sheet Sistema Maestro v8.0. Auditá mis últimos entrenamientos y escribí el análisis y los cambios propuestos en la pestaña **Auditorías**, con las columnas Fecha, Semana, Análisis, Día, Ejercicio, Campo, Desde, Hasta y Motivo. Campo puede ser peso, series, reps_min, reps_max o notas. No cambies las otras pestañas.”

## Seguridad

- El Sheet v8.0 debe quedar **privado** (sin “cualquiera con el enlace”). Gemini entra con la cuenta de Lucas.
- La `supabase_secret` vive en **Propiedades del script**, no en la hoja.
- El script no expone endpoints públicos ni usa tokens de IA.
- El trigger corre en Google; no depende de que la PC esté prendida.

## Notas

- La pestaña original `Rutina Gym, Postura y Cardio` queda como histórica. La rutina vigente para Gemini está en `Forma Estado`.
- El puente sincroniza los últimos 45 días de pesajes y los últimos 28 días de sesiones.
- Si querés ver errores, mirá `Forma Log` o `Forma → Ver último log`.

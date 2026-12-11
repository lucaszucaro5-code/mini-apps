# Spec — Forma v36 · Limpieza de producto (Home + NEAT)

**Fecha:** 2026-12-11
**Talla:** L (toca datos persistidos, 2 módulos y varios bindings)
**Estado:** en ejecución
**Origen:** pedido de Lucas + propuestas aprobadas (A/B/C/D) del 11/12.
**Orden de Antigravity:** pendiente (D1-D7). Este pase resuelve solo lo que Lucas
marcó como borrado explícito y los arreglos objetivos de accesibilidad. La pantalla de
Ajustes y el tema manual quedan para el pase 2.

## Alcance

### Home
- Quitar la grilla de 4 pilares (`Pesaje hoy`, `NEAT hoy`, `Meals hoy`, `Gym`).
- Quitar el bloque "Respaldo y Forma Cloud" y sus botones CSV/JSON/Sync.
- Dejar: hero (peso + gráfico) → Registro Diario → Historial.
- Estado vacío: "Sin datos" en gris (no verde) y sin barra al 0%.
- Historial: mostrar 40 y "Ver todos" cuando hay más.
- Persistir el selector `14 / Todo`.

### Sync
- El sheet conserva "Sincronizar ahora" y el login; se quita la sección de
  Planillas/Archivos (CSV, JSON, importar) y queda solo "Actualizar caché app".
- El auto-sync al abrir ya existe (`app.js` init → `syncWithSupabase(false)` a los 350 ms
  si hay sesión y red); se verifica, no se reescribe.

### NEAT
- Quitar la barra de presets (los sliders conservan sus valores por defecto).
- Quitar "Cierre del Día" (peso, cintura, nota y botón Guardar).
- Quitar la tarjeta "Registrar / Editar Peso y Cintura" y los KPIs de peso/cintura.
- Quitar la tarjeta "Respaldo y Exportación".
- **Autoguardado:** al sumar o quitar una actividad se escribe el día en `logs` al
  instante (antes solo ocurría al tocar "Guardar día"). No crea registros vacíos:
  si el día queda sin actividades y no tiene peso/cintura/nota, se elimina.

### Global
- Accesibilidad: `role="progressbar"`, filtros como `group` con `aria-pressed`,
  `aria-label` del pill de sync alineado al texto visible, zoom habilitado,
  `meta description`.
- `CACHE_NAME` → `forma-luxx-v36`.

## Fuera de alcance (pase 2)
- Pantalla de Ajustes con engranaje, Apariencia y Conectividad.
- Tema manual (`data-theme`) y colores.
- `gym/index.html`: cronómetro duplicado y partición del archivo.
- Ajuste fino de contraste del azul en Gym (22 casos) y Meals (C4).

## Riesgos
- `neat/app.js` guarda pasos solo al confirmar: el autoguardado reemplaza ese paso y
  debe preservar `weightKg`/`waistCm`/`note` que llegan desde Home o el puente.
- Los tests de integridad resuelven `getElementById` contra el HTML: ningún ID eliminado
  puede quedar referenciado en JS.
- Claves de `localStorage` intactas.

## Verificación
`verify.ps1` PASS, test nuevo de superficie simplificada, revisión visual a 390 px sin
errores de consola, `impeccable detect` sin hallazgos nuevos.

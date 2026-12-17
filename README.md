# Forma by Luxx (Offline-First PWA)

Aplicación unificada personal optimizada para **iPhone (iOS Safari / PWA standalone)** con diseño limpio estilo Apple HIG y funcionamiento **100% offline-first** mediante Service Worker y `localStorage`, desplegada en **GitHub Pages** (`https://lucaszucaro5-code.github.io/mini-apps/`).

Ejecuta el protocolo **Sistema Maestro (versión vigente v9.0 · Split 3+1 V-Shape)** a través de 4 pestañas en barra inferior fija:
1. **Home** — Progreso hacia Hito 1, tendencia SVG, carga de registro diario, historial desde el `21/09/2026`, sincronización con Forma Cloud (Supabase) y descarga CSV/JSON.
2. **Gym** — Tracker v9.0 Split 3+1 V-Shape (Torso A + Abdomen 1 · Pierna Única Corredor · Torso B + Abdomen 2 · Especialización V-Shape) con reloj flotante, descansos automáticos (`2 min` / `90 s`), straps en espalda, Deadbug 2 series, SportClub Δ, peso de trabajo persistente, progresión automática (tope de reps → sube el salto real de la máquina; si no, +1 rep), override manual “Subir la próxima”, auditoría local y puente de importación desde Gemini.
3. **NEAT** - Acumulador diario de pasos por actividad, velocidad promedio editable en calle y cinta (`3,0-7,5 km/h`) con inclinación `2-9%` y física Looney 2019, y MTB física en watts (`12-30 km/h`).
4. **Meals** — Calculadora `Crudo ↔ Cocido` (Modo Papa/Unidad Testigo + biblioteca editable), reemplazos parciales (`Turrón ↔ Avena`, etc. + Matriz oficial), extras de fin de semana con balance de déficit semanal y referencia offline del plan fijo.

Ubicación local oficial: `C:\dev\apps\mini-apps\`

## Estructura del Repositorio

```text
mini-apps/
├── index.html                  # Shell unificada "Forma by Luxx" (Home + Meals + TabBar)
├── styles.css                  # Sistema de diseño Apple HIG Light/Dark
├── app.js                      # Estado local, pre-seed, sync híbrido, calculadoras Home y Meals
├── manifest.json               # Web App Manifest "Forma by Luxx"
├── sw.js                       # Service Worker offline global (forma-luxx-v38)
├── PRODUCT.md                  # Definición duradera del producto
├── DESIGN.md                   # Especificación visual y tokens
├── .impeccable/design.json     # Tokens estructurados
├── icons/                      # Íconos PNG (180/192/512) y SVG de Forma by Luxx
├── neat/                       # Módulo NEAT (embebido en tab NEAT + accesible en /neat/)
├── gym/                        # Gym Tracker (progresión, auditoría, import Gemini)
├── scripts/forma_sheet_bridge.gs # Puente Google Sheet ↔ Supabase (Apps Script)
├── docs/SHEET_BRIDGE.md        # Setup del puente del Sheet
└── docs/archive/               # Respaldo histórico
```

## URLs en Producción (GitHub Pages)

- App Principal (**Forma by Luxx**): `https://lucaszucaro5-code.github.io/mini-apps/`
- Acceso directo módulo **Gym**: `https://lucaszucaro5-code.github.io/mini-apps/gym/`
- Acceso directo módulo **NEAT**: `https://lucaszucaro5-code.github.io/mini-apps/neat/`

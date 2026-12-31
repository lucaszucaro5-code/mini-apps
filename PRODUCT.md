# Product — Forma by Luxx

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML/CSS/JS modular PWA (GitHub Pages, 100% offline-first vía Service Worker y `localStorage`, con sincronización autenticada a Supabase con Row Level Security).

## Users

- **Usuario principal:** Lucas (Argentina — `GMT-3`), en ejecución diaria de su plan propio de recomposición corporal (**Protocolo Sistema Maestro v9.0 vigente (Split 3+1 V-Shape)**), con objetivos de peso, cintura y grasa definidos en su plan privado.
- **Contexto de uso:** Smartphone iPhone (iOS Safari instalado en pantalla de inicio como PWA standalone), en cocina (balanza en mano pesando alimentos crudos/cocidos), gimnasio (SportClub con conectividad variable), calle/cinta/bici y escritorio.

## Product Purpose

Centralizar en una sola aplicación móvil offline-first los cuatro pilares diarios de ejecución física y nutricional de Lucas (**Home**, **Gym**, **NEAT** y **Meals**), reemplazando múltiples planillas y calculadoras sueltas sin depender de conexión a internet para operar en el día a día.

## Positioning

A diferencia de apps genéricas de fitness o contadores de calorías pensados para armar dietas variables desde cero, **Forma by Luxx** está diseñada para un protocolo estricto y repetitivo donde el valor diario real está en calibrar gramos en cocina (`Crudo ↔ Cocido` con unidad testigo), calcular descuentos parciales exactos (`Turrón ↔ Avena`), registrar NEAT físico real y entrenar con incrementos reales del gimnasio local, con respaldo automático a Forma Cloud (Supabase) cuando vuelve la conexión.

## Operating Context

- **Plan activo subyacente:** `Sistema Maestro v9.0` (desde `2026-12-17` · Ancla Semana 1: `2026-09-21` · Presupuesto diario: `2.316 kcal | 156,4 g P | 288 g C | ~65 g G | 36 g Fibra`).
- **Offline-first obligatorio:** Toda carga, cálculo, cronómetro, lectura histórica y edición funciona con internet apagado; internet solo se utiliza para sincronizar con Forma Cloud (Supabase) o buscar actualizaciones de la app.
- **Respaldo blindado:** Bitácora local en `localStorage` compatible con las claves existentes (`sm_neat_v7_2_logs`, `sm_neat_v7_1_state`, `sm_gym_*`), cola de sincronización pendiente hacia Forma Cloud (`body_logs`, `sessions`) y exportación directa en JSON.

## Capabilities and Constraints

- **Barra de navegación inferior fija (4 secciones):** `Home` · `Gym` · `NEAT` · `Meals`.
- **`Home`:** Estado general del día y avance al Hito 1, promedio móvil de 7 días, gráfico de tendencia de peso, carga/edición rápida de peso/cintura/GC%/pasos, historial paginado (15 + "Ver todos") y acceso a Ajustes desde el engranaje.
- **`Ajustes` (pantalla completa):** Cuenta y conectividad de Forma Cloud (login único por dispositivo, sync automática al abrir, estado y último sync), **Apariencia** (tema Automático/Claro/Oscuro y 4 colores de acento que se aplican a Home, Gym y NEAT), Datos (exportación única en JSON y actualización de caché) y Acerca de (versión, plan activo y modo offline).
- **`Gym`:** Tracker Split 3+1 V-Shape (v9.0) con panel fijo superior único (cronómetro global + progreso + descanso integrado + pestañas de sesión; sin barra flotante inferior), **Sesión anterior** destacada (incluye sesiones de la misma semana), etiqueta **Mala técnica** en todos los ejercicios (excluyente con **Técnica limpia**), catálogo limpio sin mezclar aparatos, auditoría local con tope real de reps y puente de importación `FORMA_IMPORT_V1`.
- **`NEAT`:** Simulador y acumulador diario por actividad (calle con velocidad editable `3,0-7,5 km/h`, cinta con velocidad `3,0-7,5 km/h` e inclinación `2-9%` bajo física Looney et al. 2019, bicicleta MTB con física en watts `12-30 km/h`, pasos extra), con **autoguardado** del día, peso de referencia tomado de los pesajes de Home y borrado seguro que conserva las medidas.
- **`Meals`:** Calculadora `Crudo ↔ Cocido` con Modo Papa/Unidad Testigo + factores editables, reemplazos parciales/equivalencias (`Turrón ↔ Avena` y matriz oficial), sumador de extras de fin de semana con impacto semanal y referencia offline del menú diario.
- **Compatibilidad de rutas:** Mantener accesibles `/neat/` y `/gym/` para marcadores previos de iOS Safari.

## Brand Commitments

- **Nombre visible de la app:** `Forma by Luxx` (`Forma` = verse en forma; `Luxx` = apodo/marca personal de Lucas).
- **Motor / Plan subyacente:** Referenciado discretamente como `Plan activo: Sistema Maestro v9.0`, separando claramente el nombre de la aplicación del protocolo nutricional/deportivo.
- **Identidad visual:** Estética nativa Apple iOS / HIG, sobria, tipografía SF Pro con números tabulares, contraste limpio en modo claro y oscuro, cero estética genérica de plantilla IA.

## Evidence on Hand

- Planilla fuente `Sistema Maestro v9.0` (histórico: `v8.0`, `v7.1`), con historial real de pesajes y medidas desde `2026-09-21`.
  - `Alimentación y Equivalencias`: Presupuesto congelado `2.316 kcal`, bloques horarios y matriz de equivalencias isocalóricas.
  - `Rutina Gym, Postura y Cardio`: Split 3+1 V-Shape (v9.0): Lunes Torso A + Abdomen 1 · Martes Pierna Completa (planilla: Pierna Única Corredor) · Jueves Torso B + Abdomen 2 · Viernes/Sábado Especialización V-Shape.
- Puente histórico Google Apps Script archivado en `C:\dev\apps\mini-apps\docs\archive\apps_script_sync.gs` (en desuso; reemplazado por Supabase).
- Módulos existentes `C:\dev\apps\mini-apps\neat\` (v7.2) y `C:\dev\apps\mini-apps\gym\` (migrado a v9.0).

## Product Principles

1. **Cero fricción con balanza o barra en mano:** Respuestas directas en gramos, repeticiones o pasos con 1 o 2 toques, sin menús profundos ni flujos burocráticos.
2. **Offline absoluto, sincronización paciente:** Ninguna acción del usuario espera a la red; la nube recibe actualizaciones en segundo plano cuando hay señal.
3. **Números auditables y sin cajas negras:** Toda fórmula (factores crudo/cocido, descuentos de avena, watts MTB, déficit semanal) muestra su cuenta real.
4. **Respaldo en múltiples capas:** Ningún dato histórico vive en un solo lugar (dispositivo + Forma Cloud + descarga CSV/JSON en 1 toque).

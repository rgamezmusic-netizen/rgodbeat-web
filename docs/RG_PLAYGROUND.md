# RG Playground — Arquitectura y Guía Modular

## 1. Propósito
RG Playground es el módulo de entretenimiento interactivo dentro de RGodBeat. Está diseñado para convivir con **La Plaza (Rooms)** y **The Park** sin duplicar infraestructura, sin añadir servicios de pago y sin interferir con el ranking competitivo TOP 23 ni con RG Coins.

## 2. Mapa de módulos

- **Núcleo y contratos** (`lib/playground/`):
  - `types.ts`: tipos del catálogo, categorías, modelo de puntuación de entretenimiento y contratos base para futuros juegos (`DailyPuzzleSessionContract`, `RhythmRoundContract`).
  - `catalog.ts`: registro centralizado de juegos (`PLAYGROUND_CATEGORIES` y `PLAYGROUND_GAMES`) y helpers de consulta.
  - `scores.ts`: persistencia local (`localStorage`, clave `rg_playground_scores_v1`) para récords personales de entretenimiento.
  - `games/snake/engine.ts`: motor puro de Snake (constantes, velocidad progresiva, dirección 360°, colisiones, respawn seguro y evaluación de fin de partida).
- **Componentes reutilizables** (`components/playground/`):
  - `GameShell.tsx`: contenedor responsive común con cabecera y navegación de vuelta a Playground y Rooms.
  - `GameCard.tsx`: tarjeta del catálogo con estado (`Disponible` / `Próximamente`), dificultad y récord personal.
  - `PlaygroundCatalogClient.tsx`: vista principal del hub separada por categorías (`ARCADE & RELAX` y `MUSIC GAMES`).
  - `SnakePlaygroundClient.tsx`: envoltorio aislado para jugar RG Snake en modo individual dentro de `/playground/snake`.
- **Juego Snake** (`components/rooms/minigames/RgSnakeArena.tsx`):
  - Reutilizado en dos modos: `mode="room"` (multijugador en vivo dentro de Rooms con Supabase Realtime) y `mode="solo"` (juego instantáneo en RG Playground sin canales Realtime).
- **Rutas Next.js App Router**:
  - `/playground` (`app/playground/page.tsx`): catálogo de RG Playground (soporta `?from=rooms` para regreso directo).
  - `/playground/snake` (`app/playground/snake/page.tsx`): juego RG Snake individual.
  - `/playground/daily-puzzle` (`app/playground/daily-puzzle/page.tsx`): palabra musical diaria de 5 letras en 6 intentos.
  - `/playground/rhythm` (`app/playground/rhythm/page.tsx`): juego de oído y precisión rítmica con 4 pads Web Audio.

## 3. Cómo registrar un juego nuevo
1. Crea la lógica pura en `lib/playground/games/<slug>/` y el componente de UI aislado en `components/playground/`.
2. Crea la ruta `app/playground/<slug>/page.tsx` usando `Navbar` + `GameShell`.
3. Registra o activa la entrada en `PLAYGROUND_GAMES` dentro de `lib/playground/catalog.ts` con `status: 'available'` y `route: '/playground/<slug>'`.

## 4. Cómo activar o desactivar un juego
En `lib/playground/catalog.ts`, cambia el campo `status` de la entrada:
- `'available'`: visible y jugable (requiere `route` válido).
- `'coming_soon'`: visible en el catálogo como no disponible (`Próximamente`, sin enlace ni interacción falsa).
- `'hidden'`: oculto del catálogo público.

## 5. Integración con Rooms
- Dentro de `components/rooms/RgRoomsClient.tsx` se conserva intacto el botón directo **Snake** (multijugador en sala con banner de invitación) y se añade un enlace discreto **Playground** (`/playground?from=rooms`).
- Al llegar desde Rooms, `/playground` muestra el botón **Volver a mi Room**.
- No se alteró la creación de Rooms, matchmaking, capacidades 3/6, chat, voz, pantalla compartida ni la limpieza automática de 48 h.

## 6. Modelo de puntuación y aislamiento competitivo
Distinción explícita de conceptos:
- **Puntuación de una partida**: puntos obtenidos en una ronda individual de entretenimiento.
- **Récord personal**: máximo histórico guardado localmente en el dispositivo (`localStorage` → `rg_playground_scores_v1`).
- **Récord global**: **NO IMPLEMENTADO** en esta fase (requiere validación server-side verificable antes de existir).
- **Puntuación de entretenimiento**: exclusiva de RG Playground; nunca otorga RG Coins ni modifica temporadas.
- **Ranking competitivo de artistas (TOP 23)**: completamente separado e intacto.

> Nota de auditoría: el endpoint preexistente `POST /api/rooms/snake` (usado únicamente en modo multijugador dentro de Rooms) se conservó intacto sin modificarlo. El modo standalone de RG Playground (`mode="solo"`) **no llama** a `/api/rooms/snake` ni toca `rg_coin_ledger`.

## 7. Estado actual
- **Implementado (6 juegos activos, costo \$0, sin dependencias externas)**:
  - **RG Snake** (`/playground/snake` y multijugador en Rooms): arena 360°, pausa en solo, velocidad progresiva y récord local.
  - **RG Daily Puzzle** (`/playground/daily-puzzle`): palabra musical diaria de 5 letras en 6 intentos con pista musical visual, ejemplo en 2 segundos y cuadrícula compartible sin spoilers.
  - **RG Rhythm** (`/playground/rhythm`): 4 pads MPC sintetizados con Web Audio API, dificultad progresiva en BPM y 3 vidas.
  - **RG Pitch** (`/playground/pitch`): entrenamiento de oído (más aguda vs más grave) con progresión hasta micro-afinación en cents.
  - **RG Frequency** (`/playground/frequency`): entrenamiento de EQ con comparación A/B (Original vs Con EQ) en 5 bandas.
  - **RG Harmony** (`/playground/harmony`): reconocimiento de acordes (Mayor, Menor, Maj7, Sus4) con teclado visual.
  - Catálogo visual minimalista RG Playground (`/playground`), integración con Rooms y Navbar.

# CodeSync AI

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Yjs CRDT](https://img.shields.io/badge/Realtime-Yjs%20CRDT-blue)](https://yjs.dev/)
[![WebRTC](https://img.shields.io/badge/Media-WebRTC%20P2P-FF6F00?logo=webrtc&logoColor=white)](https://webrtc.org/)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Gemini AI](https://img.shields.io/badge/AI-Gemini%20Structured%20Outputs-8E75B2)](https://ai.google.dev/)

Plataforma de entrevistas técnicas colaborativas en tiempo real con edición libre de conflictos (**Yjs CRDT + Monaco Editor**), videollamada y pantalla compartida **WebRTC P2P**, protección **anti-pegado externo** con alertas de supervisión, chat en vivo sobre **Socket.io + Redis Pub/Sub**, persistencia en **PostgreSQL/Prisma** y evaluación técnica automatizada mediante **Google Gemini (`@google/genai`)** con **Structured Outputs**. Solo disponible para **GOOGLE CHROME**.

## Live Demo & Video Walkthrough

- [🔗 Ver Demo en Vivo](https://code-sync-ai-eight.vercel.app/)
- [🎥 Ver Video Demo](https://youtu.be/tu-video)

---

## Funcionalidades

- **Editor Colaborativo sin Conflictos (CRDT):** Monaco Editor integrado con `yjs` + `y-monaco` en 5 lenguajes (`JavaScript`, `TypeScript`, `Python`, `Java`, `C++`), con sincronización instantánea y cambio de lenguaje compartido en vivo.
- **Presencia Multi-Cursor & Chat en Tiempo Real:** Cursores remotos con nombre y color por usuario vía `y-protocols/awareness`, lista de participantes conectados y chat en vivo sobre Socket.io + `@socket.io/redis-adapter`.
- **Tipos de Entrevista Configurables:** Al crear una sala se selecciona el modo de entrevista:
  - `CODE_ONLY` (_Solo Código_): foco total en editor colaborativo y chat.
  - `LIVE_VIDEO` (_Entrevista con Cámara_): videollamada P2P integrada con controles de cámara, micrófono y compartir pantalla.
  - `PROCTORED_SCREEN` (_Entrevista Supervisada con Pantalla_): requiere compartir pantalla completa/ventana con vista ampliable y registro de alertas si se detiene la transmisión.
- **Videollamada y Pantalla Compartida (WebRTC P2P):** Señalización (`webrtc-offer`, `webrtc-answer`, `webrtc-ice-candidate` y `media-state-change`) sobre Socket.io con `RTCPeerConnection` y vista ampliable para revisar pantalla compartida.
- **Protección Anti-Pegado Externo y Supervisión:** En el rol `CANDIDATE`, el editor intercepta eventos `copy`/`cut`/`paste`/`drop` en fase de captura: permite únicamente código copiado dentro de la misma sesión del editor y bloquea pegados externos o _drag-and-drop_, notificando al candidato y emitiendo `proctor-alert` (`EXTERNAL_PASTE_ATTEMPT`) en tiempo real al panel de chat. El rol `INTERVIEWER` conserva permisos completos.
- **Autenticación JWT y RBAC:** Registro, login y protección de rutas/sockets con `bcryptjs`, JWT y roles diferenciados (`INTERVIEWER` / `CANDIDATE`), `helmet`, CORS estricto, validación Zod `.strict()` y `express-rate-limit`.
- **Auto-Save y Evaluación Automatizada con Gemini AI:** Snapshots en PostgreSQL cada 10s (debounce) más _flush_ CRDT inmediato al finalizar; evaluación con `@google/genai` usando JSON Schema (`responseSchema`) para entregar puntaje `0-100`, complejidad temporal/espacial Big-O, fortalezas, bugs y resumen ejecutivo.

---

## Arquitectura y Decisiones Técnicas

```mermaid
flowchart TB
  subgraph Client["Frontend (React + Vite + Tailwind)"]
    UI["Auth / Dashboard / RoomPage + Anti-Paste Guard"]
    Monaco["Monaco Editor + y-monaco"]
    WebRTC["useWebRTC (RTCPeerConnection P2P)"]
    YClient["Y.Doc + Awareness + Socket.io Client"]
    Monaco <--> YClient
  end

  subgraph Server["Backend (Node.js + Express + Socket.io)"]
    API["REST API (Auth JWT / Rooms / Evaluate)"]
    Security["Helmet + CORS estricto + Rate Limiting + Zod"]
    Signal["WebRTC Signaling & Proctor Alerts"]
    YRoom["YjsRoomManager (CRDT + Debounce 10s + Flush)"]
    AI["AiEvaluatorService (@google/genai JSON Schema)"]
    API --> Security
    API --> YRoom
    API --> AI
  end

  subgraph Data["Infraestructura & Persistencia"]
    Redis[("Redis 7 (Pub/Sub Adapter)")]
    PG[("PostgreSQL 16 (Prisma ORM)")]
    Gemini["Google Gemini API"]
  end

  UI -->|"HTTPS REST + JWT"| API
  YClient <-->|"WebSockets (Yjs + Chat + Presence + WebRTC Signaling)"| Signal
  Signal <--> YRoom
  YRoom <-->|"Pub/Sub Multi-instancia"| Redis
  YRoom -->|"SessionSnapshot"| PG
  API -->|"User / Room / AiEvaluation"| PG
  AI -->|"Structured Outputs (25s AbortController)"| Gemini
  WebRTC <-.->|"Audio / Video / Screen P2P (STUN)"| WebRTC
```

### Decisiones clave de diseño

1. **Contratos compartidos en frontera (`@codesync/shared`)**: Todos los DTOs, eventos de Socket.io/WebRTC y esquemas Zod estrictos (`.strict()`) viven en un único paquete consumido por `client` y `server`.
2. **Edición colaborativa CRDT sin bloqueos (`Yjs` + `y-monaco`)**: `Y.Doc` converge ediciones concurrentes, sincroniza cursores con `Awareness` y escala horizontalmente mediante `@socket.io/redis-adapter`.
3. **Auto-save inteligente + Flush transaccional antes de evaluar**: Los cambios se persisten en `SessionSnapshot` con debounce de 10 segundos y control de concurrencia (`isSaving` / `pendingSave`). Al pulsar **Finalizar y Evaluar**, `POST /api/rooms/:slug/evaluate` fuerza un _flush_ inmediato del `Y.Doc` vivo antes de invocar a Gemini.
4. **Evaluación determinista con IA (`@google/genai`)**: Uso de `responseMimeType: "application/json"` y `responseSchema` junto con timeout por `AbortController` (25s) y validación final con Zod (`codeEvaluationResultSchema`).
5. **Seguridad y despliegue**: RBAC (`INTERVIEWER` / `CANDIDATE`), JWT en REST y handshake WebSocket, `helmet`, `express-rate-limit` y aislamiento estricto de `GEMINI_API_KEY` en el servidor.

---

## Guía de Build e Instalación Local

### Requisitos

- **Node.js** `>= 20` (probado con Node 22 / 25)
- **Docker** y **Docker Compose**

### Opción A: Desarrollo local (Hot Reload)

1. Copia el archivo de variables de entorno en la raíz y completa tus credenciales (al menos `JWT_SECRET` y opcionalmente `GEMINI_API_KEY`):
   ```bash
   cp .env.example .env
   ```
2. Instala las dependencias de todo el monorepo:
   ```bash
   npm install
   ```
3. Levanta PostgreSQL 16 y Redis 7 para desarrollo:
   ```bash
   docker compose up -d postgres redis
   ```
4. Aplica las migraciones de Prisma:
   ```bash
   npm run prisma:migrate
   ```
5. Inicia servidor y cliente en terminales separadas:
   ```bash
   npm run dev:server
   npm run dev:client
   ```
   - Cliente Vite: `http://localhost:5173` (con proxy automático hacia `/api` y `/socket.io`).
   - API / WebSocket Server: `http://localhost:4000`.

### Opción B: Stack completo con Docker (`docker compose up --build`)

1. Asegúrate de tener `.env` en la raíz (copiado desde `.env.example`).
2. Construye y levanta `postgres`, `redis`, `server` (ejecuta `prisma migrate deploy` automáticamente al iniciar) y `client` (Nginx con fallback SPA y proxy):
   ```bash
   docker compose up --build
   ```
3. Accede a la aplicación completa en `http://localhost:8080`.

---

## Scripts de Calidad y Verificación

```bash
npm run typecheck     # Compila @codesync/shared y valida TS estricto en todo el monorepo
npm run lint          # ESLint (cero any explícitos/implícitos + reglas React Hooks)
npm run format:check  # Verifica formato Prettier
npm test              # Pruebas de integración Vitest + Supertest (con mock de Prisma y Gemini)
npm run build         # Build de producción de shared, server y client
```

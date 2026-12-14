# CodeSync AI

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Yjs CRDT](https://img.shields.io/badge/Realtime-Yjs%20CRDT-blue)](https://yjs.dev/)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Gemini AI](https://img.shields.io/badge/AI-Gemini%20Structured%20Outputs-8E75B2)](https://ai.google.dev/)

Plataforma de entrevistas técnicas colaborativas en tiempo real con edición libre de conflictos (**Yjs CRDT + Monaco Editor**), presencia multi-cursor (**Awareness**), chat en vivo sobre **Socket.io + Redis Pub/Sub**, persistencia en **PostgreSQL/Prisma** y evaluación automatizada mediante **Google Gemini (`@google/genai`)** con **Structured Outputs**.

## Live Demo & Video Walkthrough

- [🔗 Ver Demo en Vivo](https://tu-app.vercel.app)
- [🎥 Ver Video Demo](https://youtu.be/tu-video)

---

## Arquitectura y Decisiones Técnicas

```mermaid
flowchart TB
  subgraph Client["Frontend (React + Vite + Tailwind)"]
    UI["Auth / Dashboard / RoomPage"]
    Monaco["Monaco Editor + y-monaco"]
    YClient["Y.Doc + Awareness + Socket.io Client"]
    Monaco <--> YClient
  end

  subgraph Server["Backend (Node.js + Express + Socket.io)"]
    API["REST API (Auth JWT / Rooms / Evaluate)"]
    Security["Helmet + CORS estricto + Rate Limiting + Zod"]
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
  YClient <-->|"WebSockets (Yjs + Chat + Presence)"| YRoom
  YRoom <-->|"Pub/Sub Multi-instancia"| Redis
  YRoom -->|"SessionSnapshot"| PG
  API -->|"User / Room / AiEvaluation"| PG
  AI -->|"Structured Outputs (25s AbortController)"| Gemini
```

### Decisiones clave de diseño

1. **Contratos compartidos en frontera (`@codesync/shared`)**: Todos los DTOs, eventos de Socket.io y esquemas Zod estrictos (`.strict()`) viven en un único paquete consumido por `client` y `server`, evitando desincronización entre frontend y backend.
2. **Edición colaborativa CRDT sin bloqueos (`Yjs` + `y-monaco`)**: En lugar de parches manuales propensos a condiciones de carrera, el estado del editor converge matemáticamente con `Y.Doc`, sincroniza cursores con `Awareness` y escala horizontalmente mediante `@socket.io/redis-adapter`.
3. **Auto-save inteligente + Flush transaccional antes de evaluar**: Los cambios se persisten en `SessionSnapshot` con debounce de 10 segundos y control de concurrencia (`isSaving` / `pendingSave`). Al pulsar **Finalizar y Evaluar**, `POST /api/rooms/:slug/evaluate` fuerza un _flush_ inmediato del `Y.Doc` vivo antes de invocar a Gemini para evaluar exactamente el último carácter escrito.
4. **Evaluación determinista con IA (`@google/genai`)**: Uso de `responseMimeType: "application/json"` y `responseSchema` junto con timeout por `AbortController` (25s) y validación final con Zod (`codeEvaluationResultSchema`) antes de almacenar en `AiEvaluation`.
5. **Seguridad y despliegue**: RBAC (`INTERVIEWER` / `CANDIDATE`), contraseñas con `bcryptjs`, JWT en REST y handshake WebSocket, `helmet`, `express-rate-limit` en autenticación y evaluación, y aislamiento estricto de `GEMINI_API_KEY` en el servidor.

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
3. Levanta únicamente PostgreSQL 16 y Redis 7 para desarrollo:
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

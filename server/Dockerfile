FROM node:22-alpine AS builder

RUN apk add --no-cache openssl

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --ignore-scripts

COPY packages/shared ./packages/shared
COPY server ./server

RUN npm run build -w @codesync/shared \
  && npx prisma generate --schema=server/prisma/schema.prisma \
  && npm run build -w server

FROM node:22-alpine AS runner

RUN apk add --no-cache openssl \
  && npm install -g prisma@6.19.3

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --omit=dev --ignore-scripts

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/prisma ./server/prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

EXPOSE 4000

CMD ["sh", "-c", "prisma migrate deploy --schema=server/prisma/schema.prisma && node server/dist/index.js"]

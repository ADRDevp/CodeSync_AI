FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY client/package.json ./client/
COPY server/package.json ./server/

RUN npm ci --ignore-scripts

COPY packages/shared ./packages/shared
COPY client ./client

ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build -w @codesync/shared && npm run build -w client

FROM nginx:1.27-alpine AS runner

COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/client/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

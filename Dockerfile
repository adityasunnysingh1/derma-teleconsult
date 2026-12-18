# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @derma/api db:generate
RUN pnpm --filter @derma/api build

FROM node:22-alpine
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV STORAGE_LOCAL_DIR=/app/.data/uploads
RUN corepack enable
WORKDIR /app
COPY --from=build /app /app
CMD ["sh", "-c", "pnpm --filter @derma/api db:deploy && pnpm --filter @derma/api db:seed && node apps/api/dist/main.js"]
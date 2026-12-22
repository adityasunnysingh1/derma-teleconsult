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
# Boot contract: DATABASE_URL / DATABASE_URL_UNPOOLED plus the env validated in
# apps/api/src/config/env.validation.ts. ADMIN_SEED_PASSWORD (>=10 chars, not the dev
# default) is needed only until the admin exists; db:seed is idempotent and skips after.
# In production set STORAGE_DRIVER=s3 with bucket+keys: STORAGE_LOCAL_DIR points at the
# container filesystem, which is NOT durable across restarts.
CMD ["sh", "-c", "pnpm --filter @derma/api db:deploy && pnpm --filter @derma/api db:seed && node apps/api/dist/main.js"]
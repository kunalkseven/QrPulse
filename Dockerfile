# QrPulse Backend Production Dockerfile (Express API + Inline BullMQ Worker)
# Builds @qrpulse/shared, @qrpulse/worker, and @qrpulse/api as a hardened non-root image.

FROM node:22-alpine AS base
WORKDIR /app

# 1. Production-only workspace dependencies
FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/worker/package.json ./apps/worker/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev \
      --workspace=@qrpulse/shared \
      --workspace=@qrpulse/worker \
      --workspace=@qrpulse/api \
    && npm cache clean --force

# 2. Full build stage (TypeScript compile)
FROM base AS build
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/worker/package.json ./apps/worker/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci \
      --include-workspace-root \
      --workspace=@qrpulse/shared \
      --workspace=@qrpulse/worker \
      --workspace=@qrpulse/api

COPY packages/shared ./packages/shared
COPY apps/worker ./apps/worker
COPY apps/api ./apps/api
RUN npm run build:backend

# 3. Minimal hardened runtime image
FROM node:22-alpine AS runtime
RUN addgroup -g 1001 -S nodejs \
    && adduser -S qrpulse -u 1001 -G nodejs

WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    RUN_WORKER_INLINE=true

COPY --from=deps --chown=qrpulse:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=qrpulse:nodejs /app/package.json ./package.json
COPY --from=build --chown=qrpulse:nodejs /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=qrpulse:nodejs /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=qrpulse:nodejs /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build --chown=qrpulse:nodejs /app/apps/worker/dist ./apps/worker/dist
COPY --from=build --chown=qrpulse:nodejs /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=qrpulse:nodejs /app/apps/api/dist ./apps/api/dist

USER qrpulse
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD ["node", "-e", "const port = process.env.PORT || 4000; fetch(`http://127.0.0.1:${port}/health`).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"]

CMD ["node", "apps/api/dist/server.js"]

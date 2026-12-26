# syntax=docker/dockerfile:1

FROM node:20.19-alpine AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@8.15.4 --activate

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json ./
COPY apps/worker/package.json ./apps/worker/
COPY packages/ ./packages/
RUN pnpm install --prod --frozen-lockfile --filter @eos/worker...

FROM node:20.19-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache ffmpeg

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=deps /app/packages ./packages
COPY package.json pnpm-workspace.yaml ./
COPY apps/worker/package.json ./apps/worker/
COPY apps/worker/src ./apps/worker/src

RUN mkdir -p /app/apps/worker/scratch && chown -R node:node /app
USER node

WORKDIR /app/apps/worker
CMD ["node", "src/index.js"]

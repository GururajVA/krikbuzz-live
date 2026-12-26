# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS toolchain

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /workspace

RUN apt-get update \
    && apt-get install --yes --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global --no-audit --no-fund pnpm@10.14.0

FROM toolchain AS dependencies

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/config/package.json ./packages/config/
COPY packages/shared/package.json ./packages/shared/
RUN --mount=type=cache,id=krikbuzz-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

FROM dependencies AS build

ENV KRIKBUZZ_STANDALONE=1
COPY . .
RUN pnpm build

FROM toolchain AS backend-package

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/
RUN --mount=type=cache,id=krikbuzz-pnpm,target=/pnpm/store \
    pnpm --filter @krikbuzz/api... install --prod --frozen-lockfile --store-dir /pnpm/store
COPY --from=build /workspace/apps/api/dist/ ./apps/api/dist/
COPY --from=build /workspace/packages/shared/dist/ ./packages/shared/dist/

FROM node:24-bookworm-slim AS production-base

ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM production-base AS production-backend

COPY --from=backend-package --chown=node:node /workspace/ ./
USER node
ENV HOST=0.0.0.0 PORT=4000
EXPOSE 4000
CMD ["node", "--enable-source-maps", "apps/api/dist/server.js"]

FROM production-base AS web

COPY --from=build --chown=node:node /workspace/apps/web/.next/standalone/ ./
COPY --from=build --chown=node:node /workspace/apps/web/.next/static/ ./apps/web/.next/static/
COPY --from=build --chown=node:node /workspace/apps/web/public/ ./apps/web/public/
RUN mkdir -p /app/apps/web/.next/cache && chown node:node /app/apps/web/.next/cache
USER node
ENV HOSTNAME=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

FROM toolchain AS runtime

ENV NODE_ENV=production
COPY --from=build --chown=node:node /workspace/ ./
USER node

FROM runtime AS api

ENV HOST=0.0.0.0 PORT=4000
EXPOSE 4000
CMD ["node", "--enable-source-maps", "apps/api/dist/server.js"]

FROM runtime AS worker

CMD ["node", "--enable-source-maps", "apps/api/dist/worker.js"]

FROM runtime AS simulator

CMD ["node", "--enable-source-maps", "apps/api/dist/simulator.js"]

FROM runtime AS relay

CMD ["node", "--enable-source-maps", "apps/api/dist/relay.js"]

FROM dependencies AS db-tools

ENV NODE_ENV=production
COPY --chown=node:node apps/api/ ./apps/api/
COPY --chown=node:node packages/config/ ./packages/config/
COPY --chown=node:node packages/shared/ ./packages/shared/
COPY --from=build --chown=node:node /workspace/packages/shared/dist/ ./packages/shared/dist/
COPY --from=build --chown=node:node /workspace/apps/api/src/generated/ ./apps/api/src/generated/
USER node

CMD ["sh", "-ec", "pnpm db:deploy && pnpm db:seed"]

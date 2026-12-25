# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS toolchain

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /workspace

RUN apt-get update \
    && apt-get install --yes --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global --no-audit --no-fund pnpm@10.14.0

FROM toolchain AS build

COPY . .
RUN --mount=type=cache,id=krikbuzz-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store
RUN pnpm db:generate && pnpm build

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

FROM runtime AS web

WORKDIR /workspace/apps/web
ENV PORT=3000
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]

FROM runtime AS db-tools

CMD ["sh", "-ec", "pnpm db:deploy && pnpm db:seed"]

# syntax=docker/dockerfile:1

# ---------- base: Node 24 LTS + pnpm via Corepack ----------
FROM node:24-trixie-slim AS base
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# ---------- build: install, compile, bundle ----------
FROM base AS build
# Toolchain only as a fallback if a native module has no prebuilt binary.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

# Manifests first so the dependency layer is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/extension/package.json apps/extension/
COPY packages/shared/package.json packages/shared/
COPY packages/i18n/package.json packages/i18n/
COPY packages/db/package.json packages/db/
COPY packages/jobs/package.json packages/jobs/
COPY packages/importers/package.json packages/importers/
COPY packages/exporters/package.json packages/exporters/
COPY packages/search/package.json packages/search/
COPY packages/ai/package.json packages/ai/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY . .
RUN pnpm build \
 && pnpm --filter @hort/server deploy --prod /out \
 && cp -r apps/web/dist /out/public

# ---------- runtime: minimal, non-root ----------
FROM node:24-trixie-slim AS runtime
LABEL org.opencontainers.image.title="Hort" \
      org.opencontainers.image.description="Free, open-source, self-hostable bookmark manager" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/bsc9865/hort"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    WEB_DIR=/app/public

# Headless Chromium for the page archive (ADR 0032), from Debian: security updates via the
# distribution, also on arm64, and no desktop libraries (the headless shell). Basic fonts so
# archived pages and screenshots render text. ARCHIVE=false turns archiving off; the browser
# only runs while pages are being archived.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium-headless-shell fonts-liberation fonts-dejavu-core fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_PATH=/usr/bin/chromium-headless-shell
# An outgoing proxy from HTTPS_PROXY / HTTP_PROXY / NO_PROXY (ADR 0081): Hort routes page
# fetching and archiving itself; this makes Node's fetch (AI server, single sign-on) use it too.
ENV NODE_USE_ENV_PROXY=1

WORKDIR /app
COPY --from=build --chown=root:root /out /app
RUN mkdir -p /data && chown node:node /data

USER node
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist/index.js"]

# 0006 – Docker image: Debian slim, non-root, single data volume

- Status: accepted
- Date: 2026-11-25

## Context

"One `docker compose up` must start everything." The image must be small, safe by
default and ready for the archiver (Playwright/Chromium) in phase 2.

## Decision

- **Base image `node:24-bookworm-slim`** (Debian, glibc) instead of Alpine: Playwright's
  Chromium and prebuilt native modules (better-sqlite3, @node-rs/argon2) target glibc.
- **Multi-stage build:** install with the frozen lockfile (pnpm supply-chain policy applies),
  `pnpm build`, then `pnpm deploy --prod` produces a self-contained server folder with only
  production dependencies; the web build is copied to `/app/public` (`WEB_DIR`).
- **Runtime:** runs as the unprivileged `node` user (uid 1000); application files are owned
  by root and read-only for the process. All state lives in **one volume, `/data`**
  (`hort.db`, later snapshots), so backup = copy one volume.
- **Healthcheck** via Node's `fetch` against `/api/health` (no curl in the image).
- **Compose hardening:** `read_only` root filesystem with `/tmp` as tmpfs, `cap_drop: ALL`,
  `no-new-privileges`, `init: true` to reap child processes (future headless browsers).
- Empty environment variables count as unset, so `${VAR:-}` in compose files is safe.

## Consequences

- Image ≈ 60 MB of application on top of the Node base image.
- Bind mounts instead of the named volume must be writable by uid 1000
  (`chown 1000:1000 ./data`) – to be documented in the README.

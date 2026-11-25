# 0001 – Node.js 24 LTS as runtime

- Status: accepted
- Date: 2026-11-25

## Context

CLAUDE.md originally named Node.js 22 LTS. By late 2026 Node.js 24 is the Active LTS line,
while Node.js 22 has moved to maintenance mode and reaches end of life earlier.

## Decision

Hort targets **Node.js 24 LTS** (`engines.node >= 24`, `.nvmrc`, Docker base image, CI).
pnpm is provided via Corepack and pinned through `packageManager` in the root `package.json`.

## Consequences

- Longer support window for self-hosters without a forced runtime upgrade soon after 1.0.
- Native modules (better-sqlite3, @node-rs/argon2) must ship prebuilt binaries for Node 24 – both do.

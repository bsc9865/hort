# 0008 – SQLite-backed job queue

- Status: accepted
- Date: 2026-11-25

## Context

Fetching favicons and preview images, archiving pages, link checks and imports must not
block requests (saving from the extension has a 500 ms budget) and must survive restarts.
Self-hosting rules out Redis or other external services.

## Decision

`packages/jobs` implements a durable queue on the existing SQLite database:

- **Table `jobs`** with `type`, JSON `payload`, `status` (`queued` → `running` → `done` /
  `failed`), `attempts`/`maxAttempts`, `runAt`, `lastError` and an optional `dedupeKey`
  (partial unique index: at most one queued/running job per key).
- **`enqueueJob(dbOrTx, …)`** works inside transactions, so a job exists only if the write
  that caused it commits.
- **`JobWorker`** runs in the server process: polls every second (and on `notify()`),
  claims jobs in synchronous transactions (no double execution), runs up to `concurrency`
  jobs, validates payloads with Zod, enforces a timeout via `AbortSignal`.
- **Failures** retry with exponential backoff (30 s … 1 h); `PermanentJobError`, invalid
  payloads and unknown types fail immediately. Jobs interrupted by shutdown or a crash are
  re-queued on start. Done jobs are deleted after 7 days, failed jobs after 30 days.

## Consequences

- No extra service; jobs are part of the normal database backup.
- Single-process design: running several server replicas would need row-level locking
  (`lockedAt` is already stored) – not a goal for now.

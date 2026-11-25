# 0003 – UUIDv7 primary keys and millisecond timestamps

- Status: accepted
- Date: 2026-11-25

## Context

Primary keys appear in URLs, the REST API and the JSON export. They must not leak
record counts or be enumerable, and must survive export → import across instances.
Timestamps must sort and compare quickly in SQLite, which has no native date type.

## Decision

- All entity IDs are **UUIDv7** (RFC 9562) stored as `TEXT`, generated in-process by
  `uuidv7()` in `@hort/db` (~20 lines on top of `node:crypto`, no dependency).
  Within one millisecond the `rand_a` field is incremented, so IDs from one process are
  strictly increasing.
- Session IDs are the exception: the primary key is the SHA-256 hash of the random session
  token, so a leaked database does not leak usable sessions.
- Timestamps are stored as **INTEGER milliseconds since the Unix epoch (UTC)**
  (Drizzle `timestamp_ms` mode → `Date` in code) and serialized as ISO 8601 strings in the API.
- Enum-like columns (role, status, type, …) get **CHECK constraints** generated from the
  shared constants in `@hort/shared`, so the database rejects invalid values even when
  written outside the application.

## Consequences

- IDs are time-ordered, which keeps B-tree inserts local and gives a natural creation order.
- IDs can be kept on import, so references inside an export stay valid.
- Adding an enum value requires a migration (SQLite cannot alter CHECK constraints in place;
  Drizzle generates a table rebuild).

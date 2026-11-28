# 0065 – E-mail: password reset and digests

- Status: accepted
- Date: 2026-11-28

## Context

Several roadmap items wait for e-mail: the weekly digest (ADR 0051), notifications for changed
pages (ADR 0055) and reminders, and password reset for people who forgot theirs (until now only
the admin could create a reset link, ADR 0042). The maintainer approved `nodemailer`.

## Decision

- **SMTP per instance, set by the admin** (Settings → E-mail; `GET/PUT /admin/mail`): server,
  port, TLS / STARTTLS / none, user, password (never returned), sender; a test mail goes to the
  admin. Stored in `instance_settings` like the AI settings. Short timeouts (15/10/20 s).
- **Forgot password:** `POST /auth/forgot-password` mails a reset link (24 h, once – the existing
  reset links) when mail is on and the address has an account. The answer is always 202, so it
  reveals nothing; rate limits per IP (10 / 15 min) and address (3 / hour). The login page offers
  the link only while mail is on (`mailEnabled` in `GET /auth/status`). The link uses PUBLIC_URL,
  else the request's origin.
- **Digest instead of many single notifications:** each person picks `mailDigest` off / daily /
  weekly. The hourly job `mail-digest` sends due digests – due reminders, changed watched pages
  and, weekly, "on this day" and the week in numbers – only when there is something to report;
  the send time is kept in the user's settings JSON (`mailDigestSentAt`). Links need PUBLIC_URL;
  without it the mail names the bookmarks. Plain text and simple HTML, in the account language.
- Tests replace the sender with a recorder; the E2E fixture includes a tiny SMTP server.

## Consequences

- Saving bookmarks by e-mail (IMAP) builds on the same settings and comes next.

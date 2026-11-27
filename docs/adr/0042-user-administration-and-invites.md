# 0042 – User administration and invite links

- Status: accepted
- Date: 2026-11-27

## Context

The first account becomes the administrator and registration then closes (ADR 0005), but there
was no way to let anyone else in without opening registration for the whole internet, and no way
to help someone who forgot their password. Hort sends no email (no external services required).
This is the first part of the multi-user roadmap item; shared collections follow (ADR 0043).

## Decision

- **Administration page `/admin`** (administrators, browser session only, like backups): list
  accounts with bookmark count, 2FA and last activity; change roles; delete accounts with all
  their data (cascading foreign keys); open or close registration.
- **The instance keeps at least one administrator**: the last one can neither lose the role nor
  be deleted; nobody deletes their own account on this page.
- **Invite links** (`/register?invite=…`): single use, 1–30 days (default 7), carry the role of
  the new account, work while registration is closed. Only the SHA-256 of the token is stored
  (table `invites`), the link is shown once. Using it is atomic with creating the account, so two
  registrations cannot share one link.
- **Password reset links** (`/reset-password?token=…`), made by an administrator for one
  account, valid 24 hours, single use, replace earlier ones. Setting the new password ends every
  session of the account; it does not sign in, so two-factor sign-in still applies. Without email
  this is the safe way back in; the administrator passes the link on personally.
- New error code `LINK_INVALID` (410) for unknown, used or expired links.

## Consequences

- Administrators can take over an account by creating a reset link – they can read the database
  anyway. 2FA still protects the sign-in.
- Email-based self-service reset can be added later as an optional SMTP setting.

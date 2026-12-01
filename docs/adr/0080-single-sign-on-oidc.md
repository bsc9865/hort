# 0080 – Single sign-on with OpenID Connect

- Status: accepted
- Date: 2026-12-01

## Context

Companies running Hort for many people want them to sign in with their company account and
to lose access when they leave. Hort had only local accounts with passwords.

## Decision

- **OpenID Connect, authorization code flow with PKCE**, using `openid-client` (OpenID
  certified; brings `jose` and `oauth4webapi`, both without further dependencies – approved by
  the maintainer). One provider per instance, configured by administrators in the web app
  (issuer, client ID, optional secret, button text, scopes); the secret is never returned.
- **No automatic accounts** (maintainer's choice): a sign-in finds the account linked to the
  provider identity (issuer + subject, table `user_identities`), else the account with the same
  e-mail address – which must not be marked unverified – and links it. A new account is created
  only from a valid **invite link** (the invite's role, no usable password).
- **"Single sign-on only"**: password sign-in, registration and password reset remain for
  administrators only, as emergency access if the provider is down.
- The state is bound to the browser with a short-lived `hort_oidc` cookie (SameSite=Lax, path
  `/api/auth/oidc`); pending sign-ins live in memory for ten minutes (a restart in between just
  means signing in again). Redirects go to paths inside Hort only.
- The provider may be internal: its address is fetched without the private-network block and
  plain `http` is allowed for it (an administrator's choice), like the AI server (ADR 0047).
- Sign-ins through the provider skip Hort's TOTP step; the provider's MFA applies.
- Identities are not part of the JSON export (like passwords and 2FA secrets).

## Consequences

- Tests use a small provider built on `node:crypto` (`apps/server/src/test/fake-oidc.ts`, and
  in `e2e/fixture-site.mjs` with a sign-in page).
- Microsoft Entra ID sends no `email_verified`; the e-mail claim is trusted then, which is
  documented for administrators.

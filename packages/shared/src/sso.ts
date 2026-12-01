import { z } from 'zod';

/** Single sign-on with OpenID Connect (ADR 0080). */
const shared = {
  enabled: z.boolean(),
  /** Issuer URL, e.g. https://login.microsoftonline.com/<tenant>/v2.0 or a Keycloak realm. */
  issuer: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]),
  clientId: z.string().trim().max(500),
  /** Text of the sign-in button, e.g. "Company account". */
  buttonLabel: z.string().trim().max(60),
  /** Scopes requested in addition to "openid". */
  scopes: z.string().trim().max(500),
  /** Password sign-in only for administrators (their emergency access). */
  ssoOnly: z.boolean(),
};

export const oidcSettingsSchema = z
  .object({
    ...shared,
    hasClientSecret: z.boolean(),
    /** The address to register at the identity provider. */
    redirectUri: z.string(),
  })
  .meta({ id: 'OidcSettings' });
export type OidcSettings = z.infer<typeof oidcSettingsSchema>;

/** Omitted `clientSecret` keeps the stored one, an empty string removes it. */
export const updateOidcSettingsSchema = z
  .object({ ...shared, clientSecret: z.string().max(2000).optional() })
  .meta({ id: 'UpdateOidcSettings' });
export type UpdateOidcSettings = z.infer<typeof updateOidcSettingsSchema>;

export const oidcTestResultSchema = z
  .object({ ok: z.boolean(), error: z.string().nullable(), issuer: z.string().nullable() })
  .meta({ id: 'OidcTestResult' });
export type OidcTestResult = z.infer<typeof oidcTestResultSchema>;

/** Why a single sign-on attempt ended on the sign-in page (`/login?sso=…`). */
export const SSO_ERRORS = [
  'failed',
  'no_account',
  'unverified',
  'invite_invalid',
  'disabled',
] as const;
export const ssoErrorSchema = z.enum(SSO_ERRORS);
export type SsoError = z.infer<typeof ssoErrorSchema>;

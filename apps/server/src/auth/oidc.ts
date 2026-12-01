import { randomBytes } from 'node:crypto';
import {
  and,
  eq,
  instanceSettings,
  userIdentities,
  users,
  type Db,
  type DbExecutor,
} from '@hort/db';
import type { Locale, OidcSettings, SsoError, UpdateOidcSettings, UserRole } from '@hort/shared';
import * as client from 'openid-client';
import { z } from 'zod';
import { findLink, useLink } from '../admin/users.js';
import { AppError } from '../errors.js';
import { hashPassword } from './password.js';

/** Single sign-on with OpenID Connect (ADR 0080). */
const KEY = 'oidc';
/** A sign-in started here must come back within this time. */
const PENDING_MS = 10 * 60 * 1000;
const PENDING_MAX = 1000;
/** Provider metadata (endpoints, keys) is fetched again after this time. */
const DISCOVERY_MS = 10 * 60 * 1000;
const TIMEOUT_S = 10;

const storedSchema = z.object({
  enabled: z.boolean(),
  issuer: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
  buttonLabel: z.string(),
  scopes: z.string(),
  ssoOnly: z.boolean(),
});
export type StoredOidcSettings = z.infer<typeof storedSchema>;

export const DEFAULT_OIDC_SETTINGS: StoredOidcSettings = {
  enabled: false,
  issuer: '',
  clientId: '',
  clientSecret: '',
  buttonLabel: '',
  scopes: 'email profile',
  ssoOnly: false,
};

export function loadOidcSettings(db: DbExecutor): StoredOidcSettings {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, KEY))
    .get()?.value;
  const parsed = storedSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_OIDC_SETTINGS;
}

export function toApiOidcSettings(stored: StoredOidcSettings, origin: string): OidcSettings {
  const { clientSecret, ...rest } = stored;
  return { ...rest, hasClientSecret: clientSecret !== '', redirectUri: callbackUrl(origin) };
}

/** Saves the settings; an omitted secret is kept. Switching on needs an issuer and a client id. */
export function saveOidcSettings(db: DbExecutor, update: UpdateOidcSettings): StoredOidcSettings {
  const current = loadOidcSettings(db);
  const next: StoredOidcSettings = {
    ...update,
    clientSecret: update.clientSecret ?? current.clientSecret,
  };
  if (next.enabled) {
    const missing = [
      ...(next.issuer === '' ? [['issuer']] : []),
      ...(next.clientId === '' ? [['clientId']] : []),
    ];
    if (missing.length > 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Issuer and client ID are needed to switch single sign-on on',
        missing.map((path) => ({ path, code: 'required' })),
      );
    }
  }
  db.insert(instanceSettings)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: next, updatedAt: new Date() },
    })
    .run();
  discoveries.clear();
  return next;
}

export function oidcEnabled(db: DbExecutor): boolean {
  const settings = loadOidcSettings(db);
  return settings.enabled && settings.issuer !== '' && settings.clientId !== '';
}

/** Password sign-in is refused for everyone but administrators. */
export function passwordsRestricted(db: DbExecutor, role: UserRole): boolean {
  return role !== 'admin' && oidcEnabled(db) && loadOidcSettings(db).ssoOnly;
}

export const callbackUrl = (origin: string) => `${origin}/api/auth/oidc/callback`;

// ---- provider metadata -------------------------------------------------------------------

const discoveries = new Map<string, { at: number; config: Promise<client.Configuration> }>();

/**
 * The provider's configuration. The issuer is set by an administrator and is often inside the
 * company network, so it is fetched like the AI server: without the private-network block.
 * Plain http is allowed for such internal providers.
 */
export function providerConfig(settings: StoredOidcSettings, now = Date.now()) {
  const cacheKey = `${settings.issuer}\0${settings.clientId}\0${settings.clientSecret}`;
  const cached = discoveries.get(cacheKey);
  if (cached && now - cached.at < DISCOVERY_MS) return cached.config;
  const insecure = settings.issuer.startsWith('http:');
  const config = client.discovery(
    new URL(settings.issuer),
    settings.clientId,
    settings.clientSecret === '' ? undefined : settings.clientSecret,
    settings.clientSecret === '' ? client.None() : undefined,
    {
      timeout: TIMEOUT_S,
      // The library marks this deprecated only to make it stand out; internal providers on
      // plain http are an explicit admin choice (ADR 0080).
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      ...(insecure ? { execute: [client.allowInsecureRequests] } : {}),
    },
  );
  discoveries.set(cacheKey, { at: now, config });
  // A failed discovery is not cached.
  config.catch(() => discoveries.delete(cacheKey));
  return config;
}

/** "Test connection": fetches the provider's metadata. */
export async function testProvider(
  settings: StoredOidcSettings,
): Promise<{ ok: boolean; error: string | null; issuer: string | null }> {
  if (settings.issuer === '' || settings.clientId === '') {
    return { ok: false, error: 'Issuer and client ID are required', issuer: null };
  }
  discoveries.clear();
  try {
    const config = await providerConfig(settings);
    return { ok: true, error: null, issuer: config.serverMetadata().issuer };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      issuer: null,
    };
  }
}

// ---- sign-in -----------------------------------------------------------------------------

interface Pending {
  verifier: string;
  nonce: string;
  redirect: string;
  invite: string | null;
  createdAt: number;
}

/** Sign-ins on their way through the provider, by state (kept in memory, see ADR 0080). */
export class PendingLogins {
  private readonly items = new Map<string, Pending>();

  add(pending: Omit<Pending, 'createdAt'>, now = Date.now()): string {
    for (const [state, item] of this.items) {
      if (now - item.createdAt > PENDING_MS) this.items.delete(state);
    }
    if (this.items.size >= PENDING_MAX) {
      const oldest = this.items.keys().next().value;
      if (oldest !== undefined) this.items.delete(oldest);
    }
    const state = client.randomState();
    this.items.set(state, { ...pending, createdAt: now });
    return state;
  }

  take(state: string, now = Date.now()): Pending | null {
    const item = this.items.get(state);
    this.items.delete(state);
    return item && now - item.createdAt <= PENDING_MS ? item : null;
  }
}

/** Only paths inside Hort, never another site. */
export function safeRedirect(value: string | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')
    ? value
    : '/';
}

export async function authorizationUrl(
  settings: StoredOidcSettings,
  pending: PendingLogins,
  origin: string,
  options: { redirect: string; invite: string | null },
): Promise<{ url: URL; state: string }> {
  const config = await providerConfig(settings);
  const verifier = client.randomPKCECodeVerifier();
  const nonce = client.randomNonce();
  const state = pending.add({ verifier, nonce, ...options });
  const scope = ['openid', ...settings.scopes.split(/[\s,]+/).filter((s) => s && s !== 'openid')]
    .filter((s, i, all) => all.indexOf(s) === i)
    .join(' ');
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl(origin),
    scope,
    code_challenge: await client.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  });
  return { url, state };
}

export class SsoFailure extends Error {
  constructor(
    readonly reason: SsoError,
    message: string,
  ) {
    super(message);
    this.name = 'SsoFailure';
  }
}

/**
 * Finishes a sign-in: checks the provider's answer and finds the account – by a linked
 * identity, else by the verified e-mail address (then links it), else by an invite. Accounts
 * are never created without an invite (the maintainer's choice, ADR 0080).
 */
export async function completeLogin(
  db: Db,
  settings: StoredOidcSettings,
  pending: Pending & { state: string },
  currentUrl: URL,
  locale: Locale,
): Promise<typeof users.$inferSelect> {
  const config = await providerConfig(settings);
  let claims: client.IDToken | undefined;
  try {
    const tokens = await client.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    claims = tokens.claims();
  } catch (error) {
    throw new SsoFailure('failed', error instanceof Error ? error.message : String(error));
  }
  if (!claims) throw new SsoFailure('failed', 'No ID token');
  const issuer = claims.iss;
  const subject = claims.sub;
  const rawEmail = typeof claims.email === 'string' ? claims.email : '';
  const email = rawEmail.trim().toLowerCase();

  const linked = db
    .select({ user: users })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(and(eq(userIdentities.issuer, issuer), eq(userIdentities.subject, subject)))
    .get()?.user;
  if (linked) return linked;

  // Linking by e-mail needs an address the provider vouches for.
  if (email === '' || claims.email_verified === false) {
    throw new SsoFailure('unverified', 'The provider sent no verified e-mail address');
  }
  const link = (tx: DbExecutor, userId: string) =>
    tx.insert(userIdentities).values({ userId, issuer, subject }).onConflictDoNothing().run();

  const existing = db.select().from(users).where(eq(users.email, email)).get();
  if (existing) {
    link(db, existing.id);
    return existing;
  }
  if (pending.invite === null) {
    throw new SsoFailure('no_account', 'No Hort account for this address');
  }
  // An invite creates the account; it has no usable password (SSO only).
  const unusable = await hashPassword(randomBytes(32).toString('base64url'));
  return db.transaction((tx) => {
    const invite = findLink(tx, 'invite', pending.invite ?? '');
    if (!invite) throw new SsoFailure('invite_invalid', 'The invite link is invalid or expired');
    const created = tx
      .insert(users)
      .values({ email, passwordHash: unusable, role: invite.role, locale })
      .returning()
      .get();
    if (!useLink(tx, invite.id, created.id)) {
      throw new SsoFailure('invite_invalid', 'The invite link was used already');
    }
    link(tx, created.id);
    return created;
  });
}

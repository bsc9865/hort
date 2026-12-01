import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Who the fake provider signs in next. */
export interface FakeUser {
  sub: string;
  email?: string;
  email_verified?: boolean;
}

const b64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');

/**
 * A tiny OpenID Connect provider for tests (ADR 0080): discovery, JWKS and a token endpoint
 * with PKCE; "authorize" is done by the test with `issueCode`.
 */
export async function startFakeOidc(clientId: string, clientSecret: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'test-key';
  const codes = new Map<
    string,
    { user: FakeUser; nonce: string; challenge: string; redirectUri: string }
  >();
  let issuer = '';
  const idToken = (user: FakeUser, nonce: string) => {
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
    const payload = b64url(
      JSON.stringify({ iss: issuer, aud: clientId, iat: now, exp: now + 300, nonce, ...user }),
    );
    const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey);
    return `${header}.${payload}.${b64url(signature)}`;
  };

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', issuer);
    const send = (status: number, body: unknown) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (url.pathname === '/.well-known/openid-configuration') {
      return send(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      });
    }
    if (url.pathname === '/jwks') {
      return send(200, {
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }],
      });
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        const form = new URLSearchParams(body);
        // client_secret_basic or client_secret_post, like real providers.
        const basic = req.headers.authorization?.replace(/^Basic /, '');
        const [id, secret] = basic
          ? Buffer.from(basic, 'base64').toString().split(':').map(decodeURIComponent)
          : [form.get('client_id'), form.get('client_secret')];
        if (id !== clientId || secret !== clientSecret)
          return send(401, { error: 'invalid_client' });
        const grant = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        if (
          b64url(createHash('sha256').update(verifier).digest()) !== grant?.challenge ||
          form.get('redirect_uri') !== grant.redirectUri
        ) {
          return send(400, { error: 'invalid_grant' });
        }
        send(200, {
          access_token: b64url(randomBytes(16)),
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken(grant.user, grant.nonce),
        });
      });
      return;
    }
    send(404, { error: 'not_found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

  return {
    issuer,
    /** What the provider's sign-in page would do: returns the callback URL with a code. */
    issueCode(authorizeUrl: string, user: FakeUser): string {
      const url = new URL(authorizeUrl);
      const code = b64url(randomBytes(16));
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      codes.set(code, {
        user,
        nonce: url.searchParams.get('nonce') ?? '',
        challenge: url.searchParams.get('code_challenge') ?? '',
        redirectUri,
      });
      const back = new URL(redirectUri);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state') ?? '');
      return back.pathname + back.search;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

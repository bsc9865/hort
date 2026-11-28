import { describe, expect, it } from 'vitest';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

describe('custom CSS', () => {
  it('stores own CSS and serves it as a stylesheet to its owner only', async () => {
    const ctx = createTestApp();
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    expect(await (await client.get('/api/settings/custom.css')).text()).toBe('');
    await client.patch('/api/settings', { customCss: 'body { letter-spacing: 0.01em; }' });
    const res = await client.get('/api/settings/custom.css');
    expect(res.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(await res.text()).toBe('body { letter-spacing: 0.01em; }');
    await expectApiError(
      await client.patch('/api/settings', { customCss: 'x'.repeat(20_001) }),
      400,
      'VALIDATION_FAILED',
    );
    const stranger = createClient(ctx.app);
    expect((await stranger.get('/api/settings/custom.css')).status).toBe(401);
  });
});

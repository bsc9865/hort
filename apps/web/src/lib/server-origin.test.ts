import { afterEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ desktop: false }));
vi.mock('./desktop.js', () => ({
  get isDesktop() {
    return fake.desktop;
  },
}));

const { resetServerOrigin, serverOrigin } = await import('./server-origin.js');

function answer(body: unknown, ok = true) {
  const fetchMock = vi.fn(() =>
    ok ? Promise.resolve(Response.json(body)) : Promise.reject(new TypeError('offline')),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  resetServerOrigin();
  fake.desktop = false;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('serverOrigin', () => {
  it("uses the server's public address and asks only once", async () => {
    const fetchMock = answer({ status: 'ok', version: '1', origin: 'https://hort.example.org' });
    expect(await serverOrigin()).toBe('https://hort.example.org');
    expect(await serverOrigin()).toBe('https://hort.example.org');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the page address in a browser when the server does not answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    answer(null, false);
    expect(await serverOrigin()).toBe(window.location.origin);
  });

  it('never hands out the app address hort://localhost in the desktop app', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.desktop = true;
    answer(null, false);
    expect(await serverOrigin()).toBe('');
    // Asked again later, when the server is back.
    answer({ status: 'ok', version: '1', origin: 'http://192.168.1.20:3000' });
    expect(await serverOrigin()).toBe('http://192.168.1.20:3000');
  });
});

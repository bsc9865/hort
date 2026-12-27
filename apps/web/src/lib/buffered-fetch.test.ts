import { describe, expect, it } from 'vitest';
import { bufferedFetch } from './buffered-fetch.js';

const page = 'http://hort.localhost/settings';

function capture() {
  const sent: { url: string; init: RequestInit | undefined }[] = [];
  const original = ((input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: input instanceof Request ? input.url : String(input), init });
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  return { sent, fetch: bufferedFetch(original, page) };
}

describe('bufferedFetch', () => {
  it('sends a streamed upload as finished bytes, with its content type', async () => {
    const { sent, fetch } = capture();
    const upload = new Request('http://hort.localhost/api/imports', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      body: '--x\r\nfile\r\n--x--',
    });
    // What the outbox does with every upload: a copy, whose body is a stream.
    await fetch(new Request(upload, { headers: upload.headers }));
    const init = sent[0]?.init;
    expect(init?.body).toBeInstanceOf(ArrayBuffer);
    expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe('--x\r\nfile\r\n--x--');
    expect(new Headers(init?.headers).get('content-type')).toBe('multipart/form-data; boundary=x');
    expect(init?.method).toBe('POST');
  });

  it('leaves requests without a body and other addresses alone', async () => {
    const { sent, fetch } = capture();
    await fetch('http://hort.localhost/api/me');
    await fetch('http://ipc.localhost/plugin', { method: 'POST', body: 'x' });
    expect(sent.map((s) => [s.url, s.init])).toEqual([
      ['http://hort.localhost/api/me', undefined],
      ['http://ipc.localhost/plugin', undefined],
    ]);
  });
});

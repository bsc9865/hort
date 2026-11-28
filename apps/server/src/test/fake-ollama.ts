import type { IncomingMessage, ServerResponse } from 'node:http';
import { startFixtureServer } from './http-fixture.js';

/** Words that mean the same to the fake model (its whole "understanding"). */
const SYNONYMS: Record<string, string> = {
  car: 'vehicle',
  cars: 'vehicle',
  auto: 'vehicle',
  automobile: 'vehicle',
  vehicles: 'vehicle',
  pancakes: 'pancake',
  crepe: 'pancake',
};
export const FAKE_DIMENSIONS = 64;

/** Deterministic bag-of-words embedding: synonyms land in the same dimension. */
export function fakeEmbedding(text: string): number[] {
  const vector = new Array<number>(FAKE_DIMENSIONS).fill(0);
  for (const raw of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (raw.length < 3) continue;
    const word = SYNONYMS[raw] ?? raw;
    let hash = 0;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    vector[hash % FAKE_DIMENSIONS] = (vector[hash % FAKE_DIMENSIONS] ?? 0) + 1;
  }
  return vector;
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk: Buffer) => (data += chunk.toString()));
    req.on('end', () => {
      resolve(JSON.parse(data || '{}'));
    });
  });
}

/** A stand-in for Ollama (`/api/embed`, `/api/chat`) that counts the texts it embedded. */
export async function startFakeOllama(options: { chat?: (prompt: string) => string } = {}) {
  const stats = { embedded: 0, chats: 0, lastAuthorization: '' };
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  };
  const server = await startFixtureServer({
    '/api/embed': (req, res) => {
      void readJson(req).then((body) => {
        const { model, input } = body as { model: string; input: string[] };
        stats.lastAuthorization = req.headers.authorization ?? '';
        if (model !== 'fake-embed') {
          send(res, 404, { error: `model "${model}" not found, try pulling it first` });
          return;
        }
        stats.embedded += input.length;
        send(res, 200, { model, embeddings: input.map(fakeEmbedding) });
      });
    },
    '/api/chat': (req, res) => {
      void readJson(req).then((body) => {
        const { messages } = body as { messages: { content: string }[] };
        stats.chats += 1;
        const prompt = messages.map((m) => m.content).join('\n');
        send(res, 200, { message: { role: 'assistant', content: options.chat?.(prompt) ?? '{}' } });
      });
    },
  });
  return { ...server, stats };
}

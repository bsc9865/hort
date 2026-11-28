// Tiny website that the E2E tests bookmark (title, Open Graph image, favicon).
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';

const PORT = Number(process.env.FIXTURE_PORT ?? 4174);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const page = (title, description) => `<!doctype html><html><head>
  <title>${title}</title>
  <meta name="description" content="${description}">
  <meta property="og:image" content="/cover.png">
  <link rel="icon" href="/icon.png" sizes="32x32">
</head><body><h1>${title}</h1></body></html>`;

const routes = {
  '/health': (res) => res.writeHead(200).end('ok'),
  '/article': (res) =>
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(page('A Fixture Article', 'Written for end-to-end tests')),
  '/recipe': (res) =>
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(page('Pancake Recipe', 'Fluffy pancakes')),
  '/save-me': (res) =>
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(page('Bookmarklet Target', 'Saved with the bookmarklet')),
  // Long enough for a reader view (Readability needs a real article).
  '/long-read': (res) =>
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html>
<html lang="en"><head><title>The Long Read</title></head><body>
<nav><a href="/">Home</a> · <a href="/recipe">Recipes</a></nav>
<article><h1>The Long Read</h1><p class="byline">By Ada Example</p>
${Array.from({ length: 40 }, (_, i) => `<p>Paragraph ${String(i + 1)}: archived pages stay readable long after the original disappears, and the reader view shows just the text.</p>`).join('\n')}
</article><footer>Footer links</footer></body></html>`),
  '/cover.png': (res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG),
  '/icon.png': (res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG),
};

/** A stand-in for Ollama's embedding API: synonyms share a dimension (see fake-ollama.ts). */
const SYNONYMS = { car: 'vehicle', cars: 'vehicle', auto: 'vehicle', automobile: 'vehicle' };
const fakeEmbedding = (text) => {
  const vector = new Array(1024).fill(0);
  for (const raw of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (raw.length < 3) continue;
    const word = SYNONYMS[raw] ?? raw;
    let hash = 0;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    vector[hash % 1024] += 1;
  }
  return vector;
};

/** Names of /changing/<name> pages that show their second version. */
const changed = new Set();
/** Names of /vanishing/<name> pages that were switched off. */
const vanished = new Set();

/** Mails received by the SMTP stand-in (raw messages, newest last), readable at /mail-log. */
const mailLog = [];

/** A minimal SMTP server on port 4175: accepts every mail and keeps it (ADR 0065). */
createTcpServer((socket) => {
  let data = false;
  let message = '';
  let buffer = '';
  socket.write('220 fixture SMTP\r\n');
  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index;
    while ((index = buffer.indexOf('\r\n')) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (data) {
        if (line === '.') {
          data = false;
          mailLog.push(message);
          message = '';
          socket.write('250 queued\r\n');
        } else {
          message += `${line.startsWith('..') ? line.slice(1) : line}\n`;
        }
        continue;
      }
      const command = line.slice(0, 4).toUpperCase();
      if (command === 'EHLO' || command === 'HELO') socket.write('250 fixture\r\n');
      else if (command === 'DATA') {
        data = true;
        socket.write('354 go ahead\r\n');
      } else if (command === 'QUIT') socket.end('221 bye\r\n');
      else socket.write('250 OK\r\n');
    }
  });
}).listen(Number(process.env.FIXTURE_SMTP_PORT ?? 4175), '127.0.0.1');

/** Webhook deliveries received at /webhook, readable at /webhook-log (newest last). */
const webhookLog = [];

createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/webhook' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      webhookLog.push({
        event: req.headers['hort-event'],
        signature: req.headers['hort-signature'],
        body,
      });
      res.writeHead(204).end();
    });
    return;
  }
  if (path === '/ollama/api/embed' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { model, input } = JSON.parse(body || '{}');
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ model, embeddings: input.map(fakeEmbedding) }));
    });
    return;
  }
  // Ollama's chat API: tags for pages about pancakes, none for anything else.
  if (path === '/ollama/api/chat' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { messages } = JSON.parse(body || '{}');
      const prompt = messages.map((m) => m.content).join('\n');
      // Summaries and questions (ADR 0063), recognized by their system prompts.
      let content;
      if (prompt.includes('You summarize web pages')) {
        content = 'Archived pages stay readable after the original disappears.';
      } else if (prompt.includes('You sort bookmarks into the collections')) {
        // Bookmarks titled "Organize me …" go into a new collection.
        const assign = [...prompt.matchAll(/^(\d+)\. Organize me/gm)].map((m) => ({
          b: Number(m[1]),
          c: 'NEW: E2E Sorted',
        }));
        content = JSON.stringify({ assign });
      } else if (prompt.includes("questions about the user's saved bookmarks")) {
        content = prompt.includes('[1] ')
          ? 'Your archive keeps pages readable [1].'
          : 'Your bookmarks do not say.';
      } else {
        const tags = prompt.includes('Sunday pancake stack') ? ['recipes', 'breakfast'] : [];
        content = JSON.stringify({ tags });
      }
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ message: { role: 'assistant', content } }));
    });
    return;
  }
  // A page that moved for good.
  if (path === '/moved') {
    res.writeHead(301, { location: '/article?moved=1' }).end();
    return;
  }
  // Pages whose text changes: POST /changing/<name>/next switches to the second version.
  const changing = /^\/changing\/([\w-]+)(\/next)?$/.exec(path);
  if (changing) {
    const name = changing[1] ?? '';
    if (changing[2] && req.method === 'POST') {
      changed.add(name);
      res.writeHead(204).end();
      return;
    }
    const last = changed.has(name) ? 'Version two adds a dark mode.' : 'Version one is out.';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html>
<html lang="en"><head><title>Release Notes</title></head><body>
<nav>Visited ${String(Date.now())}</nav><article><h1>Release Notes</h1>
${Array.from({ length: 6 }, (_, i) => `<p>Note ${String(i + 1)}: every release of the fixture app is described here in enough words to count as an article.</p>`).join('\n')}
<p>${last}</p></article></body></html>`);
    return;
  }
  // Pages that disappear: POST /vanishing/<name>/off and /vanishing/<name> answers 404.
  const vanishing = /^\/vanishing\/([\w-]+)(\/off)?$/.exec(path);
  if (vanishing) {
    const name = vanishing[1] ?? '';
    if (vanishing[2] && req.method === 'POST') {
      vanished.add(name);
      res.writeHead(204).end();
    } else if (vanished.has(name)) res.writeHead(404).end('gone');
    else routes['/long-read']?.(res);
    return;
  }
  // Stand-in for the Wayback Machine availability API: pages with "archived" have a copy.
  if (path === '/wayback/available') {
    const asked = new URL(req.url ?? '/', 'http://x').searchParams.get('url') ?? '';
    const closest = asked.includes('archived')
      ? { available: true, status: '200', url: `http://web.archive.org/web/2020/${asked}` }
      : undefined;
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ archived_snapshots: closest ? { closest } : {} }));
    return;
  }
  // Stand-in for Hacker News favorites of the user "e2e" (ADR 0068).
  if (path === '/favorites') {
    const user = new URL(req.url ?? '/', 'http://x').searchParams.get('id');
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(
        user === 'e2e'
          ? `<table><tr class='athing submission' id='9001'><td><span class="titleline"><a href="http://127.0.0.1:${String(PORT)}/article?hn=1">HN Favorite Story</a></span></td></tr></table>`
          : '<table></table>',
      );
    return;
  }
  if (path === '/mail-log') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(mailLog));
    return;
  }
  if (path === '/webhook-log') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(webhookLog));
    return;
  }
  const handler = routes[path];
  if (handler) handler(res);
  else res.writeHead(404).end('not found');
}).listen(PORT, '127.0.0.1');

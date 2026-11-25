// Tiny website that the E2E tests bookmark (title, Open Graph image, favicon).
import { createServer } from 'node:http';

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
  '/cover.png': (res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG),
  '/icon.png': (res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG),
};

createServer((req, res) => {
  const handler = routes[new URL(req.url ?? '/', 'http://x').pathname];
  if (handler) handler(res);
  else res.writeHead(404).end('not found');
}).listen(PORT, '127.0.0.1');

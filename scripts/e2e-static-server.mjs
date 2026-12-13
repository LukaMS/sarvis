// Serves the web export that `npm run e2e` builds (P5B.2) with Expo Router's static-output routing: a path
// opens its own `<path>.html` or `<path>/index.html`, a dynamic segment opens the `[param]` file or folder,
// route groups like `(tabs)` are skipped (the export also holds a copy without them), and anything else
// answers 404 with `+not-found.html`. Usage: `node scripts/e2e-static-server.mjs [dir] [port]`.
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? '.e2e-dist');
const port = Number(process.argv[3] ?? process.env.E2E_STATIC_PORT ?? 8082);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const isFile = (path) => existsSync(path) && statSync(path).isFile();
const isDir = (path) => existsSync(path) && statSync(path).isDirectory();

/** Entries of `dir` whose name is a dynamic segment (`[id]`, `[id].html`), without the extension. */
function dynamicNames(dir) {
  return readdirSync(dir)
    .map((name) => name.replace(/\.html$/, ''))
    .filter((name) => /^\[.+\]$/.test(name));
}

/** Resolves URL segments to an exported file, trying the literal name before a dynamic one. */
function resolveSegments(dir, segments) {
  if (segments.length === 0)
    return isFile(join(dir, 'index.html')) ? join(dir, 'index.html') : null;
  const [head, ...tail] = segments;
  for (const name of [head, ...dynamicNames(dir)]) {
    if (tail.length === 0) {
      if (isFile(join(dir, `${name}.html`))) return join(dir, `${name}.html`);
      if (isDir(join(dir, name)) && isFile(join(dir, name, 'index.html'))) {
        return join(dir, name, 'index.html');
      }
    } else if (isDir(join(dir, name))) {
      const found = resolveSegments(join(dir, name), tail);
      if (found) return found;
    }
  }
  return null;
}

createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const direct = resolve(root, `.${normalize(pathname)}`);
  let file = null;
  if (direct.startsWith(root + sep) && isFile(direct)) file = direct;
  else if (direct.startsWith(root))
    file = resolveSegments(root, pathname.split('/').filter(Boolean));

  let status = 200;
  if (!file) {
    status = 404;
    file = join(root, '+not-found.html');
  }
  response.writeHead(status, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  response.end(readFileSync(file));
}).listen(port, () => console.log(`Serving ${root} on http://localhost:${port}`));

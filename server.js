import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, html, send, redirect } from './src/http.js';
import { publicRoutes } from './src/routes/public.js';
import { adminRoutes } from './src/routes/admin.js';
import { notFoundPage } from './src/views/pages.js';
import { withStore, init as initStore } from './src/store.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.resolve(import.meta.dirname, 'public');
const MIME = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const router = new Router();
publicRoutes(router);
adminRoutes(router);

const cache = new Map();
async function serveStatic(req, res, pathname) {
  const rel = decodeURIComponent(pathname.slice('/assets/'.length));
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return false;
  try {
    let buf = cache.get(file);
    if (!buf) {
      buf = await readFile(file);
      if (process.env.NODE_ENV === 'production') cache.set(file, buf);
    }
    send(res, 200, buf, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': process.env.NODE_ENV === 'production' ? 'public, max-age=604800' : 'no-cache',
    });
    return true;
  } catch {
    return false;
  }
}

export async function handler(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    let { pathname } = url;
    // Ancienne adresse de démonstration → nouvelle adresse
    if (req.headers.host === 'autosur-selestat-site.vercel.app') return redirect(res, `https://ideal-ct-colmar.vercel.app${req.url}`, 301);

    if (pathname.startsWith('/assets/') && (req.method === 'GET' || req.method === 'HEAD')) {
      if (await serveStatic(req, res, pathname)) return;
      return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    }
    if (pathname === '/favicon.ico') return redirect(res, '/assets/img/favicon.svg', 301);
    // URL canoniques : pas de slash final
    if (pathname.length > 1 && pathname.endsWith('/')) return redirect(res, pathname.replace(/\/+$/, '') + url.search, 301);

    const m = router.match(req.method, pathname);
    if (!m) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { 'Content-Type': 'text/plain' });
      return html(res, notFoundPage(), 404);
    }
    await m.handler(req, res, { url, params: m.params });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, err.status || 500, 'Erreur serveur', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}

// En local / VPS : serveur HTTP classique. Sur Vercel : api/index.js réutilise `handler`.
if (!process.env.VERCEL) {
  await initStore();
  http.createServer(withStore(handler)).listen(PORT, () => console.log(`Contrôle technique — http://localhost:${PORT}  (admin : /admin)`));
}

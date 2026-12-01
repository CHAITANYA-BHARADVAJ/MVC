'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const apiModelHandler = require('./api/model');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const REWRITES = {
  '/model': '/model.html',
  '/view1': '/view1.html',
  '/view2': '/view2.html'
};

function createAppServer() {
  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/') {
      const target = `/model${reqUrl.search || ''}`;
      res.writeHead(307, { Location: target });
      res.end();
      return;
    }

    if (pathname === '/api/model') {
      apiModelHandler(req, res);
      return;
    }

    const mapped = REWRITES[pathname] || pathname;
    const relative = mapped.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, relative);

    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err.code === 'ENOENT' ? 'Not Found' : 'Server Error');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`MVC Minimalist server running at http://127.0.0.1:${PORT}`);
    console.log(`  Model (/ -> /model) : http://127.0.0.1:${PORT}/model`);
    console.log(`  View 1 (Pie)        : http://127.0.0.1:${PORT}/view1`);
    console.log(`  View 2 (Bar)        : http://127.0.0.1:${PORT}/view2`);
  });
}

module.exports = { createAppServer };

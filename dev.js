// Local dev server that mimics Vercel: serves /public and routes /api/<name> to api/<name>.js
// Run: node dev.js  → http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  req.query = Object.fromEntries(u.searchParams);
  let p = u.pathname;
  if (p === '/mcp') p = '/api/mcp';
  if (p.startsWith('/api/')) {
    const file = path.join(__dirname, 'api', p.slice(5).replace(/[^a-z0-9_-]/gi, '') + '.js');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'not found' });
    let raw = '';
    for await (const ch of req) raw += ch;
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = raw; }
    try { await require(file)(req, res); } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
    return;
  }
  if (p.startsWith('/p/')) { req.query.id = p.slice(3); p = '/pay.html'; }
  if (p === '/') p = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(f)) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log('PayPromise on http://localhost:' + PORT));

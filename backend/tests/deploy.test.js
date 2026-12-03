// Chay duoc tren web that (Render): link anh tuong doi, thu muc anh cau hinh duoc,
// dashboard phuc vu o /admin tu cung backend. Khong can DB.
//   node tests/deploy.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-deploy-'));
const UPLOAD_DIR = path.join(TMP, 'uploads');
const DIST = path.join(TMP, 'dist');
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'index.html'), '<!doctype html><title>dash</title>');
fs.writeFileSync(path.join(DIST, 'assets', 'app.js'), 'console.log(1)');
process.env.UPLOAD_DIR = UPLOAD_DIR;
process.env.DASHBOARD_DIST = DIST;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-deploy';

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

(async () => {
  const { mountStatic } = require('../config/staticSite');
  const app = express();
  app.use('/api/upload', require('../routes/upload'));
  mountStatic(app);
  app.use((req, res) => res.status(404).send('fallthrough'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const png = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' });

  await check('upload-single returns a relative /uploads URL and writes to UPLOAD_DIR', async () => {
    const fd = new FormData(); fd.append('image', png, 'a.png');
    const r = await (await fetch(`${base}/api/upload/upload-single`, { method: 'POST', body: fd })).json();
    eq(r.url, `/uploads/${r.filename}`, 'url');
    eq(fs.existsSync(path.join(UPLOAD_DIR, r.filename)), true, 'file in UPLOAD_DIR');
    eq((await fetch(base + r.url)).status, 200, 'served back');
  });
  await check('upload-multiple returns relative URLs', async () => {
    const fd = new FormData(); fd.append('images', png, 'a.png'); fd.append('images', png, 'b.png');
    const r = await (await fetch(`${base}/api/upload/upload-multiple`, { method: 'POST', body: fd })).json();
    const urls = (r.files || r.images || r.data || []).map(f => f.url);
    eq(urls.length, 2, 'count');
    urls.forEach(u => { if (!/^\/uploads\/tour-[\w-]+\.png$/.test(u)) throw new Error(`bad url ${u}`); });
  });
  await check('images shipped in backend/uploads are still served', async () => {
    const shipped = fs.readdirSync(path.join(__dirname, '../uploads')).find(f => !f.startsWith('.'));
    eq((await fetch(`${base}/uploads/${shipped}`)).status, 200, shipped);
  });
  await check('dashboard is served at /admin, its assets too, and deep links fall back to index.html', async () => {
    eq(await (await fetch(`${base}/admin/`)).text(), '<!doctype html><title>dash</title>', '/admin/');
    eq((await fetch(`${base}/admin/assets/app.js`)).status, 200, 'asset');
    eq(await (await fetch(`${base}/admin/bookings`)).text(), '<!doctype html><title>dash</title>', 'deep link');
    eq(await (await fetch(`${base}/admin`, { redirect: 'manual' })).status, 301, '/admin redirects to /admin/');
  });
  await check('a missing dashboard asset is a 404, not index.html', async () => {
    eq((await fetch(`${base}/admin/assets/missing.js`)).status, 404, 'status');
  });

  // Toc do: nen gzip va cho trinh duyet nho anh (app rieng, giong thu tu trong server.js)
  const { mountFrontend } = require('../config/staticSite');
  const app2 = express();
  mountFrontend(app2);
  app2.get('/api/big', (req, res) => res.json({ items: Array.from({ length: 2000 }, (_, i) => ({ i, name: 'tour ' + i })) }));
  const server2 = app2.listen(0);
  const base2 = `http://127.0.0.1:${server2.address().port}`;
  await check('large API responses are gzip-compressed', async () => {
    const r = await fetch(`${base2}/api/big`, { headers: { 'Accept-Encoding': 'gzip' } });
    eq(r.headers.get('content-encoding'), 'gzip', 'content-encoding');
  });
  await check('frontend images are cached by the browser, HTML is revalidated', async () => {
    const img = await fetch(`${base2}/images/homepage-image/header-image-1.jpg`);
    eq(img.status, 200, 'image status');
    if (!/max-age=(\d+)/.test(img.headers.get('cache-control') || '') || Number(RegExp.$1) < 86400) throw new Error(`image cache-control ${img.headers.get('cache-control')}`);
    const html = await fetch(`${base2}/index.html`);
    eq(html.headers.get('cache-control'), 'no-cache', 'html cache-control');
  });
  app2.get('/api/sse', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write('event: token\ndata: {"text":"xin chao"}\n\n');
    setTimeout(() => res.end('event: done\ndata: {}\n\n'), 1500);
  });
  await check('chatbot SSE stream is not compressed or buffered (first token arrives before the end)', async () => {
    const r = await fetch(`${base2}/api/sse`, { headers: { 'Accept-Encoding': 'gzip' } });
    eq(r.headers.get('content-encoding'), null, 'content-encoding');
    const t0 = Date.now();
    const first = await r.body.getReader().read();
    if (Date.now() - t0 > 1000) throw new Error('first chunk waited for the end of the stream');
    if (!Buffer.from(first.value).toString().includes('xin chao')) throw new Error('first chunk content');
  });
  server2.close();

  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  if (failed) { console.log(`\ndeploy: ${failed} failed`); process.exit(1); }
  console.log('\ndeploy: all passed');
})();

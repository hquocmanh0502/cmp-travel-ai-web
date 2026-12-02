/**
 * Loi bao mat + tien tu dot review chung Claude/Codex (03/12/2026).
 * Chay tren DB tam cmp_test_* (cung cluster, tu xoa khi xong) - khong dung du lieu demo.
 *
 *   node tests/security.test.js
 */
require('dotenv').config({ quiet: true });
require('../config/db');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const express = require('express');
const assert = require('assert');
const { signToken, requireAuth, requireAdmin } = require('../middleware/auth');

const M = Object.fromEntries(['User', 'Tour', 'Hotel', 'Booking', 'Blog'].map(n => [n, require(`../models/${n}`)]));
const DB = `cmp_test_${Date.now()}`;
const days = (n) => new Date(Date.now() + n * 864e5);
let base, admin, adminToken, user, userToken, tour, hotel;

async function call(method, p, body, token = userToken, raw) {
  const res = await fetch(base + p, {
    method,
    headers: raw ? { Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw || (body && JSON.stringify(body))
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, json, text };
}

const departure = () => tour.availability[0];
const booking = (over = {}) => M.Booking.create({
  userId: user._id, tourId: tour._id, tourName: tour.name, hotelId: hotel._id, departureId: departure()._id,
  checkinDate: departure().startDate, checkoutDate: departure().endDate, departureDate: departure().startDate, adults: 2,
  rooms: { superior: 1 }, customerInfo: { fullName: 'A', email: 'a@example.com', phone: '1' },
  tourBaseCost: 1000, totalAmount: 1000, ...over
});
const setBalance = (n) => M.User.updateOne({ _id: user._id }, { $set: { 'wallet.balance': n, 'wallet.transactions': [] } });
const balance = async () => (await M.User.findById(user._id).lean()).wallet.balance;
const slots = async () => (await M.Tour.findById(tour._id).lean()).availability[0].availableSlots;

const uploadsDir = path.join(__dirname, '../uploads');

const cases = [
  ['upload: "../" in filename cannot delete files outside uploads/', async () => {
    const canary = path.join(__dirname, `../zz-canary-${Date.now()}.txt`);
    fs.writeFileSync(canary, 'x');
    try {
      const name = encodeURIComponent(`../${path.basename(canary)}`);
      const r = await call('DELETE', `/api/upload/upload/${name}`, null, adminToken);
      assert.strictEqual(r.status, 400, r.text);
      assert.ok(fs.existsSync(canary), 'file outside uploads/ was deleted');
    } finally { fs.rmSync(canary, { force: true }); }
  }],
  ['upload: a customer cannot delete uploaded images, an admin can', async () => {
    const f = path.join(uploadsDir, `tour-test-${Date.now()}.png`);
    fs.writeFileSync(f, 'x');
    try {
      const name = path.basename(f);
      assert.strictEqual((await call('DELETE', `/api/upload/upload/${name}`)).status, 403);
      assert.ok(fs.existsSync(f));
      assert.strictEqual((await call('DELETE', `/api/upload/upload/${name}`, null, adminToken)).status, 200);
      assert.ok(!fs.existsSync(f));
    } finally { fs.rmSync(f, { force: true }); }
  }],
  ['upload: stored extension comes from the image type, not the client file name', async () => {
    const form = new FormData();
    form.append('image', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.html');
    const r = await call('POST', '/api/upload/upload-single', null, userToken, form);
    assert.strictEqual(r.status, 200, r.text);
    const stored = r.json.filename || r.json.data?.filename;
    fs.rmSync(path.join(uploadsDir, stored), { force: true });
    assert.ok(stored.endsWith('.png'), `stored as ${stored}`);
  }],
  ['booking: owner is the signed-in user, never the userId sent in the form', async () => {
    const r = await call('POST', '/api/bookings', {
      userId: String(admin._id), tourId: String(tour._id), departureDate: departure().startDate,
      checkinDate: departure().startDate, adults: 1, rooms: { superior: 1 },
      customerInfo: { fullName: 'A', email: 'a@example.com', phone: '1' }
    });
    assert.ok([200, 201].includes(r.status), r.text);
    const saved = await M.Booking.findById(r.json.booking?._id || r.json.data?._id).lean();
    assert.strictEqual(String(saved.userId), String(user._id));
    await M.Booking.deleteOne({ _id: saved._id });
    await M.Tour.updateOne({ _id: tour._id, 'availability._id': departure()._id }, { $inc: { 'availability.$.availableSlots': 1 } });
  }],
  ['wallet pay: three clicks at once charge the booking once', async () => {
    await setBalance(5000);
    const b = await booking();
    const rs = await Promise.all([1, 2, 3].map(() => call('POST', `/api/bookings/${b._id}/pay-with-wallet`, { userId: String(user._id) })));
    assert.strictEqual(rs.filter(r => r.status === 200).length, 1, rs.map(r => r.status).join(','));
    assert.strictEqual(await balance(), 4000);
    const after = await M.Booking.findById(b._id).lean();
    assert.strictEqual(after.paymentStatus, 'paid');
    assert.ok(!after.paymentLockedAt, 'lock left behind');
  }],
  ['wallet pay: not enough money -> lock released, can pay after top-up', async () => {
    await setBalance(10);
    const b = await booking();
    assert.strictEqual((await call('POST', `/api/bookings/${b._id}/pay-with-wallet`, { userId: String(user._id) })).status, 400);
    await setBalance(1000);
    assert.strictEqual((await call('POST', `/api/bookings/${b._id}/pay-with-wallet`, { userId: String(user._id) })).status, 200);
    assert.strictEqual(await balance(), 0);
  }],
  ['trip pay: three clicks at once charge the trip once', async () => {
    await setBalance(5000);
    const tripId = `trip-${Date.now()}`;
    await booking({ tripId, tripOrder: 1 });
    await booking({ tripId, tripOrder: 2 });
    const rs = await Promise.all([1, 2, 3].map(() => call('POST', `/api/bookings/trip/${tripId}/pay-with-wallet`, {})));
    assert.strictEqual(rs.filter(r => r.status === 200).length, 1, rs.map(r => r.status).join(','));
    assert.strictEqual(await balance(), 3000);
  }],
  ['unpaid hold expires: old pending booking cancelled and seats returned; fresh, paid or paying ones kept', async () => {
    const { expireUnpaidBookings } = require('../services/bookingExpiryService');
    const start = await slots();
    await M.Tour.updateOne({ _id: tour._id, 'availability._id': departure()._id }, { $inc: { 'availability.$.availableSlots': -8 } });
    const old = await booking({ bookingDate: days(-4) });
    const fresh = await booking({ bookingDate: days(-0.1) });
    const paid = await booking({ bookingDate: days(-4), status: 'confirmed', paymentStatus: 'paid' });
    const paying = await booking({ bookingDate: days(-4), paymentLockedAt: new Date() });
    const n = await expireUnpaidBookings();
    assert.ok(n >= 1);
    assert.strictEqual((await M.Booking.findById(old._id)).status, 'cancelled');
    for (const b of [fresh, paid, paying]) assert.notStrictEqual((await M.Booking.findById(b._id)).status, 'cancelled');
    assert.strictEqual(await slots(), start - 6);
  }],
  ['blog: a draft cannot be opened by id', async () => {
    const mk = (status) => M.Blog.create({ title: `T ${status}`, content: 'c', excerpt: 'e', author: 'a', status, image: '/x.jpg', category: 'Travel Tips' });
    const draft = await mk('draft');
    const pub = await mk('published');
    assert.strictEqual((await call('GET', `/api/blogs/${draft._id}`)).status, 404);
    assert.strictEqual((await call('GET', `/api/blogs/${pub._id}`)).status, 200);
    assert.strictEqual((await M.Blog.findById(draft._id)).views || 0, 0);
  }],
  ['PayOS result page: reads PayOS params, not MoMo resultCode', async () => {
    const { payosOutcome } = require('../../frontend/js/payment-result');
    assert.strictEqual(payosOutcome({ code: '00', status: 'PAID', cancel: 'false', orderCode: '12' }), 'paid');
    assert.strictEqual(payosOutcome({ code: '00', status: 'CANCELLED', cancel: 'true', orderCode: '12' }), 'cancelled');
    assert.strictEqual(payosOutcome({ code: '00', status: 'PENDING', orderCode: '12' }), 'pending');
    assert.strictEqual(payosOutcome({ orderCode: '12' }, 'completed'), 'paid', 'server-verified status wins');
    assert.strictEqual(payosOutcome({ status: 'PAID', orderCode: '12' }, 'pending'), 'pending', 'URL cannot claim paid when server says pending');
    assert.strictEqual(payosOutcome({}), 'unknown');
  }],
  ['XSS: review and reply text is escaped before going into the page', async () => {
    const { escapeHtml } = require('../../frontend/js/html-escape');
    assert.strictEqual(escapeHtml(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
    assert.strictEqual(escapeHtml(null), '');
    const src = fs.readFileSync(path.join(__dirname, '../../frontend/js/detail.js'), 'utf8');
    for (const raw of ['${review.content?.text', '${reply.text}', '<h6>${review.userId?.fullName', '<strong>${displayName}</strong>']) {
      assert.ok(!src.includes(raw), `detail.js still renders ${raw} unescaped`);
    }
    const html = fs.readFileSync(path.join(__dirname, '../../frontend/detail.html'), 'utf8');
    assert.ok(html.indexOf('js/html-escape.js') > -1 && html.indexOf('js/html-escape.js') < html.indexOf('js/detail.js'));
  }],
  ['revenue: kept part of a partial refund still counts; legacy full refund counts 0', async () => {
    const { netRevenue } = require('../services/revenueMath');
    assert.strictEqual(netRevenue({ paymentStatus: 'paid', totalAmount: 1000 }), 1000);
    assert.strictEqual(netRevenue({ paymentStatus: 'refunded', totalAmount: 1000, refundAmount: 500 }), 500);
    assert.strictEqual(netRevenue({ paymentStatus: 'refunded', totalAmount: 1000 }), 0);
    assert.strictEqual(netRevenue({ paymentStatus: 'unpaid', totalAmount: 1000 }), 0);
  }],
  ['partial refund: booking stores refundAmount, dashboard revenue and profile spend keep the other half', async () => {
    const { cancelAndRefund } = require('../services/refundService');
    await M.Booking.deleteMany({});
    await setBalance(0);
    await booking({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'cmp_wallet', totalAmount: 1000 });
    const half = await booking({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'cmp_wallet', totalAmount: 1000, departureDate: days(20) });
    const r = await cancelAndRefund(half._id);
    assert.strictEqual(r.refundAmount, 500);
    assert.strictEqual((await M.Booking.findById(half._id).lean()).refundAmount, 500);
    const overview = await call('GET', '/api/admin/analytics/overview', null, adminToken);
    assert.strictEqual(overview.json.data.totalRevenue, 1500, overview.text.slice(0, 200));
    const stats = await call('GET', `/api/profile/${user._id}/stats`);
    assert.strictEqual(stats.json.stats.totalSpent, 1500, stats.text.slice(0, 200));
  }],
  ['no hard-coded http://localhost:3000 in web or dashboard; dashboard attaches token to same-origin /api', async () => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? (['node_modules', 'dist', 'assets', 'img', 'images'].includes(e.name) ? [] : walk(path.join(d, e.name)))
        : /\.(js|jsx|html)$/.test(e.name) ? [path.join(d, e.name)] : []);
    const roots = ['../../frontend', '../../travelie_dashboard/src'].map(r => path.join(__dirname, r));
    const hits = roots.flatMap(walk).filter(f => fs.readFileSync(f, 'utf8').includes('http://localhost:3000'));
    assert.deepStrictEqual(hits.map(f => path.relative(path.join(__dirname, '../..'), f)), []);
    const auth = fs.readFileSync(path.join(__dirname, '../../travelie_dashboard/src/utils/auth.js'), 'utf8');
    assert.ok(/window\.location\.origin/.test(auth), 'dashboard isApiRequest must accept same-origin /api');
    const vite = fs.readFileSync(path.join(__dirname, '../../travelie_dashboard/vite.config.js'), 'utf8');
    assert.ok(vite.includes("'/uploads'"), 'vite must proxy /uploads too');
  }],
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, autoIndex: false });
  assert(mongoose.connection.name.startsWith('cmp_test_'));
  let failed = 0;
  const log = console.log;
  let server;
  try {
    const mkUser = (n, role) => M.User.create({ username: n, email: `${n}@example.com`, password: 'x'.repeat(10), fullName: n, role });
    admin = await mkUser('admin', 'admin');
    user = await mkUser('user', 'user');
    [adminToken, userToken] = [signToken(admin), signToken(user)];
    hotel = await M.Hotel.create({
      name: 'H1', location: { address: 'x', city: 'Paris', country: 'France', coordinates: [0, 0] },
      details: { starRating: 3, priceRange: { min: 100, max: 150 }, mainImage: '/x.jpg' }
    });
    tour = await M.Tour.create({
      name: 'Paris', country: 'France', description: 'd', img: '/x.jpg', estimatedCost: 1000, duration: '5 days', durationDays: 5,
      type: 'international', pricing: { adult: 1000 }, location: { coordinates: [0, 0] }, status: 'active',
      selectedHotels: [hotel._id], hotelTiers: [{ level: 3, hotelId: hotel._id, hotelName: 'H1', surcharge: 0 }],
      availability: [{ startDate: days(60), endDate: days(64), availableSlots: 20 }]
    });

    require('../chat/ingestion_graph/graph').graph.invoke = async () => {};
    const app = express();
    app.use(express.json());
    app.use('/api/bookings', require('../routes/bookings'));
    app.use('/api/upload', requireAuth, require('../routes/upload'));
    app.use('/api/profile', require('../routes/profile'));
    app.use('/api/admin', requireAdmin, require('../routes/admin'));
    app.use('/api', require('../routes/index'));
    server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    console.log = () => {};
    console.warn = () => {};

    for (const [name, fn] of cases) {
      try { await fn(); log(`  ok    ${name}`); } catch (e) { failed++; log(`  FAIL  ${name}\n        ${e.stack.split('\n').slice(0, 8).join('\n        ')}`); }
    }
  } finally {
    server?.close();
    if (mongoose.connection.name === DB) {
      for (const c of await mongoose.connection.db.collections()) await c.drop();
    }
    await mongoose.disconnect();
  }
  log(failed ? `\n${failed} failed` : '\nsecurity: all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

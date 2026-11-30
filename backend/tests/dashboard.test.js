/**
 * Dashboard admin khop voi web. Chay that qua HTTP, trong DATABASE TAM rieng
 * (cmp_test_*), tu xoa khi xong - khong dung toi du lieu that.
 *   node tests/dashboard.test.js      (hoac: npm run test:dashboard)
 */
require('dotenv').config({ quiet: true });
require('../config/db');
const mongoose = require('mongoose');
const express = require('express');
const assert = require('assert');
const { signToken, requireAdmin, requireAuth } = require('../middleware/auth');
const { syncHotelTiers } = require('../services/hotelTierService');
const { pageByTrip, guideCostOf, tourCostOf } = require('../services/adminBookingList');
const { cancelAndRefund } = require('../services/refundService');

const M = Object.fromEntries(['User', 'Tour', 'Hotel', 'TourGuide', 'Booking', 'Comment', 'ReplyClassification']
  .map(n => [n, require(`../models/${n}`)]));
const DB = `cmp_test_${Date.now()}`;
const oid = () => new mongoose.Types.ObjectId();
const days = (n) => new Date(Date.now() + n * 864e5);
let base, admin, adminToken, user, userToken, tour, hotels, guide;

async function call(method, path, body, token = adminToken) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, json, text };
}

const booking = (over = {}) => M.Booking.create({
  userId: user._id, tourId: tour._id, tourName: tour.name, hotelId: hotels[0]._id,
  checkinDate: days(60), checkoutDate: days(64), departureDate: days(60), adults: 2,
  rooms: { superior: 1 }, customerInfo: { fullName: 'A', email: 'a@example.com', phone: '1' },
  tourBaseCost: 1000, totalAmount: 1000, ...over
});
const spent = async () => (await M.User.findById(user._id)).totalSpent;
const pay = (id, paymentStatus, more) => call('PUT', `/api/admin/bookings/${id}/payment`, { paymentStatus, ...more });

const cases = [
  ['mark paid: confirms booking, sets paid amount, counts spend once', async () => {
    const b = await booking();
    const r = await pay(b._id, 'paid');
    assert.strictEqual(r.status, 200, r.text);
    assert.strictEqual(r.json.data.status, 'confirmed');
    assert.strictEqual(r.json.data.paymentDetails.paidAmount, 1000);
    await pay(b._id, 'paid');
    assert.strictEqual(await spent(), 1000);
    const back = await pay(b._id, 'unpaid');
    assert.strictEqual(back.json.data.status, 'pending');
    assert.strictEqual(await spent(), 0);
  }],
  ['two admins mark paid at the same time -> spend counted once', async () => {
    const b = await booking();
    await Promise.all([pay(b._id, 'paid'), pay(b._id, 'paid')]);
    assert.strictEqual(await spent(), 1000);
    await pay(b._id, 'unpaid');
  }],
  ['"refunded" on a live booking refused; cancelled booking cannot be paid; partial amount checked', async () => {
    const b = await booking();
    assert.strictEqual((await pay(b._id, 'refunded')).status, 400);
    assert.strictEqual((await pay(b._id, 'partial', { paidAmount: 1000 })).status, 400);
    assert.strictEqual((await pay(b._id, 'partial', { paidAmount: 300 })).status, 200);
    await cancelAndRefund(b._id, { byAdmin: true });
    assert.strictEqual((await pay(b._id, 'paid')).status, 400);
  }],
  ['offline paid + cancelled -> "refunded" allowed, spend removed', async () => {
    const b = await booking();
    await pay(b._id, 'paid');
    await cancelAndRefund(b._id, { byAdmin: true });
    assert.strictEqual((await pay(b._id, 'refunded')).status, 200);
    assert.strictEqual(await spent(), 0);
  }],
  ['wallet payment: admin cannot edit it, cancelling returns the money', async () => {
    const b = await booking({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: 'cmp_wallet' });
    assert.strictEqual((await pay(b._id, 'refunded')).status, 400);
    assert.strictEqual((await pay(b._id, 'unpaid')).status, 400);
    const r = await call('PUT', `/api/admin/bookings/${b._id}/status`, { status: 'cancelled', reason: 'x' });
    assert.strictEqual(r.json.refundAmount, 1000);
    assert.strictEqual((await M.User.findById(user._id)).wallet.balance, 1000);
  }],
  ['revenue page and dashboard show the same number: paid bookings only, top-ups excluded, CSV works', async () => {
    await M.Booking.deleteMany({});
    await booking();
    await booking({ totalAmount: 700, paymentStatus: 'paid', status: 'confirmed', tourName: '=1+1, "x"' });
    await M.User.updateOne({ _id: user._id }, { $set: { 'wallet.transactions': [{ type: 'topup', amount: 5000, status: 'completed' }] } });
    const day = new Date().toISOString().slice(0, 10);
    const q = `?startDate=${day}&endDate=${day}`;
    const rev = (await call('GET', `/api/admin/revenue/stats${q}`)).json.data;
    const over = (await call('GET', '/api/admin/analytics/overview')).json.data;
    assert.strictEqual(rev.summary.totalRevenue, 700);
    assert.strictEqual(over.totalRevenue, 700);
    assert.strictEqual(rev.timeline[0].totalRevenue, 700);
    assert.strictEqual(rev.summary.totalTopupDeposits, 5000);
    assert.strictEqual(over.topTours[0].revenue, 700);
    const csv = await call('GET', `/api/admin/revenue/export${q}`);
    assert.strictEqual(csv.status, 200, csv.text);
    assert(csv.text.includes(`"'=1+1, ""x"""`), csv.text);
  }],
  ['booking list keeps a Smart Tour trip together, in order, with a full summary even when filtered', async () => {
    await M.Booking.deleteMany({});
    await booking({ tripId: 'trip-1', tripOrder: 1, tourName: 'A', totalAmount: 100 });
    await booking({ tourName: 'single' });
    await booking({ tripId: 'trip-1', tripOrder: 2, tourName: 'B', totalAmount: 200, status: 'confirmed', paymentStatus: 'paid' });
    const p1 = (await call('GET', '/api/admin/bookings?limit=1&page=1')).json.data;
    assert.deepStrictEqual(p1.bookings.map(b => b.tourName), ['A', 'B']);
    assert.strictEqual(p1.pagination.totalPages, 2);
    assert.strictEqual(p1.bookings[0].tourLocation, `${tour.name}, France`);
    const f = (await call('GET', '/api/admin/bookings?status=confirmed')).json.data.bookings;
    assert.strictEqual(f.length, 1);
    assert.deepStrictEqual([f[0].trip.route, f[0].trip.total, f[0].trip.paid], ['A → B', 300, 1]);
    const d = (await call('GET', `/api/admin/bookings/${f[0]._id}`)).json.data;
    assert.strictEqual(d.trip.stops.length, 2);
  }],
  ['export has tour date, guests, price', async () => {
    const d = (await call('GET', '/api/admin/export/full-data')).json.data;
    assert(d.bookings[0].tourDate && d.bookings[0].numberOfGuests === 2);
    assert.strictEqual(d.tours[0].price, 1000);
  }],
  ['add hotel works with the dashboard payload; duplicate and incomplete are refused', async () => {
    const body = { name: 'New (Hotel)', location: { address: 'x', city: 'Paris', country: 'France', coordinates: [0, 0] },
      details: { starRating: 4, priceRange: { min: 50, max: 90 }, mainImage: '/x.jpg' } };
    assert.strictEqual((await call('POST', '/api/admin/hotels', body)).status, 201);
    assert.strictEqual((await call('POST', '/api/admin/hotels', body)).status, 400);
    assert.strictEqual((await call('POST', '/api/admin/hotels', { name: 'x' })).status, 400);
    assert.strictEqual((await call('POST', '/api/admin/hotels', {})).status, 400);
  }],
  ['hotel / guide in use cannot be turned off or deleted; unused can', async () => {
    assert.strictEqual((await call('DELETE', `/api/admin/hotels/${hotels[0]._id}`)).status, 409);
    assert.strictEqual((await call('PATCH', `/api/admin/hotels/${hotels[0]._id}/status`, { status: 'inactive' })).status, 409);
    assert.strictEqual((await call('PUT', `/api/admin/hotels/${hotels[0]._id}`, { status: 'inactive' })).status, 409);
    assert.strictEqual((await call('PATCH', `/api/admin/hotels/${hotels[2]._id}/status`, { status: 'inactive' })).status, 200);
    assert.strictEqual((await call('DELETE', `/api/admin/tour-guides/${guide._id}`)).status, 409);
    assert.strictEqual((await call('PUT', `/api/admin/tour-guides/${guide._id}`, { status: 'on-leave' })).status, 409);
    assert.strictEqual((await call('PUT', `/api/admin/tour-guides/${guide._id}`, { status: 'active', bio: 'new' })).status, 200);
  }],
  ['changing tour hotels updates the surcharge table', async () => {
    const r = await call('PUT', `/api/admin/tours/${tour._id}`, { selectedHotels: [hotels[0]._id, hotels[1]._id] });
    assert.strictEqual(r.status, 200, r.text);
    const tiers = (await M.Tour.findById(tour._id).lean()).hotelTiers;
    assert.deepStrictEqual(tiers.map(t => t.surcharge), [0, 400]); // (200-100) x 4 dem
    assert.deepStrictEqual(syncHotelTiers([{ hotelId: 1, surcharge: 90, level: 4 }], [{ _id: 1, name: 'x' }], 5).map(t => t.surcharge), [0]);
    assert.deepStrictEqual(syncHotelTiers([], [], 5), []);
  }],
  ['inactive / draft tour: hidden from list, detail, compare and booking', async () => {
    for (const status of ['draft', 'inactive']) {
      await M.Tour.updateOne({ _id: tour._id }, { status });
      assert.strictEqual((await call('GET', '/api/tours', null, null)).json.length, 0);
      assert.strictEqual((await call('GET', `/api/tours/${tour._id}`, null, null)).status, 404);
      const r = await call('POST', '/api/bookings', { userId: user._id, tourId: tour._id, checkinDate: '2030-01-01', adults: 1 }, userToken);
      assert.strictEqual(r.json.code, 'TOUR_INACTIVE');
    }
    await M.Tour.updateOne({ _id: tour._id }, { status: 'active' });
  }],
  ['public tour does not expose private guide data', async () => {
    const g = (await call('GET', `/api/tours/${tour._id}`, null, null)).json.assignedGuide[0];
    assert.strictEqual(g.name, 'Guide');
    ['email', 'phone', 'salary', 'emergencyContact', 'address', 'dateOfBirth'].forEach(k => assert(!(k in g), k));
  }],
  ['review status decides visibility and tour rating', async () => {
    const mk = (rating, status) => M.Comment.create({ tourId: tour._id, userId: user._id, content: { text: 'x', rating }, moderation: { status } });
    await mk(5, 'approved');
    const bad = await mk(1, 'pending');
    const list = async () => (await call('GET', `/api/comments?tourId=${tour._id}`, null, null)).json.length;
    const stat = async () => (await call('GET', `/api/comments/stats?tourId=${tour._id}`, null, null)).json.average;
    assert.deepStrictEqual([await list(), await stat()], [1, 5]);
    await call('PUT', `/api/admin/reviews/${bad._id}/status`, { status: 'approved' });
    assert.deepStrictEqual([await list(), await stat(), (await M.Tour.findById(tour._id)).rating], [2, 3, 3]);
    await call('PUT', `/api/admin/reviews/${bad._id}/status`, { status: 'rejected' });
    assert.deepStrictEqual([await list(), (await M.Tour.findById(tour._id)).rating], [1, 5]);
  }],
  ['reply rejected by admin disappears, approving brings it back even if the AI was sure it is spam; admin reply always shows', async () => {
    const c = await M.Comment.findOne({ 'moderation.status': 'approved' });
    c.replies.push({ text: 'r', userId: user._id, moderation: { status: 'approved' } }, { text: 'admin', isAdmin: true });
    await c.save();
    const rc = await M.ReplyClassification.create({ replyId: c.replies[0]._id, content: 'r', classification: { isSpam: true, label: 'spam', confidence: 0.99 } });
    const texts = async () => (await call('GET', `/api/comments?tourId=${tour._id}`, null, null)).json[0].replies.map(r => r.text);
    await call('PUT', `/api/admin/replies/${rc._id}/reject`, {});
    assert.deepStrictEqual(await texts(), ['admin']);
    await call('PUT', `/api/admin/replies/${rc._id}/approve`, {});
    assert.deepStrictEqual(await texts(), ['r', 'admin']);
    assert.strictEqual(String((await M.ReplyClassification.findById(rc._id)).moderation.reviewedBy), String(admin._id));
  }],
  ['newsletter admin and booking stats need an admin token', async () => {
    for (const t of [null, userToken]) {
      for (const [m, p] of [['GET', '/admin/subscriptions'], ['GET', '/admin/export'], ['POST', '/admin/bulk-action'], ['DELETE', `/admin/subscriptions/${oid()}`]]) {
        assert([401, 403].includes((await call(m, `/api/newsletter${p}`, m === 'POST' ? {} : undefined, t)).status), p);
      }
      assert([401, 403].includes((await call('GET', '/api/bookings/stats/summary', undefined, t)).status));
    }
    assert.strictEqual((await call('GET', '/api/newsletter/admin/subscriptions')).status, 200);
  }],
  ['blocking a user / demoting an admin kills existing tokens at once', async () => {
    assert.strictEqual((await call('GET', '/me', undefined, userToken)).status, 200);
    await M.User.updateOne({ _id: user._id }, { blocked: true });
    assert.strictEqual((await call('GET', '/me', undefined, userToken)).status, 403);
    await M.User.updateOne({ _id: admin._id }, { role: 'user' });
    assert.strictEqual((await call('GET', `/api/bookings/user/${user._id}`)).status, 403);
    assert.strictEqual((await call('GET', '/me', undefined, 'bad')).status, 401);
  }],
  ['guide fee = the part of the price not in other lines; old bookings without data = 0', () => {
    assert.strictEqual(guideCostOf({ vipDiscount: { originalAmount: 1500 }, tourBaseCost: 1000, accommodationCost: 200, servicesCost: 50 }), 250);
    assert.strictEqual(guideCostOf({ tourBaseCost: 1000 }), 0);
    assert.strictEqual(tourCostOf({ tourBaseCost: 5500, totalAmount: 16500 }), 16500);
    assert.strictEqual(tourCostOf({ tourBaseCost: 1000, totalAmount: 950, vipDiscount: { originalAmount: 1000 } }), 1000);
    assert.deepStrictEqual(pageByTrip([], 1, 10), { totalPages: 0, rows: [] });
  }]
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
    hotels = await M.Hotel.create([[100, 'H1'], [200, 'H2'], [300, 'H3']].map(([min, name]) => ({
      name, location: { address: 'x', city: 'Paris', country: 'France', coordinates: [0, 0] },
      details: { starRating: 3, priceRange: { min, max: min + 50 }, mainImage: '/x.jpg' }
    })));
    guide = await M.TourGuide.create({ name: 'Guide', email: 'g@example.com', phone: '1', bio: 'b', salary: { baseRate: 5 } });
    tour = await M.Tour.create({
      name: 'Paris', country: 'France', description: 'd', img: '/x.jpg', estimatedCost: 1000, duration: '5 days', durationDays: 5,
      type: 'international', pricing: { adult: 1000 }, location: { coordinates: [0, 0] }, assignedGuide: [guide._id],
      selectedHotels: [hotels[0]._id], hotelTiers: [{ level: 3, hotelId: hotels[0]._id, hotelName: 'H1', surcharge: 0 }]
    });

    // reindex chatbot sau khi luu tour chay nen va goi OpenAI -> thay bang ham rong
    require('../chat/ingestion_graph/graph').graph.invoke = async () => {};
    const app = express();
    app.use(express.json());
    app.use('/api/admin', requireAdmin);
    app.use('/api/admin/reviews', require('../routes/admin-reviews-new'));
    app.use('/api/admin/hotels', require('../routes/admin-hotels'));
    app.use('/api/admin/revenue', require('../routes/revenue'));
    app.use('/api/admin', require('../routes/tour-guides'));
    app.use('/api/admin', require('../routes/admin'));
    app.use('/api/admin', require('../routes/admin-reply-moderation'));
    app.use('/api/newsletter', require('../routes/newsletter'));
    app.use('/api/bookings', require('../routes/bookings'));
    app.use('/api/comments', require('../routes/comments'));
    app.get('/me', requireAuth, (req, res) => res.json({ ok: true }));
    app.use('/api', require('../routes/index'));
    server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    console.log = () => {};

    for (const [name, fn] of cases) {
      try { await fn(); log(`  ok    ${name}`); } catch (e) { failed++; log(`  FAIL  ${name}\n        ${e.stack.split('\n').slice(0, 12).join('\n        ')}`); }
    }
  } finally {
    server?.close();
    if (mongoose.connection.name === DB) {
      // Tai khoan Atlas khong co quyen dropDatabase; het collection thi DB tu bien mat
      for (const c of await mongoose.connection.db.collections()) await c.drop();
    }
    await mongoose.disconnect();
  }
  log(failed ? `\n${failed} failed` : '\ndashboard: all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

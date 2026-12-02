/**
 * Du lieu mo phong cho ML dashboard: ~300 khach, ~1.200 booking trong 18 thang,
 * vi + hang VIP nhat quan. Thay toan bo booking/danh gia SEED-REVIEW cu.
 * Thiet ke: docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md
 *
 * Chay (tu thu muc backend):
 *   node scripts/seed-ml-data.js --dry-run      # chi in tom tat, khong ghi
 *   node scripts/seed-ml-data.js                # sao luu -> don -> ghi
 *   node scripts/seed-ml-data.js --clean        # chi don du lieu SEED-ML, tra ghe
 * Tuy chon: --now=YYYY-MM-DD (mac dinh hom nay), --seed=20261202
 * Sau do: node scripts/seed-ml-reviews.js (danh gia).
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Booking = require('../models/Booking');
const Tour = require('../models/Tour');
const { rng, intBetween } = require('./seed-ml/random');
const { planCustomers, planBookings, DAY } = require('./seed-ml/plan');
const { priceBookings, walletFor } = require('./seed-ml/money');
const { SEED_TAG, SEED_EMAIL, SEED_BOOKINGS, LEDGER, backup, insertRaw, cleanSeedMl, takeSlots, seatsToRelease } = require('./seed-ml/db');
const { bookingDoc } = require('./seed-ml/docs');
const { refreshTourRating } = require('../services/reviewService');
const { calculateVIPLevel } = require('../services/vipService');

const arg = (name, def) => (process.argv.find(a => a.startsWith(`--${name}=`)) || '').split('=')[1] || def;
const dryRun = process.argv.includes('--dry-run');
const cleanOnly = process.argv.includes('--clean');
const NOW = arg('now') ? new Date(`${arg('now')}T12:00:00Z`) : new Date();
const SEED = Number(arg('seed', '20261202'));
const TOTAL_CUSTOMERS = 300;
const PERSONAS_FILE = path.join(__dirname, '..', 'ml', 'segments', 'data', 'personas.json');

const ym = d => d.toISOString().slice(0, 7);
const usd = n => '$' + Math.round(n).toLocaleString('en-US');

function summary(customers, priced) {
  const paid = priced.filter(b => b.paymentStatus === 'paid');
  const byMonth = {};
  for (const b of paid) byMonth[ym(b.bookingDate)] = (byMonth[ym(b.bookingDate)] || 0) + b.totalAmount;
  const age = b => (NOW - b.bookingDate) / DAY;
  const recent = priced.filter(b => age(b) < 30).length;
  const prev = priced.filter(b => age(b) >= 30 && age(b) < 60).length;
  const status = priced.reduce((m, b) => ((m[b.status] = (m[b.status] || 0) + 1), m), {});
  const vip = {};
  customers.forEach((c, i) => {
    const lvl = walletFor(priced.filter(b => b.customerIdx === i)).membershipLevel;
    vip[lvl] = (vip[lvl] || 0) + 1;
  });
  console.log(`Khách: ${customers.length} (mới ${customers.filter(c => !c.userId).length})  Booking: ${priced.length}`);
  console.log('Trạng thái:', JSON.stringify(status), ` hủy ${(100 * (status.cancelled || 0) / priced.length).toFixed(1)}%`);
  console.log(`30 ngày gần nhất / 30 ngày trước: ${recent}/${prev} = ${(recent / prev).toFixed(3)}`);
  console.log('Hạng VIP:', JSON.stringify(vip));
  console.log('Doanh thu theo tháng (đã thanh toán):');
  for (const m of Object.keys(byMonth).sort().slice(-12)) console.log(`  ${m}  ${usd(byMonth[m]).padStart(9)}`);
}

/** --dry-run: cong lai ghe ma lan chay truoc dang giu (theo ledger), khong ghi DB. */
/** --dry-run: cong lai (trong bo nho) so ghe ma --clean se tra: ledger cu + booking seed dang giu cho. */
async function restoreForDryRun(db, tours) {
  const byDep = new Map();
  const add = (dep, n) => byDep.set(String(dep), (byDep.get(String(dep)) || 0) + n);
  if (fs.existsSync(LEDGER)) for (const r of JSON.parse(fs.readFileSync(LEDGER, 'utf8'))) add(r.departureId, r.taken);
  const seed = await db.collection('bookings').find(SEED_BOOKINGS, { projection: { tourId: 1, departureId: 1, status: 1, seedMl: 1 } }).toArray();
  for (const r of seatsToRelease(seed)) add(r.departureId, r.seats);
  for (const t of tours) for (const a of t.availability || []) a.availableSlots += byDep.get(String(a._id)) || 0;
}

async function main() {
  await connectDB();
  const db = mongoose.connection.db;

  if (cleanOnly) {
    if (!dryRun) {
      const b = await backup(db); console.log('Sao lưu:', b.dir);
      for (const t of await cleanSeedMl(db)) await refreshTourRating(t);
    }
    return;
  }

  // Don TRUOC khi lap ke hoach: ghe dang bi lan chay truoc giu phai duoc tra lai,
  // neu khong ke hoach se khac nhau giua cac lan chay. --dry-run khong ghi nen
  // cong tra ghe theo ledger ngay trong bo nho.
  if (!dryRun) {
    const b = await backup(db);
    console.log(`Sao lưu: ${b.dir} ${JSON.stringify(b.counts)}`);
    for (const t of await cleanSeedMl(db)) await refreshTourRating(t);
  }
  const tours = await Tour.find({}).lean();
  if (dryRun) await restoreForDryRun(db, tours);
  const toursById = new Map(tours.map(t => [String(t._id), t]));
  const existing = await User.find({ role: { $ne: 'admin' }, email: { $not: SEED_EMAIL } }, 'fullName email createdAt').sort({ _id: 1 }).lean(); // _id: thu tu khong doi khi script lui createdAt
  const customers = planCustomers({ existingUsers: existing, total: TOTAL_CUSTOMERS, now: NOW, rnd: rng(SEED) });
  const priced = priceBookings(planBookings({ customers, tours, now: NOW, rnd: rng(SEED + 1) }), toursById);
  summary(customers, priced);
  if (dryRun) { console.log('\n--dry-run: không ghi gì.'); return; }

  // 1. Khach moi (mat khau ngau nhien da bam - khong dang nhap duoc)
  const rnd = rng(SEED + 2);
  const hash = await bcrypt.hash('Seed-' + Math.random().toString(36).slice(2) + '!', 10);
  const fresh = customers.filter(c => !c.userId);
  const newUsers = await insertRaw(User, fresh.map(c => ({
    username: c.email.split('@')[0],
    email: c.email,
    password: hash,
    fullName: c.name,
    phone: `09${intBetween(rnd, 10000000, 99999999)}`,
    verified: rnd() < 0.85, // phan lon khach da xac minh email (the 'Verified users' tren dashboard)
    createdAt: c.createdAt,
    updatedAt: c.createdAt
  })));
  fresh.forEach((c, i) => { c.userId = newUsers[i]._id; });
  // Nguoi dung cu: lui createdAt neu kieu hanh vi can lich su dai hon
  for (const c of customers.slice(0, existing.length)) {
    await User.collection.updateOne({ _id: c.userId }, { $min: { createdAt: c.createdAt } });
  }

  // 2. Booking
  const docs = priced.map(p => bookingDoc(p, customers[p.customerIdx], toursById.get(String(p.tourId))));
  const inserted = await insertRaw(Booking, docs, m => {
    const v = m.validateRoomCapacity();
    if (!v.isValid) throw new Error(v.error);
    m.roomValidation = { totalGuests: v.totalGuests, totalRooms: v.totalRooms, maxCapacity: v.maxCapacity, isValid: true, validatedAt: m.bookingDate };
  });
  const slots = await takeSlots(db, inserted);
  if (slots.failed) console.warn(`⚠️ ${slots.failed} booking không trừ được ghế (chuyến hết chỗ giữa chừng).`);

  // 3. Vi + VIP (giao dich danh dau reference = SEED_TAG de --clean go ra)
  for (let i = 0; i < customers.length; i++) {
    const mine = priced.map((p, k) => ({ ...p, _id: inserted[k]._id })).filter(p => p.customerIdx === i);
    const w = walletFor(mine);
    const realSpent = await Booking.aggregate([
      { $match: { userId: customers[i].userId, paymentStatus: 'paid', 'seedMl.tag': { $ne: SEED_TAG } } },
      { $group: { _id: null, s: { $sum: '$totalAmount' }, n: { $sum: 1 } } }
    ]);
    const totalSpent = w.totalSpent + (realSpent[0]?.s || 0);
    const totalBookings = mine.filter(p => p.paymentStatus === 'paid').length + (realSpent[0]?.n || 0);
    // Nguyen tu: them giao dich + cong so du, khong ghi de mang giao dich that
    await User.collection.updateOne({ _id: customers[i].userId }, {
      $push: { 'wallet.transactions': { $each: w.transactions.map(t => ({ ...t, reference: SEED_TAG })) } },
      $inc: { 'wallet.balance': w.balance },
      $set: {
        totalSpent,
        totalBookings,
        membershipLevel: calculateVIPLevel(totalSpent),
        vipSince: w.vipSince
      }
    });
  }

  fs.mkdirSync(path.dirname(PERSONAS_FILE), { recursive: true });
  fs.writeFileSync(PERSONAS_FILE, JSON.stringify(customers.map(c => ({ userId: String(c.userId), persona: c.persona })), null, 0).replace(/},/g, '},\n'));
  console.log(`Đã ghi: ${newUsers.length} khách mới, ${inserted.length} booking, trừ ghế ${slots.seats} ở ${slots.departures} chuyến.`);
  await mongoose.disconnect();

  // 4. Suy so thich / hanh vi tu lich su booking moi
  execFileSync(process.execPath, [path.join(__dirname, 'seed-user-behavior.js'), '--only-seed'], { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log('Đã cập nhật sở thích người dùng (seed-user-behavior.js).');
}

main()
  .catch(e => { console.error(e); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());

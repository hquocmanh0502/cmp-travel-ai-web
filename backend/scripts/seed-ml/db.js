// Ghi DB cho du lieu mo phong ML: sao luu, ghi tho (giu ngay qua khu), don.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const { EJSON } = mongoose.mongo.BSON;
const SEED_TAG = 'SEED-ML';
const OLD_TAG = 'SEED-REVIEW';
const SEED_EMAIL = /@seed\.cmptravel\.test$/;
const BACKUP_ROOT = path.join(__dirname, '..', '..', 'backups');
const LEDGER = path.join(BACKUP_ROOT, 'slots-ledger.json');

/** Sao luu users, bookings, comments, tours (_id + availability) ra backups/<thoi diem>/. */
async function backup(db) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const dir = path.join(BACKUP_ROOT, stamp);
  fs.mkdirSync(dir, { recursive: true });
  const dump = async (name, projection) => {
    const docs = await db.collection(name).find({}, projection ? { projection } : {}).toArray();
    fs.writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, { relaxed: false }));
    return docs.length;
  };
  const counts = {
    users: await dump('users'),
    bookings: await dump('bookings'),
    comments: await dump('comments'),
    tours: await dump('tours', { availability: 1, rating: 1, analytics: 1 })
  };
  return { dir, counts };
}

/**
 * Kiem tra bang schema roi ghi thang vao collection: Model.create() se ghi de
 * createdAt bang thoi diem hien tai, con du lieu nay can ngay trong qua khu.
 * beforeInsert(doc) thay cho cac hook pre('save') bi bo qua.
 */
async function insertRaw(Model, docs, beforeInsert) {
  const out = [];
  for (const d of docs) {
    const m = new Model(d);
    if (beforeInsert) beforeInsert(m);
    await m.validate();
    const o = m.toObject({ depopulate: true });
    // Giu dung ngay da dat (schema default co the da ghi de)
    for (const k of ['createdAt', 'updatedAt']) if (d[k]) o[k] = d[k];
    // Truong noi bo ngoai schema (vd. nhan seed) - schema strict se bo neu dua qua Model
    if (d._raw) Object.assign(o, d._raw);
    out.push(o);
  }
  for (let i = 0; i < out.length; i += 500) {
    await Model.collection.insertMany(out.slice(i, i + 500), { ordered: true });
  }
  return out;
}

// Booking mo phong: nhan noi bo seedMl.tag (moi) hoac ghi chu SEED-ML / SEED-REVIEW (du lieu cu, truoc khi co nhan)
const SEED_BOOKINGS = { $or: [{ 'seedMl.tag': SEED_TAG }, { 'customerInfo.specialRequests': { $in: [SEED_TAG, OLD_TAG] } }] };
const HOLDING = ['confirmed', 'pending'];
const oid = id => new mongoose.Types.ObjectId(String(id));

/**
 * Ghe can tra khi don: chi booking seed CON giu cho (confirmed/pending) va da tru ghe
 * thanh cong (seedMl.seats > 0). Booking ma app da huy thi app da tra ghe roi.
 */
function seatsToRelease(bookings) {
  return bookings
    .filter(b => b.departureId && HOLDING.includes(b.status) && b.seedMl?.seats > 0)
    .map(b => ({ bookingId: b._id, tourId: b.tourId, departureId: b.departureId, seats: b.seedMl.seats }));
}

/**
 * Giao dich vi can go: do script ghi (reference = SEED_TAG) va do app ghi cho booking seed
 * (vd. hoan tien khi khach huy: reference = id booking). net = so du ma cac giao dich do da cong.
 */
function walletRemoval(transactions, seedBookingIds) {
  const refs = new Set();
  let net = 0;
  for (const t of transactions || []) {
    if (t.reference !== SEED_TAG && !seedBookingIds.has(String(t.reference))) continue;
    refs.add(String(t.reference));
    net += t.type === 'payment' ? -t.amount : t.amount;
  }
  return { references: [...refs], net };
}

const incSlots = (db, tourId, departureId, n, extra = {}) => db.collection('tours').updateOne(
  { _id: oid(tourId) },
  { $inc: { 'availability.$[a].availableSlots': n } },
  { arrayFilters: [{ 'a._id': oid(departureId), ...extra }] }
);

/**
 * Xoa du lieu SEED-ML (va SEED-REVIEW cu). Tra ghe theo TUNG booking: xoa booking truoc,
 * xoa thanh cong moi cong ghe -> chay lai sau khi dung giua chung khong tra hai lan
 * (te nhat: thieu ghe cua mot booking, khong bao gio du ghe).
 * @returns {string[]} id tour co danh gia seed bi xoa (de tinh lai diem)
 */
async function cleanSeedMl(db, { log = console.log } = {}) {
  const commentFilter = { 'verified.bookingId': { $regex: `^(${SEED_TAG}|${OLD_TAG})` } };
  const touched = await db.collection('comments').distinct('tourId', commentFilter);
  const comments = await db.collection('comments').deleteMany(commentFilter);

  const seed = await db.collection('bookings').find(SEED_BOOKINGS, { projection: { tourId: 1, departureId: 1, status: 1, seedMl: 1 } }).toArray();
  const seedIds = new Set(seed.map(b => String(b._id)));
  let restored = 0;
  for (const r of seatsToRelease(seed)) {
    const del = await db.collection('bookings').deleteOne({ _id: r.bookingId });
    if (del.deletedCount) { await incSlots(db, r.tourId, r.departureId, r.seats); restored += r.seats; }
  }
  // Du lieu cu (truoc khi co seedMl.seats): ghe ghi trong ledger file
  if (fs.existsSync(LEDGER)) {
    for (const r of JSON.parse(fs.readFileSync(LEDGER, 'utf8'))) {
      await incSlots(db, r.tourId, r.departureId, r.taken);
      restored += r.taken;
    }
    fs.unlinkSync(LEDGER);
  }
  await db.collection('bookings').deleteMany(SEED_BOOKINGS);

  // Vi: go giao dich seed + giao dich app tao cho booking seed; cap nhat nguyen tu ($inc)
  const holders = await db.collection('users').find(
    { 'wallet.transactions.reference': { $in: [SEED_TAG, ...seedIds] } }, { projection: { 'wallet.transactions': 1 } }).toArray();
  for (const u of holders) {
    const { references, net } = walletRemoval(u.wallet.transactions, seedIds);
    await db.collection('users').updateOne({ _id: u._id }, {
      $pull: { 'wallet.transactions': { reference: { $in: references } } },
      $inc: { 'wallet.balance': -net }
    });
    // Khach da tieu tien mo phong -> khong de so du am
    await db.collection('users').updateOne({ _id: u._id, 'wallet.balance': { $lt: 0 } }, { $set: { 'wallet.balance': 0 } });
  }
  const users = await db.collection('users').deleteMany({ email: { $regex: SEED_EMAIL.source } });
  log(`Đã dọn: ${seed.length} booking, ${comments.deletedCount} đánh giá, ${users.deletedCount} khách mô phỏng, ${holders.length} ví, trả lại ${restored} ghế.`);
  return touched;
}

/**
 * Tru ghe cho tung booking giu cho (confirmed / pending): chi tru khi con du ghe, tru
 * thanh cong moi ghi seedMl.seats vao booking (--clean tra dung so do).
 * @returns {{ seats: number, departures: number, failed: number }}
 */
async function takeSlots(db, bookings) {
  let seats = 0, failed = 0;
  const deps = new Set();
  for (const b of bookings) {
    if (!b.departureId || !HOLDING.includes(b.status)) continue;
    const n = b.adults + b.children;
    const r = await incSlots(db, b.tourId, b.departureId, -n, { 'a.availableSlots': { $gte: n } });
    if (!r.modifiedCount) { failed++; continue; }
    await db.collection('bookings').updateOne({ _id: b._id }, { $set: { 'seedMl.seats': n } });
    seats += n;
    deps.add(`${b.tourId}|${b.departureId}`);
  }
  return { seats, departures: deps.size, failed };
}

module.exports = { SEED_TAG, OLD_TAG, SEED_EMAIL, SEED_BOOKINGS, LEDGER, backup, insertRaw, cleanSeedMl, takeSlots, seatsToRelease, walletRemoval };

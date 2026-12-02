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
    out.push(o);
  }
  for (let i = 0; i < out.length; i += 500) {
    await Model.collection.insertMany(out.slice(i, i + 500), { ordered: true });
  }
  return out;
}

/** Xoa du lieu SEED-ML (va SEED-REVIEW cu), tra lai ghe theo ledger. */
async function cleanSeedMl(db, { log = console.log } = {}) {
  const tagged = { 'customerInfo.specialRequests': { $in: [SEED_TAG, OLD_TAG] } };
  const comments = await db.collection('comments').deleteMany({ 'verified.bookingId': { $regex: `^(${SEED_TAG}|${OLD_TAG})` } });
  const bookings = await db.collection('bookings').deleteMany(tagged);
  const users = await db.collection('users').deleteMany({ email: { $regex: SEED_EMAIL.source } });
  // Bo giao dich vi do script ghi (danh dau reference = SEED_TAG), tra lai so du
  const holders = await db.collection('users').find({ 'wallet.transactions.reference': SEED_TAG }, { projection: { wallet: 1 } }).toArray();
  for (const u of holders) {
    const net = u.wallet.transactions.filter(t => t.reference === SEED_TAG)
      .reduce((s, t) => s + (t.type === 'payment' ? -t.amount : t.amount), 0);
    await db.collection('users').updateOne({ _id: u._id }, {
      $pull: { 'wallet.transactions': { reference: SEED_TAG } },
      $set: { 'wallet.balance': Math.max(0, (u.wallet.balance || 0) - net) }
    });
  }
  let restored = 0;
  if (fs.existsSync(LEDGER)) {
    for (const r of JSON.parse(fs.readFileSync(LEDGER, 'utf8'))) {
      await db.collection('tours').updateOne(
        { _id: new mongoose.Types.ObjectId(r.tourId) },
        { $inc: { 'availability.$[a].availableSlots': r.taken } },
        { arrayFilters: [{ 'a._id': new mongoose.Types.ObjectId(r.departureId) }] }
      );
      restored += r.taken;
    }
    fs.unlinkSync(LEDGER);
  }
  log(`Đã dọn: ${bookings.deletedCount} booking, ${comments.deletedCount} đánh giá, ${users.deletedCount} khách mô phỏng, ${holders.length} ví, trả lại ${restored} ghế.`);
}

/** Tru ghe cho cac booking giu cho (confirmed / pending), ghi ledger de --clean tra lai. */
async function takeSlots(db, bookings) {
  const taken = new Map();
  for (const b of bookings) {
    if (!b.departureId || !['confirmed', 'pending'].includes(b.status)) continue;
    const key = `${b.tourId}|${b.departureId}`;
    taken.set(key, (taken.get(key) || 0) + b.adults + b.children);
  }
  const ledger = [];
  for (const [key, n] of taken) {
    const [tourId, departureId] = key.split('|');
    await db.collection('tours').updateOne(
      { _id: new mongoose.Types.ObjectId(tourId) },
      { $inc: { 'availability.$[a].availableSlots': -n } },
      { arrayFilters: [{ 'a._id': new mongoose.Types.ObjectId(departureId) }] }
    );
    ledger.push({ tourId, departureId, taken: n });
  }
  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
  fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
  return ledger;
}

module.exports = { SEED_TAG, OLD_TAG, SEED_EMAIL, LEDGER, backup, insertRaw, cleanSeedMl, takeSlots };

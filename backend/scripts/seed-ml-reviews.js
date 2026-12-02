/**
 * Danh gia mo phong cho ML phan tich cam xuc theo khia canh: ~70% booking
 * SEED-ML da hoan thanh co mot danh gia; van ban do Gemini viet (dem trong
 * ml/reviews/data/generated.jsonl - chay lai khong goi Gemini).
 * Chay SAU scripts/seed-ml-data.js. Thiet ke: docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md
 *
 *   node scripts/seed-ml-reviews.js --dry-run         # so luong du kien, phan thieu trong dem
 *   node scripts/seed-ml-reviews.js --generate-only   # chi goi Gemini lam day dem
 *   node scripts/seed-ml-reviews.js                   # (sinh neu thieu) + ghi vao DB
 * Can CHAT_PROVIDER=gemini + GEMINI_API_KEY khi dem con thieu.
 */
require('dotenv').config({ quiet: true });
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const config = require('../chat/shared/configuration');
const Comment = require('../models/Comment');
const { rng, pick } = require('./seed-ml/random');
const { planReviews, generateTexts } = require('./seed-ml/reviews');
const { SEED_TAG, backup, insertRaw } = require('./seed-ml/db');

const DAY = 86400000;
const arg = (name, def) => (process.argv.find(a => a.startsWith(`--${name}=`)) || '').split('=')[1] || def;
const dryRun = process.argv.includes('--dry-run');
const generateOnly = process.argv.includes('--generate-only');
const NOW = arg('now') ? new Date(`${arg('now')}T12:00:00Z`) : new Date();
const SEED = Number(arg('seed', '20261202'));
const CACHE = path.join(__dirname, '..', 'ml', 'reviews', 'data', 'generated.jsonl');
const COMPANION = { family_with_kids: 'family', couple: 'couple', solo: 'solo', senior: 'couple', picky_backpacker: 'solo' };

function makeLlm() {
  if (config.provider !== 'gemini' || !config.hasApiKey()) {
    throw new Error('Đệm còn thiếu đánh giá: cần CHAT_PROVIDER=gemini và GEMINI_API_KEY để sinh văn bản.');
  }
  const { ChatOpenAI } = require('@langchain/openai');
  return new ChatOpenAI({ model: config.resolveModel('gpt-4o-mini'), temperature: 0.9, maxRetries: 0, timeout: 90000, ...config.llmOptions() });
}

async function main() {
  await connectDB();
  const db = mongoose.connection.db;
  const rows = await db.collection('bookings').aggregate([
    { $match: { 'customerInfo.specialRequests': SEED_TAG, status: 'completed', checkoutDate: { $lt: new Date(NOW.getTime() - DAY) } } },
    { $lookup: { from: 'tours', localField: 'tourId', foreignField: '_id', as: 't', pipeline: [{ $project: { name: 1, attractions: 1 } }] } },
    { $sort: { departureDate: 1, _id: 1 } }
  ]).toArray();
  const completed = rows.map(b => {
    const r = rng(b.tourId.toString().length + b.departureDate.getTime() % 9973);
    const attractions = b.t[0]?.attractions || [];
    return {
      bookingId: String(b._id), tourId: String(b.tourId), tourName: b.t[0]?.name || b.tourName,
      pois: attractions.length ? [pick(r, attractions), pick(r, attractions)].filter((x, i, a) => a.indexOf(x) === i) : [],
      departureDate: b.departureDate, checkoutDate: b.checkoutDate, userId: b.userId, guests: b.adults + (b.children || 0)
    };
  });
  const specs = planReviews(completed, rng(SEED + 3));
  const count = (key) => specs.reduce((m, s) => ((m[s[key]] = (m[s[key]] || 0) + 1), m), {});
  console.log(`Booking hoàn thành: ${completed.length}  Đánh giá dự kiến: ${specs.length}`);
  console.log('Theo sao:', JSON.stringify(count('rating')), ' Theo ngôn ngữ:', JSON.stringify(count('lang')));
  if (dryRun) {
    const fs = require('fs');
    const have = new Set(fs.existsSync(CACHE) ? fs.readFileSync(CACHE, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).key) : []);
    console.log(`Đệm đã có ${specs.filter(s => have.has(s.key)).length}/${specs.length}. --dry-run: không gọi Gemini, không ghi DB.`);
    return;
  }

  let llm = null;
  const lazy = { invoke: (p) => (llm = llm || makeLlm()).invoke(p) };
  const reviews = await generateTexts(specs, { llm: lazy, cacheFile: CACHE });
  console.log(`Văn bản sẵn sàng: ${reviews.length}/${specs.length}`);
  if (generateOnly) return;

  const b = await backup(db);
  console.log('Sao lưu:', b.dir);
  // Chay lai: xoa danh gia SEED-ML cu truoc khi ghi
  const del = await db.collection('comments').deleteMany({ 'verified.bookingId': { $regex: `^${SEED_TAG}:` } });
  await db.collection('bookings').updateMany({ 'customerInfo.specialRequests': SEED_TAG }, { $set: { hasReviewed: false } });

  const r = rng(SEED + 4);
  const docs = reviews.map(s => {
    // Viet danh gia 1-14 ngay sau khi ve, khong muon hon hom nay
    const at = new Date(Math.min(s.checkoutDate.getTime() + (1 + Math.floor(r() * 14)) * DAY, NOW.getTime() - 3600000));
    return {
      tourId: new mongoose.Types.ObjectId(s.tourId),
      userId: s.userId,
      content: { text: s.text, rating: s.rating, detailedRating: s.detailedRating },
      verified: { isVerified: true, bookingId: `${SEED_TAG}:${s.bookingId}`, verifiedAt: at },
      tripDetails: { travelDate: s.departureDate, groupSize: s.guests, travelCompanions: COMPANION[s.voice] || pick(r, ['couple', 'friends', 'family']) },
      moderation: { status: 'approved' },
      timestamps: { createdAt: at, updatedAt: at }
    };
  });
  await insertRaw(Comment, docs);
  await db.collection('bookings').updateMany(
    { _id: { $in: reviews.map(s => new mongoose.Types.ObjectId(s.bookingId)) } },
    { $set: { hasReviewed: true } }
  );

  // Diem trung binh tour hien tren web = trung binh tat ca danh gia cua tour
  const avgs = await db.collection('comments').aggregate([{ $group: { _id: '$tourId', avg: { $avg: '$content.rating' }, n: { $sum: 1 } } }]).toArray();
  for (const a of avgs) {
    const avg = Number(a.avg.toFixed(1));
    await db.collection('tours').updateOne({ _id: a._id }, { $set: { rating: avg, 'analytics.averageRating': avg } });
  }
  console.log(`Đã xoá ${del.deletedCount} đánh giá SEED-ML cũ, ghi ${docs.length} đánh giá, cập nhật điểm ${avgs.length} tour.`);
}

main()
  .catch(e => { console.error(e.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());

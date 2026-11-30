/**
 * Sua du lieu cu cho khop dashboard (chay lai nhieu lan duoc):
 *   1. Booking da tra nhung paymentDetails.paidAmount = 0 -> = totalAmount
 *   2. Tour.rating = trung binh review DA DUYET (truoc day tinh ca review bi tu choi)
 *
 *   node scripts/fix-dashboard-data.js            # chi xem
 *   node scripts/fix-dashboard-data.js --apply    # ghi (nho chay backup-db.js truoc)
 */
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Booking = require('../models/Booking');
const Tour = require('../models/Tour');
const Comment = require('../models/Comment');
const { PUBLIC_REVIEW, refreshTourRating } = require('../services/reviewService');

const apply = process.argv.includes('--apply');
const unrecorded = { paymentStatus: 'paid', $or: [{ 'paymentDetails.paidAmount': 0 }, { 'paymentDetails.paidAmount': null }] };

(async () => {
  await connectDB();
  console.log('Booking da tra thieu paidAmount:', await Booking.countDocuments(unrecorded));
  if (apply) {
    const r = await Booking.updateMany(unrecorded, [{ $set: { 'paymentDetails.paidAmount': '$totalAmount' } }]);
    console.log('  da sua:', r.modifiedCount);
  }

  const avg = new Map((await Comment.aggregate([
    { $match: PUBLIC_REVIEW }, { $group: { _id: '$tourId', a: { $avg: '$content.rating' } } }
  ])).map(x => [String(x._id), Number(x.a.toFixed(1))]));
  let changed = 0;
  for (const t of await Tour.find({}, { name: 1, rating: 1 }).lean()) {
    const next = avg.get(String(t._id)) || 0;
    if (next === t.rating) continue;
    changed++;
    console.log(`  ${t.name}: ${t.rating} -> ${next}`);
    if (apply) await refreshTourRating(t._id);
  }
  console.log(`Tour doi diem: ${changed}${apply ? '' : ' (dry-run, chua ghi)'}`);
  await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1); });

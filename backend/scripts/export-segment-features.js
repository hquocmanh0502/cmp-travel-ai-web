/**
 * Xuat dac trung RFM cua moi khach co booking da tra -> ml/segments/data/features.json
 * (dau vao cho ml/segments/train.py). Chi doc DB.
 *
 *   cd backend && node scripts/export-segment-features.js     (hoac: npm run train:segments)
 */
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { customerFeatures } = require('../services/customerSegments');

const OUT = path.join(__dirname, '..', 'ml', 'segments', 'data', 'features.json');

async function main() {
  await connectDB();
  const now = new Date();
  const bookings = await mongoose.connection.db.collection('bookings')
    .find({ userId: { $ne: null } }, { projection: { userId: 1, bookingDate: 1, totalAmount: 1, paymentStatus: 1, status: 1 } })
    .toArray();
  await mongoose.disconnect();
  const byUser = new Map();
  for (const b of bookings) {
    const id = String(b.userId);
    if (!byUser.has(id)) byUser.set(id, []);
    byUser.get(id).push(b);
  }
  const rows = [...byUser].map(([userId, list]) => ({ userId, ...customerFeatures(list, now) }))
    .filter(r => r.frequency).sort((a, b) => a.userId.localeCompare(b.userId));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ exportedAt: now.toISOString(), rows }, null, 0));
  console.log(`Đã xuất ${rows.length} khách (từ ${bookings.length} booking) -> ${path.relative(process.cwd(), OUT)}`);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });

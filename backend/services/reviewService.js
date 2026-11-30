const Comment = require('../models/Comment');
const Tour = require('../models/Tour');

/** Review khach duoc xem va duoc tinh diem: chi review da duyet. */
const PUBLIC_REVIEW = { 'moderation.status': 'approved' };

/** Reply bi admin / AI tu choi khong hien tren web. Reply cua admin luon hien. */
function isPublicReply(reply) {
  if (reply.isAdmin) return true;
  const m = reply.moderation || {};
  return !['rejected', 'auto-rejected'].includes(m.status) && !(m.status === 'pending' && m.isSpam);
}

/** Diem sao cua tour = trung binh review da duyet. */
async function refreshTourRating(tourId) {
  const [row] = await Comment.aggregate([
    { $match: { tourId, ...PUBLIC_REVIEW } },
    { $group: { _id: null, avg: { $avg: '$content.rating' } } }
  ]);
  const rating = row ? Number(row.avg.toFixed(1)) : 0;
  await Tour.updateOne({ _id: tourId }, { $set: {
    rating,
    'analytics.averageRating': rating,
    'analytics.sentimentScore': rating ? Number(((rating - 3) / 2).toFixed(2)) : 0
  } });
  return rating;
}

module.exports = { PUBLIC_REVIEW, isPublicReply, refreshTourRating };

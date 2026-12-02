/**
 * ML cho dashboard admin (mount: /api/admin/ml, da qua requireAdmin trong server.js).
 *   GET  /reviews/insights  - mo hinh A tren moi danh gia (tru bi tu choi)
 *   POST /reviews/analyze   - { text } -> ket qua mo hinh A (demo truc tiep)
 *   GET  /segments          - mo hinh B: nhom khach, diem phan tan, thanh vien
 */
const express = require('express');
const Comment = require('../models/Comment');
const Booking = require('../models/Booking');
const User = require('../models/User');
const reviewAspects = require('../services/reviewAspects');
const customerSegments = require('../services/customerSegments');
const { reviewInsights, segmentSummary } = require('../services/mlInsights');

const router = express.Router();
const MAX_TEXT = 1000;
const NOT_TRAINED = { success: false, error: 'Model not trained yet' };

// Ket qua phan tich theo (id danh gia, van ban, phien mo hinh): ~1,7 ms/cau, tranh tinh lai moi lan mo trang.
const cache = new Map();
function cachedAnalyze(id, text, version) {
  const key = `${version}|${id}|${text}`;
  if (!cache.has(key)) {
    if (cache.size > 20000) cache.clear();
    cache.set(key, reviewAspects.analyze(text));
  }
  return cache.get(key);
}

const reviewMetrics = () => {
  const m = require('../ml/reviews/model.json');
  return { trainedAt: m.trainedAt, polarityMode: m.polarityMode, ...m.metrics };
};

router.get('/reviews/insights', async (req, res) => {
  try {
    if (!reviewAspects.hasModel()) return res.status(503).json(NOT_TRAINED);
    const metrics = reviewMetrics();
    const docs = await Comment.find({ 'moderation.status': { $ne: 'rejected' }, 'content.text': { $exists: true } })
      .select('tourId content.text content.rating').populate('tourId', 'name').lean();
    const comments = docs.filter(d => d.tourId).map(d => ({
      _id: d._id, tourId: d.tourId._id, tourName: d.tourId.name, rating: d.content.rating, text: d.content.text,
    }));
    const byText = new Map(comments.map(c => [c.text, c._id]));
    const data = reviewInsights(comments, text => cachedAnalyze(byText.get(text), text, metrics.trainedAt));
    res.json({ success: true, data: { ...data, totalReviews: comments.length, metrics } });
  } catch (error) {
    console.error('❌ ML review insights error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/reviews/analyze', (req, res) => {
  const text = req.body?.text;
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) {
    return res.status(400).json({ success: false, error: `text must be a string of 1-${MAX_TEXT} characters` });
  }
  const result = reviewAspects.analyze(text);
  if (!result) return res.status(503).json(NOT_TRAINED);
  res.json({ success: true, data: { ...result, scores: reviewAspects.toAspectScores(result) } });
});

router.get('/segments', async (req, res) => {
  try {
    const model = customerSegments.getModel();
    if (!model) return res.status(503).json(NOT_TRAINED);
    const now = new Date();
    const [users, bookings] = await Promise.all([
      User.find({ role: { $ne: 'admin' } }).select('fullName email').lean(),
      Booking.find({ userId: { $ne: null } }).select('userId bookingDate totalAmount paymentStatus status').lean(),
    ]);
    const byUser = new Map();
    for (const b of bookings) {
      const id = String(b.userId);
      if (!byUser.has(id)) byUser.set(id, []);
      byUser.get(id).push(b);
    }
    const rows = users.map(u => {
      const features = customerFeatures(byUser.get(String(u._id)), now);
      return { ...u, features, assigned: features ? customerSegments.assign(features) : null };
    });
    const data = segmentSummary(rows);
    res.json({ success: true, data: { ...data, metrics: { trainedAt: model.trainedAt, ...model.metrics } } });
  } catch (error) {
    console.error('❌ ML segments error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const customerFeatures = (list, now) => (list ? customerSegments.customerFeatures(list, now) : null);

module.exports = router;

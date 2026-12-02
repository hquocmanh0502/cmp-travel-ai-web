/**
 * Tong hop ket qua hai mo hinh ML cho dashboard admin (ham thuan, khong cham DB).
 *   reviewInsights: mo hinh A (cam xuc theo khia canh) tren danh sach danh gia
 *   segmentSummary: mo hinh B (phan nhom khach) tren danh sach khach da gan nhom
 */
const { ASPECTS } = require('./reviewAspects');
const { NO_BOOKING } = require('./customerSegments');

const CONTRADICTION_CONFIDENCE = 0.6;
const MAX_CONTRADICTIONS = 100;
const POLARITIES = ['positive', 'neutral', 'negative'];

const emptyCounts = () => ({ positive: 0, neutral: 0, negative: 0 });
const withShare = c => {
  const total = c.positive + c.neutral + c.negative;
  return { ...c, negativeShare: total ? c.negative / total : 0 };
};

/** comments: [{ _id, tourId, tourName, rating, text }]; analyzeFn(text) -> { aspects } | null */
function reviewInsights(comments, analyzeFn) {
  const tours = new Map();
  const overall = Object.fromEntries(ASPECTS.map(a => [a, emptyCounts()]));
  const contradictions = [];

  for (const c of comments) {
    const key = String(c.tourId);
    if (!tours.has(key)) tours.set(key, { tourId: key, tourName: c.tourName, total: 0, counts: {} });
    const tour = tours.get(key);
    tour.total++;
    const aspects = analyzeFn(c.text)?.aspects || {};
    for (const [a, r] of Object.entries(aspects)) {
      if (!POLARITIES.includes(r.polarity) || !overall[a]) continue;
      tour.counts[a] ||= emptyCounts();
      tour.counts[a][r.polarity]++;
      overall[a][r.polarity]++;
      const contra = r.confidence >= CONTRADICTION_CONFIDENCE &&
        ((c.rating >= 4 && r.polarity === 'negative') || (c.rating <= 2 && r.polarity === 'positive'));
      if (contra) {
        contradictions.push({ commentId: String(c._id), tourName: c.tourName, rating: c.rating, aspect: a,
          polarity: r.polarity, confidence: r.confidence, text: c.text });
      }
    }
  }

  const heatmap = [...tours.values()].map(t => ({
    tourId: t.tourId, tourName: t.tourName, total: t.total,
    aspects: Object.fromEntries(Object.entries(t.counts).map(([a, c]) => [a, withShare(c)])),
  })).sort((x, y) => y.total - x.total || String(x.tourName).localeCompare(String(y.tourName)));

  const topComplaints = ASPECTS.map(a => ({ aspect: a, negative: overall[a].negative, share: withShare(overall[a]).negativeShare,
    mentions: overall[a].positive + overall[a].neutral + overall[a].negative }))
    .sort((x, y) => y.negative - x.negative || y.share - x.share);

  contradictions.sort((x, y) => y.confidence - x.confidence);
  return { heatmap, topComplaints, contradictions: contradictions.slice(0, MAX_CONTRADICTIONS),
    totalContradictions: contradictions.length, contradictingReviews: new Set(contradictions.map(c => c.commentId)).size };
}

const mean = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** users: [{ _id, fullName, email, features, assigned }] (assigned/features = null khi chua co booking da tra). */
function segmentSummary(users) {
  const groups = new Map();
  let revenue = 0;
  const points = [];
  for (const u of users) {
    const seg = u.features && u.assigned ? u.assigned : NO_BOOKING;
    if (!groups.has(seg.name)) groups.set(seg.name, { name: seg.name, action: seg.action, members: [] });
    const member = { userId: String(u._id), name: u.fullName, email: u.email, ...(u.features || {}) };
    groups.get(seg.name).members.push(member);
    if (u.features && u.assigned) {
      revenue += u.features.monetary;
      points.push({ userId: member.userId, name: u.fullName, segment: seg.name,
        recencyDays: u.features.recencyDays, frequency: u.features.frequency, monetary: u.features.monetary });
    }
  }
  const segments = [...groups.values()].map(g => {
    const paid = g.members.filter(m => Number.isFinite(m.monetary));
    const sum = paid.reduce((s, m) => s + m.monetary, 0);
    return {
      name: g.name, action: g.action, count: g.members.length, revenueShare: revenue ? sum / revenue : 0,
      avg: { recencyDays: mean(paid.map(m => m.recencyDays)), frequency: mean(paid.map(m => m.frequency)), monetary: mean(paid.map(m => m.monetary)) },
    };
  }).sort((x, y) => y.revenueShare - x.revenueShare || y.count - x.count);
  const members = Object.fromEntries([...groups.values()].map(g => [g.name,
    g.members.sort((x, y) => (y.monetary || 0) - (x.monetary || 0))]));
  return { segments, points, members };
}

module.exports = { reviewInsights, segmentSummary, CONTRADICTION_CONFIDENCE };

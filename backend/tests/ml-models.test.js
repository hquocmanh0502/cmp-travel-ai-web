/**
 * Mo hinh ML cho dashboard: suy luan trong Node phai khop Python (predictions.json).
 * Khong goi API, khong can DB.
 *
 *   node tests/ml-models.test.js      (hoac: npm run test:chat)
 */
const assert = require('assert');
const path = require('path');

const cases = [];
const test = (name, fn) => cases.push([name, fn]);
const ASPECTS = ['guide', 'accommodation', 'transportation', 'food', 'activities', 'valueForMoney'];

// ------------------------------------------------------------- A: khia canh
test('A: xac suat nhac toi va cuc khop Python (sai so < 1e-6)', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel();
  const preds = require('../ml/reviews/predictions.json');
  assert.ok(preds.length >= 100, `chi co ${preds.length} cau doi chieu`);
  for (const p of preds) {
    const raw = reviews.probabilities(p.text);
    for (const a of ASPECTS) {
      assert.ok(Math.abs(raw.mention[a] - p.mention[a]) < 1e-6, `${a} mention: ${raw.mention[a]} vs ${p.mention[a]} | ${p.text}`);
      for (const [label, prob] of Object.entries(p.polarity[a])) {
        assert.ok(Math.abs(raw.polarity[a][label] - prob) < 1e-6, `${a} ${label}: ${raw.polarity[a][label]} vs ${prob} | ${p.text}`);
      }
    }
  }
});

test('A: analyze (ca phan tach menh de) cho cung khia canh + cuc nhu Python', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel();
  const preds = require('../ml/reviews/predictions.json');
  for (const p of preds) {
    const got = Object.fromEntries(Object.entries(reviews.analyze(p.text).aspects).map(([a, v]) => [a, v.polarity]));
    assert.deepStrictEqual(got, p.aspects, p.text);
  }
});

test('A: tach menh de theo dau cau va tu tuong phan', () => {
  const { clauses } = require('../services/reviewAspects');
  assert.deepStrictEqual(clauses('Hướng dẫn viên tuyệt vời nhưng đồ ăn thì quá tệ.'), ['huong dan vien tuyet voi', 'đo an thi qua te']);
  assert.deepStrictEqual(clauses('Great guide; however, the bus was late!'), ['great guide', ', the bus was late']);
  assert.deepStrictEqual(clauses('...'), ['...']);
  assert.deepStrictEqual(clauses('song nuoc mien tay'), ['song nuoc mien tay']);
});

test('A: analyze chi bao khia canh vuot nguong, confidence = xac suat cuc duoc chon', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel();
  const model = require('../ml/reviews/model.json');
  const text = 'The guide was rude and the hotel room was dirty, but the food was delicious.';
  const raw = reviews.probabilities(text);
  const { aspects } = reviews.analyze(text);
  for (const a of ASPECTS) {
    const on = raw.mention[a] >= model.mention[a].threshold;
    assert.strictEqual(a in aspects, on, a);
    if (!on) continue;
    // Cuc lay tu menh de co xac suat nhac toi khia canh cao nhat (polarityMode = 'clause').
    const parts = reviews.clauses(text).map(c => reviews.probabilities(c));
    const top = parts.reduce((x, y) => (y.mention[a] > x.mention[a] ? y : x));
    const probs = model.polarityMode === 'clause' ? top.polarity[a] : raw.polarity[a];
    const best = Object.keys(probs).reduce((x, y) => (probs[y] > probs[x] ? y : x));
    assert.strictEqual(aspects[a].polarity, best);
    assert.strictEqual(aspects[a].confidence, probs[best]);
    assert.strictEqual(aspects[a].mentionProb, raw.mention[a]);
  }
  // Cau tron khen/che: moi khia canh lay cuc cua menh de chua no.
  assert.strictEqual(aspects.guide?.polarity, 'negative');
  assert.strictEqual(aspects.food?.polarity, 'positive');
  assert.strictEqual(reviews.analyze('The food was delicious and the hotel was spotless.').aspects.food?.polarity, 'positive');
  assert.strictEqual(reviews.analyze('xe dua don qua cham, tai xe tho lo').aspects.transportation?.polarity, 'negative');
});

test('A: dau vao la (rong, emoji, 1000 ky tu) khong nem loi', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel();
  for (const text of ['', '😀😀', 'a'.repeat(1000), 'tour '.repeat(200), '   ', null, undefined]) {
    const r = reviews.analyze(text);
    assert.ok(r && typeof r.aspects === 'object', String(text).slice(0, 20));
    for (const [a, v] of Object.entries(r.aspects)) {
      assert.ok(ASPECTS.includes(a), a);
      assert.ok(['positive', 'neutral', 'negative'].includes(v.polarity));
      assert.ok(Number.isFinite(v.confidence) && Number.isFinite(v.mentionProb));
    }
  }
  assert.deepStrictEqual(reviews.analyze('').aspects, {});
});

test('A: khong co mo hinh thi analyze tra null', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel(path.join(__dirname, 'không-tồn-tại.json'));
  assert.strictEqual(reviews.analyze('x'), null);
  reviews.loadModel();
  assert.ok(reviews.analyze('x'));
});

test('A: toAspectScores positive=1 neutral=0 negative=-1', () => {
  const { toAspectScores } = require('../services/reviewAspects');
  assert.deepStrictEqual(toAspectScores({ aspects: {
    guide: { polarity: 'positive' }, food: { polarity: 'neutral' }, accommodation: { polarity: 'negative' },
  } }), { guide: 1, food: 0, accommodation: -1 });
  assert.deepStrictEqual(toAspectScores(null), {});
});

// ------------------------------------------------------------- B: phan nhom khach
const DAY = 86400000;
const NOW = new Date('2026-12-02T00:00:00Z');
const ago = n => new Date(NOW.getTime() - n * DAY);

test('B: customerFeatures tra null khi khong co booking da tra', () => {
  const { customerFeatures } = require('../services/customerSegments');
  assert.strictEqual(customerFeatures([], NOW), null);
  assert.strictEqual(customerFeatures([{ bookingDate: ago(5), totalAmount: 900, paymentStatus: 'refunded', status: 'cancelled' }], NOW), null);
  assert.strictEqual(customerFeatures([{ bookingDate: ago(5), totalAmount: 900, paymentStatus: 'pending', status: 'pending' }], NOW), null);
});

test('B: customerFeatures tinh R F M, chi trung binh, ti le huy', () => {
  const { customerFeatures } = require('../services/customerSegments');
  const f = customerFeatures([
    { bookingDate: ago(200), totalAmount: 1000, paymentStatus: 'paid', status: 'completed' },
    { bookingDate: ago(10), totalAmount: 3000, paymentStatus: 'paid', status: 'confirmed' },
    { bookingDate: ago(60), totalAmount: 2000, paymentStatus: 'paid', status: 'completed' },
    { bookingDate: ago(3), totalAmount: 5000, paymentStatus: 'refunded', status: 'cancelled' },
  ], NOW);
  assert.deepStrictEqual(f, { recencyDays: 10, frequency: 3, monetary: 6000, avgSpend: 2000, cancelRate: 0.25 });
});

const fakeModel = {
  version: 1, features: ['recencyDays', 'frequency', 'monetary', 'avgSpend', 'cancelRate'], transform: 'log1p', logFeatures: 4,
  scaler: { mean: [3, 1, 8, 7, 0.1], scale: [1, 0.5, 1, 1, 0.1] },
  centroids: [[-1, 1, 1, 1, 0], [1, -1, -1, -1, 0]],
  names: ['VIP trung thành', 'Sắp rời bỏ'], actions: ['Ưu đãi riêng', 'Gửi mã giảm giá'],
};

test('B: assign chon tam gan nhat sau log1p + chuan hoa', () => {
  const fs = require('fs'); const os = require('os');
  const file = path.join(os.tmpdir(), `seg-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify(fakeModel));
  const seg = require('../services/customerSegments');
  assert.ok(seg.loadModel(file));
  // log1p(e^2-1)=2 -> z=-1 ; frequency log1p(e^1.5-1)=1.5 -> z=1 ; monetary log1p(e^9-1)=9 -> z=1
  const vip = { recencyDays: Math.E ** 2 - 1, frequency: Math.E ** 1.5 - 1, monetary: Math.E ** 9 - 1, avgSpend: Math.E ** 8 - 1, cancelRate: 0.1 };
  assert.deepStrictEqual(seg.assign(vip), { cluster: 0, name: 'VIP trung thành', action: 'Ưu đãi riêng' });
  const lapsed = { recencyDays: 400, frequency: 1, monetary: 300, avgSpend: 300, cancelRate: 0.1 };
  assert.strictEqual(seg.assign(lapsed).name, 'Sắp rời bỏ');
  assert.strictEqual(seg.assign(null), null);
  fs.unlinkSync(file);
});

test('B: thieu model.json thi assign tra null; NO_BOOKING co ten', () => {
  const seg = require('../services/customerSegments');
  seg.loadModel(path.join(__dirname, 'không-tồn-tại.json'));
  assert.strictEqual(seg.assign({ recencyDays: 1, frequency: 1, monetary: 1, avgSpend: 1, cancelRate: 0 }), null);
  assert.strictEqual(seg.NO_BOOKING.name, 'Chưa đặt tour');
  assert.ok(seg.NO_BOOKING.action);
  seg.loadModel();
});

// ------------------------------------------------------------- API: tong hop cho dashboard
const fakeAnalyze = text => ({ aspects: JSON.parse(text) });
const cmt = (id, tour, rating, aspects) => ({ _id: id, tourId: tour, tourName: `Tour ${tour}`, rating, text: JSON.stringify(aspects) });

test('insights: heatmap, negativeShare, tour khong co danh gia thi khong co', () => {
  const { reviewInsights } = require('../services/mlInsights');
  const out = reviewInsights([
    cmt('c1', 't1', 4, { food: { polarity: 'positive', confidence: 0.9 } }),
    cmt('c2', 't1', 2, { food: { polarity: 'negative', confidence: 0.9 }, guide: { polarity: 'neutral', confidence: 0.8 } }),
    cmt('c3', 't1', 3, { food: { polarity: 'negative', confidence: 0.9 } }),
    cmt('c4', 't2', 5, {}),
  ], fakeAnalyze);
  assert.deepStrictEqual(out.heatmap.map(h => h.tourId).sort(), ['t1', 't2']);
  const t1 = out.heatmap.find(h => h.tourId === 't1');
  assert.strictEqual(t1.total, 3);
  assert.deepStrictEqual(t1.aspects.food, { positive: 1, neutral: 0, negative: 2, negativeShare: 2 / 3 });
  assert.deepStrictEqual(t1.aspects.guide, { positive: 0, neutral: 1, negative: 0, negativeShare: 0 });
  assert.strictEqual(out.topComplaints[0].aspect, 'food');
  assert.strictEqual(out.topComplaints[0].negative, 2);
  assert.ok(!out.heatmap.some(h => h.tourId === 't3'));
});

test('insights: mau thuan sao <-> khia canh, nguong confidence 0.6', () => {
  const { reviewInsights } = require('../services/mlInsights');
  const out = reviewInsights([
    cmt('hi', 't1', 5, { food: { polarity: 'negative', confidence: 0.7 } }),
    cmt('lo', 't1', 5, { food: { polarity: 'negative', confidence: 0.5 } }),
    cmt('bad', 't1', 1, { guide: { polarity: 'positive', confidence: 0.8 } }),
    cmt('mid', 't1', 3, { guide: { polarity: 'negative', confidence: 0.9 } }),
  ], fakeAnalyze);
  assert.deepStrictEqual(out.contradictions.map(c => c.commentId).sort(), ['bad', 'hi']);
  const hi = out.contradictions.find(c => c.commentId === 'hi');
  assert.deepStrictEqual({ ...hi, text: undefined }, { commentId: 'hi', tourName: 'Tour t1', rating: 5, aspect: 'food', polarity: 'negative', confidence: 0.7, text: undefined });
});

test('segments: revenueShare cong lai = 1, "Chua dat tour" = 0', () => {
  const { segmentSummary } = require('../services/mlInsights');
  const f = (r, fr, m) => ({ recencyDays: r, frequency: fr, monetary: m, avgSpend: m / fr, cancelRate: 0 });
  const out = segmentSummary([
    { _id: 'u1', fullName: 'A', email: 'a@x', features: f(10, 5, 50000), assigned: { name: 'VIP trung thành', action: 'x' } },
    { _id: 'u2', fullName: 'B', email: 'b@x', features: f(20, 6, 30000), assigned: { name: 'VIP trung thành', action: 'x' } },
    { _id: 'u3', fullName: 'C', email: 'c@x', features: f(300, 1, 3000), assigned: { name: 'Mua một lần', action: 'y' } },
    { _id: 'u4', fullName: 'D', email: 'd@x', features: null, assigned: null },
  ]);
  const total = out.segments.reduce((s, g) => s + g.revenueShare, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, String(total));
  const none = out.segments.find(g => g.name === 'Chưa đặt tour');
  assert.strictEqual(none.revenueShare, 0);
  assert.strictEqual(none.count, 1);
  const vip = out.segments.find(g => g.name === 'VIP trung thành');
  assert.deepStrictEqual({ count: vip.count, avg: vip.avg }, { count: 2, avg: { recencyDays: 15, frequency: 5.5, monetary: 40000 } });
  assert.strictEqual(out.points.length, 3);
  assert.deepStrictEqual(out.members['Mua một lần'].map(m => m.userId), ['u3']);
});

test('A: van ban rat dai chi phan tich MAX_ANALYZE_CHARS ky tu dau (khong chan event loop)', () => {
  const reviews = require('../services/reviewAspects');
  reviews.loadModel();
  assert.strictEqual(reviews.MAX_ANALYZE_CHARS, 2000);
  const long = 'The guide was great, but the bus was late. '.repeat(3000); // ~130 nghin ky tu, 6000 menh de
  const t = Date.now();
  const r = reviews.analyze(long);
  assert.ok(Date.now() - t < 1500, `mat ${Date.now() - t} ms`);
  assert.deepStrictEqual(r, reviews.analyze(long.slice(0, reviews.MAX_ANALYZE_CHARS)));
});

test('insights: dem so DANH GIA mau thuan (mot danh gia che 2 khia canh = 1)', () => {
  const { reviewInsights } = require('../services/mlInsights');
  const out = reviewInsights([
    cmt('hi', 't1', 5, { food: { polarity: 'negative', confidence: 0.9 }, guide: { polarity: 'negative', confidence: 0.8 } }),
  ], fakeAnalyze);
  assert.strictEqual(out.totalContradictions, 2);
  assert.strictEqual(out.contradictingReviews, 1);
});

test('comment: aiAnalysis.aspectSentiments giu du 6 khia canh (ca valueForMoney)', () => {
  const Comment = require('../models/Comment');
  const { analyze, toAspectScores } = require('../services/reviewAspects');
  const c = new Comment({ content: { text: 'x', rating: 5 } });
  c.set('aiAnalysis.aspectSentiments', toAspectScores(analyze('Great value for money, totally worth the price.')));
  assert.strictEqual(c.aiAnalysis.aspectSentiments.valueForMoney, 1);
  for (const a of ASPECTS) {
    c.set(`aiAnalysis.aspectSentiments.${a}`, -1);
    assert.strictEqual(c.aiAnalysis.aspectSentiments[a], -1, a);
  }
});

(async () => {
  let pass = 0;
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.message.split('\n')[0]}`); }
  }
  console.log(`\nml-models: ${pass === cases.length ? 'all passed' : `${pass}/${cases.length} passed`}`);
  process.exitCode = pass === cases.length ? 0 : 1;
})();

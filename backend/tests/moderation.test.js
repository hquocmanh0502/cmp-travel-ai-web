/**
 * Bo loc spam / noi dung doc hai chay cuc bo (services/localModeration.js).
 * Khong goi mang, khong can DB.
 *
 *   node tests/moderation.test.js
 */
const assert = require('assert');
const { moderate } = require('../services/localModeration');

const cases = [];
const test = (name, fn) => cases.push([name, fn]);
const action = (d) => (d.toxicity_detected ? 'block' : d.isSpam && d.confidence >= 0.8 ? 'block' : d.isSpam && d.confidence >= 0.5 ? 'flag' : 'allow');

test('toxic English and Vietnamese (with or without accents, teencode, stretched letters) is blocked', () => {
  for (const t of [
    'you are a stupid idiot, f*** this company',
    'đồ ngu, lừa đảo, cút đi',
    'Thằng này óc chó vcl',
    'fuuuuck you',
    'dm tour nhu cc',
    'câm mồm đi đồ khốn nạn',
    'what a b1tch',
  ]) {
    const d = moderate(t);
    assert.strictEqual(d.toxicity_detected, true, `not toxic: ${t}`);
    assert.strictEqual(d.isToxic, true);
    assert.strictEqual(action(d), 'block', t);
  }
});

test('obvious spam is blocked', () => {
  for (const t of [
    'BUY CHEAP VIAGRA NOW click http://spam.xyz http://spam.xyz',
    'Kiếm tiền online 5 triệu/ngày, liên hệ zalo 0912345678',
    'giảm giá sốc inbox ngay www.abc-sale.com',
    'casino online uy tín, nạp tiền nhận thưởng 200% tại bit.ly/xyz',
  ]) {
    const d = moderate(t);
    assert.strictEqual(d.isSpam, true, `not spam: ${t}`);
    assert.strictEqual(action(d), 'block', `${t} -> ${action(d)} (${d.confidence})`);
  }
});

test('a single link is only flagged for an admin, not blocked', () => {
  const d = moderate('My photos from the trip: https://photos.example.com/album/123');
  assert.strictEqual(action(d), 'flag', JSON.stringify(d.detection_details));
});

test('normal reviews and questions pass, including complaints and look-alike words', () => {
  for (const t of [
    'Great tour, guide was very friendly',
    'Tour hơi đắt nhưng hướng dẫn viên nhiệt tình, ngủ rất ngon',
    'The hotel was a bit dirty but the food was amazing',
    'Tôi muốn hỏi lịch khởi hành tháng 12 còn chỗ không?',
    'This tour felt like a scam, they cancelled without a refund',
    'Assessment: classic itinerary, the cocktail bar was nice',
    'Cảm ơn, mình đã đặt lại qua website. Ngủ ngon cả nhà!',
    'Chuyến đi Đà Lạt rất tuyệt, cuối cùng cũng được đi cáp treo',
    'AMAZING!!! Best trip ever',
  ]) {
    const d = moderate(t);
    assert.strictEqual(action(d), 'allow', `${t} -> ${JSON.stringify(d.reasons)}`);
  }
});

test('result has the shape the filter, spam-check and moderation code read', () => {
  const d = moderate('đồ ngu');
  for (const k of ['isSpam', 'isToxic', 'label', 'confidence', 'toxicity_detected', 'toxic_type', 'reasons', 'modelUsed', 'detection_details']) {
    assert.ok(k in d, k);
  }
  assert.strictEqual(d.label, 'spam');
  assert.strictEqual(moderate('hello').label, 'ham');
  assert.strictEqual(moderate('').isSpam, false);
});

test('reply spam service uses the local filter (no network)', async () => {
  const svc = require('../services/replySpamDetectionService');
  const d = await svc.classifyReply('đồ ngu, cút đi');
  assert.strictEqual(d.toxicity_detected, true);
  assert.strictEqual(d.modelUsed, 'local-rules');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of cases) {
    try { await fn(); console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`); }
  }
  console.log(failed ? `\n${failed} failed` : '\nmoderation: all passed');
  process.exit(failed ? 1 : 0);
})();

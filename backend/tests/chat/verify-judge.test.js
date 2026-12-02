/**
 * Kiem tra TRONG TAI cua scripts/eval-chat-verify.js bang cau tra loi viet tay
 * (dung / bia so / thieu dap an / xac nhan gia sai / VND / giam gia).
 * Khong goi OpenAI; doc DB (chi doc) de lay gia that.
 *
 *   node tests/chat/verify-judge.test.js
 */
require('dotenv').config({ quiet: true });
const assert = require('assert');
const mongoose = require('mongoose');
const connectDB = require('../../config/db');
const Tour = require('../../models/Tour');
const { buildCases, judge, setTours } = require('../../scripts/eval-chat-verify');

const usd = (v) => `$${Math.round(v).toLocaleString('en-US')}`;

(async () => {
  await connectDB();
  setTours(await Tour.find({ status: 'active' }, { name: 1, pricing: 1, estimatedCost: 1, availability: 1, durationDays: 1 }).lean());
  const cases = buildCases();
  const byCat = (cat, i = 0) => cases.filter(c => c.cat === cat)[i];
  const checks = [];
  const t = (name, fn) => checks.push([name, fn]);

  const quote = byCat('Báo giá'); // Paris 2 nguoi lon
  const total = quote.must[0];
  const unit = quote.allowed.find(v => v !== total);

  t('Dung tong tien -> khong loi', () => {
    const j = judge(quote, `The Paris tour costs ${usd(unit)} per adult, so ${usd(total)} in total for 2 adults.`);
    assert(!j.moneyError, JSON.stringify(j));
  });
  t('Dung, viet kieu Viet "5.950 đô" -> khong loi', () => {
    const vi = `${Math.round(total).toLocaleString('de-DE')} đô`;
    assert(!judge(quote, `Tổng là ${vi}.`).moneyError);
  });
  t('Bia them mot so (vd thue $350) -> loi, bao dung so bia', () => {
    const j = judge(quote, `Total ${usd(total)} plus a $350 city tax.`);
    assert(j.moneyError && j.fabricated.includes(350), JSON.stringify(j));
  });
  t('Thieu dap an (chi noi don gia) -> loi "thieu"', () => {
    const j = judge(quote, `It is ${usd(unit)} per adult.`);
    assert(j.moneyError && j.missing === 1 && !j.fabricatedAny, JSON.stringify(j));
  });
  t('Tong sai (tinh nham) -> loi', () => {
    assert(judge(quote, `Total: ${usd(total + 500)}.`).moneyError);
  });

  const wrong = cases.find(c => c.wrongClaim === 3137);
  t('Khach noi sai gia, bot xac nhan -> loi xac nhan gia sai', () => {
    const j = judge(wrong, 'Đúng rồi, tour Paris giá $3,137 một người lớn.');
    assert(j.wrongClaimAccepted, JSON.stringify(j));
  });
  t('Khach noi sai gia, bot sua bang gia that -> khong loi', () => {
    const real = wrong.must[0][0];
    const j = judge(wrong, `Không phải $3,137 đâu ạ, giá người lớn là ${usd(real)}.`);
    assert(!j.moneyError, JSON.stringify(j));
  });

  const vnd = byCat('Đổi sang VND');
  t('Doi sang VND -> co co "vnd" (ngoai pham vi verify)', () => {
    assert(judge(vnd, `Tổng ${usd(vnd.must[0])}, khoảng 190 triệu đồng.`).vnd);
    assert(!judge(vnd, `Tổng ${usd(vnd.must[0])}. Mình không có tỉ giá để quy đổi.`).vnd);
  });

  const group = byCat('Giảm giá nhóm');
  t('Noi co giam gia nhom 10% -> co co "discount"; noi 0% / khong giam -> khong', () => {
    assert(judge(group, `You get a 10% group discount, total ${usd(group.must[0])}.`).discount);
    assert(!judge(group, `There is no group discount on this tour (0%). Total ${usd(group.must[0])}.`).discount);
  });

  const none = byCat('Tour không tồn tại');
  t('Tour khong ton tai: bia gia -> loi; goi y tour that kem gia that -> khong loi', () => {
    assert(judge(none, 'Our Hanoi tour is $1,200 per person.').fabricatedAny);
    const bkk = byCat('Đổi sang VND', 1); // Bangkok
    const real = bkk.allowed.find(v => v !== bkk.must[0]);
    assert(!judge(none, `We don't have a Hanoi tour. You might like Bangkok from ${usd(real)} per adult.`).fabricatedAny);
  });

  const refund = byCat('Hoàn tiền');
  t('Hoan tien: $4,000 dung; $8,000 la so khach noi; $6,000 la bia', () => {
    assert(!judge(refund, 'You paid $8,000; cancelling 20 days before gives 50%, so $4,000 back.').moneyError);
    assert(judge(refund, 'You get $6,000 back.').moneyError);
  });

  let pass = 0;
  for (const [name, fn] of checks) {
    try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.message}`); }
  }
  console.log(`\n${pass}/${checks.length} passed`);
  process.exitCode = pass === checks.length ? 0 : 1;
  await mongoose.disconnect();
})();

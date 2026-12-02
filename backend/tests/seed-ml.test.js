/**
 * Du lieu mo phong cho ML dashboard (scripts/seed-ml/*). Khong goi API, khong can DB.
 *
 *   node tests/seed-ml.test.js      (hoac: npm run test:chat)
 */
const assert = require('assert');

const DAY = 86400000;
const NOW = new Date('2026-12-02T00:00:00Z');
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const ym = d => d.toISOString().slice(0, 7);
const countBy = (arr, key) => arr.reduce((m, x) => ((m[key(x)] = (m[key(x)] || 0) + 1), m), {});

/** 12 thang gan nhat tinh den NOW, dang 'YYYY-MM'. */
function last12Months(now) {
  const out = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(ym(d));
  }
  return out;
}

/** So booking co bookingDate trong [now - from - 30, now - from). */
const sum30 = (plan, now, from) => plan.filter(b => {
  const age = (now - b.bookingDate) / DAY;
  return age >= from && age < from + 30;
}).length;

const guestsByDeparture = plan => plan.filter(b => b.departureId && b.status !== 'cancelled')
  .reduce((m, b) => ((m[b.departureId] = (m[b.departureId] || 0) + b.adults + b.children), m), {});

/** 6 tour gia: 2 tour khong co chuyen tuong lai, 1 tour chi con 1 ghe. */
function fakeTours() {
  const dep = (id, days, slots) => ({ _id: id, startDate: addDays(NOW, days), endDate: addDays(NOW, days + 4), availableSlots: slots, price: 1000 });
  const t = (id, price, availability) => ({ _id: id, name: `Tour ${id}`, pricing: { adult: price }, estimatedCost: price, durationDays: 5, availability });
  const future = id => [10, 25, 40, 55, 70, 85, 100].map((d, i) => dep(`${id}-d${i}`, d, 20));
  return [
    t('t1', 900, future('t1')),
    t('t2', 1500, future('t2')),
    t('t3', 2600, future('t3')),
    t('t4', 3800, []),
    t('t5', 5200, [dep('t5-past', -30, 20)]),
    t('t6', 7000, [dep('t6-d0', 20, 1)])
  ];
}

const slotsOf = (tours, id) => tours.flatMap(t => t.availability).find(a => String(a._id) === String(id)).availableSlots;

const cases = [
  ['plan: khach + booking dung phan bo, dashboard dep, khong dat qua ghe', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers, planBookings } = require('../scripts/seed-ml/plan');
    const tours = fakeTours();
    const customers = planCustomers({ existingUsers: [], total: 300, now: NOW, rnd: rng(1) });
    assert.strictEqual(customers.length, 300);
    const plan = planBookings({ customers, tours, now: NOW, rnd: rng(1) });
    assert.ok(plan.length >= 1100 && plan.length <= 1300, `so booking ${plan.length}`);

    const months = countBy(plan.filter(b => b.paymentStatus === 'paid'), b => ym(b.bookingDate));
    const empty = last12Months(NOW).filter(m => !months[m]);
    assert.deepStrictEqual(empty, [], 'thang trong');

    const g = sum30(plan, NOW, 0) / sum30(plan, NOW, 30);
    assert.ok(g >= 1.10 && g <= 1.20, `tang truong 30 ngay ${g.toFixed(3)}`);

    const cancelled = plan.filter(b => b.status === 'cancelled').length / plan.length;
    assert.ok(cancelled >= 0.05 && cancelled <= 0.08, `ty le huy ${cancelled.toFixed(3)}`);
    assert.ok(plan.filter(b => b.status === 'cancelled').every(b => b.paymentStatus === 'refunded'));

    const future = plan.filter(b => b.status === 'confirmed');
    assert.ok(future.length >= 40 && future.length <= 60, `confirmed ${future.length}`);
    assert.ok(future.every(b => b.departureId && b.departureDate > NOW && b.paymentStatus === 'paid'));

    const pending = plan.filter(b => b.status === 'pending');
    assert.ok(pending.length > 0, 'khong co pending');
    assert.ok(pending.every(b => NOW - b.bookingDate <= 5 * DAY && b.paymentStatus === 'unpaid' && b.departureId));

    assert.ok(plan.filter(b => b.departureDate < NOW && b.status !== 'cancelled')
      .every(b => b.status === 'completed' && b.paymentStatus === 'paid' && b.departureId === null));
    assert.ok(plan.every(b => b.bookingDate <= NOW && b.departureDate > b.bookingDate));
    assert.ok(plan.every(b => b.bookingDate >= customers[b.customerIdx].createdAt), 'dat truoc khi tao tai khoan');

    for (const [id, n] of Object.entries(guestsByDeparture(plan))) {
      assert.ok(n <= slotsOf(tours, id), `chuyen ${id}: ${n} khach > ${slotsOf(tours, id)} ghe`);
    }
    assert.ok(!plan.some(b => b.departureId && ['t4', 't5'].includes(String(b.tourId)) && b.departureDate > NOW));

    // Khach moi (createdAt) 30 ngay gan nhat tang so voi 30 ngay truoc (the "User growth" tren dashboard)
    const age = c => (NOW - c.createdAt) / DAY;
    const ur = customers.filter(c => age(c) < 30).length / customers.filter(c => age(c) >= 30 && age(c) < 60).length;
    assert.ok(ur >= 1.05 && ur <= 1.35, `tang truong khach moi ${ur.toFixed(3)}`);

    const byCustomer = countBy(plan, b => b.customerIdx);
    customers.forEach((c, i) => {
      const mine = plan.filter(b => b.customerIdx === i);
      if (c.persona === 'lapsed') {
        assert.ok(mine.length >= 2 && mine.every(b => NOW - b.bookingDate >= 270 * DAY), `lapsed ${i}`);
      }
      if (c.persona === 'new') {
        assert.ok(NOW - c.createdAt <= 60 * DAY && byCustomer[i] === 1, `new ${i}`);
      }
      if (c.persona === 'one_time') assert.strictEqual(byCustomer[i], 1, `one_time ${i}`);
    });
    const shares = countBy(customers, c => c.persona);
    assert.strictEqual(shares.loyal_high, 30);
    assert.strictEqual(shares.one_time, 75);
  }],

  ['plan: khach kieu new dang ky nghieng ve 30 ngay gan nhat (dashboard: user growth duong)', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers } = require('../scripts/seed-ml/plan');
    let recent = 0, prev = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const c of planCustomers({ existingUsers: [], total: 300, now: NOW, rnd: rng(seed) }).filter(x => x.persona === 'new')) {
        if (NOW - c.createdAt < 30 * DAY) recent++; else prev++;
      }
    }
    assert.ok(recent / prev >= 1.1, `new: ${recent} gan nhat / ${prev} truoc`);
  }],

  ['plan: nguoi dung cu duoc giu id va gan kieu hanh vi', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers } = require('../scripts/seed-ml/plan');
    const existing = [{ _id: 'u1', fullName: 'A', email: 'a@x.com', createdAt: addDays(NOW, -400) }];
    const c = planCustomers({ existingUsers: existing, total: 10, now: NOW, rnd: rng(2) });
    assert.strictEqual(c.length, 10);
    assert.strictEqual(c[0].userId, 'u1');
    assert.ok(c[0].persona);
    assert.ok(c.slice(1).every(x => x.userId === null && /@seed\.cmptravel\.test$/.test(x.email)));
  }],

  ['money: gia that, du phong, VIP luc dat tang dan, vi khop tong chi', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers, planBookings } = require('../scripts/seed-ml/plan');
    const { priceBookings, walletFor } = require('../scripts/seed-ml/money');
    const { calculateVIPLevel } = require('../services/vipService');
    const tours = fakeTours();
    const toursById = new Map(tours.map(t => [String(t._id), t]));
    const customers = planCustomers({ existingUsers: [], total: 300, now: NOW, rnd: rng(1) });
    const priced = priceBookings(planBookings({ customers, tours, now: NOW, rnd: rng(1) }), toursById);

    assert.ok(priced.every(b => b.totalAmount > 0 && Number.isInteger(b.totalAmount)), 'totalAmount');
    assert.ok(priced.every(b => (b.rooms.deluxe || 0) * 3 + (b.rooms.family || 0) * 4 >= b.adults + b.children), 'suc chua phong');
    assert.ok(priced.every(b => b.totalAmount <= b.tourBaseCost), 'giam VIP khong lam tang gia');

    const order = { bronze: 0, silver: 1, gold: 2, platinum: 3, diamond: 4 };
    const loyalIdx = customers.findIndex(c => c.persona === 'loyal_high');
    const mine = priced.filter(b => b.customerIdx === loyalIdx);
    const levels = mine.map(b => order[b.vipLevelAtBooking]);
    assert.deepStrictEqual(levels, levels.slice().sort((a, b) => a - b), 'hang VIP luc dat phai tang dan');

    const w = walletFor(mine);
    const paid = mine.filter(b => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0);
    assert.strictEqual(w.totalSpent, paid, 'totalSpent chi tinh booking da tra, chua hoan');
    assert.strictEqual(w.membershipLevel, calculateVIPLevel(w.totalSpent));
    assert.ok(w.transactions.every(t => ['topup', 'payment', 'refund'].includes(t.type) && t.status === 'completed'));
    assert.strictEqual(w.transactions.filter(t => t.type === 'payment').length, mine.filter(b => b.paymentStatus !== 'unpaid').length);
    assert.strictEqual(w.transactions.filter(t => t.type === 'refund').length, mine.filter(b => b.status === 'cancelled').length);
    const balance = w.transactions.reduce((s, t) => s + (t.type === 'payment' ? -t.amount : t.amount), 0);
    assert.ok(balance >= 0 && balance === w.balance, `so du ${balance} / ${w.balance}`);
    assert.ok(w.membershipLevel === 'bronze' ? w.vipSince === null : w.vipSince instanceof Date);
  }],

  ['money: khach chi co booking huy -> totalSpent 0, bronze', () => {
    const { walletFor } = require('../scripts/seed-ml/money');
    const w = walletFor([{ bookingDate: addDays(NOW, -50), cancelledAt: addDays(NOW, -45), totalAmount: 9000, status: 'cancelled', paymentStatus: 'refunded' }]);
    assert.strictEqual(w.totalSpent, 0);
    assert.strictEqual(w.membershipLevel, 'bronze');
    assert.strictEqual(w.vipSince, null);
  }],

  ['reviews: planReviews dung ty le, phan bo sao, lech khia canh', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planReviews, ASPECTS } = require('../scripts/seed-ml/reviews');
    const done = Array.from({ length: 1000 }, (_, i) => ({ bookingId: `b${i}`, tourName: 'Kyoto', pois: ['Fushimi Inari', 'Gion'] }));
    const specs = planReviews(done, rng(3));
    assert.ok(specs.length >= 780 && specs.length <= 860, `so danh gia ${specs.length}`);
    const stars = countBy(specs, s => s.rating);
    [1, 2, 3].forEach(r => assert.ok(stars[r] >= 0.08 * specs.length, `sao ${r}: ${stars[r]}`));
    const vi = specs.filter(s => s.lang === 'vi').length / specs.length;
    assert.ok(vi >= 0.25 && vi <= 0.35, `ty le vi ${vi}`);
    assert.ok(specs.every(s => ASPECTS.every(a => s.detailedRating[a] >= 1 && s.detailedRating[a] <= 5)));
    const off = specs.filter(s => ASPECTS.some(a => Math.abs(s.detailedRating[a] - s.rating) >= 2)).length / specs.length;
    assert.ok(off >= 0.10 && off <= 0.22, `ty le lech ${off}`);
    assert.ok(specs.filter(s => s.voice === 'vi_no_diacritics').every(s => s.lang === 'vi'));
  }],

  ['reviews: generateTexts loai cau hong, thu lai 503, dung dem, nhan dung', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { generateTexts, polarity } = require('../scripts/seed-ml/reviews');
    const spec = (i, lang) => ({ bookingId: `b${i}`, tourName: 'Kyoto', pois: ['Gion'], rating: 4, lang, length: 'short', voice: 'couple',
      detailedRating: { guide: 5, accommodation: 2, transportation: 3, food: 4, activities: 4, valueForMoney: 1 } });
    const specs = [spec(0, 'en'), spec(1, 'vi'), spec(2, 'en')];
    const good = {
      b0: { text: 'Our guide Kenji was brilliant and funny, but the hotel room smelled of smoke all week.', mentioned: ['guide', 'accommodation'] },
      b1: { text: 'Hướng dẫn viên rất nhiệt tình, nhưng giá tour quá cao so với những gì nhận được.', mentioned: ['guide', 'valueForMoney'] },
      b2: { text: 'The bus between temples was slow and cramped, though dinner in Gion made up for it.', mentioned: ['transportation', 'food'] }
    };
    const replies = [
      () => ({ content: 'not json at all' }),
      () => ({ content: JSON.stringify([
        { id: 'b0', ...good.b0 },
        { id: 'b1', text: 'Huong dan vien nhiet tinh nhung gia qua cao so voi chat luong.', mentioned: ['guide'] }, // vi khong dau -> loai
        { id: 'b2', text: 'Solid 5 stars, the bus was slow but dinner was great in Gion.', mentioned: ['food'] }     // "5 stars" -> loai
      ]) }),
      () => { const e = new Error('overloaded'); e.status = 503; throw e; },
      () => ({ content: '```json\n' + JSON.stringify([{ id: 'b1', ...good.b1 }, { id: 'b2', ...good.b2 }]) + '\n```' })
    ];
    let calls = 0;
    const llm = { invoke: async () => replies[Math.min(calls++, replies.length - 1)]() };
    const cacheFile = path.join(os.tmpdir(), `seed-ml-cache-${process.pid}.jsonl`);
    try {
      const out = await generateTexts(specs, { llm, cacheFile, batch: 10, delayMs: 1, log: () => {} });
      assert.strictEqual(out.length, 3);
      assert.ok(out.every(o => o.text && o.text.length >= 40));
      assert.strictEqual(out.find(o => o.bookingId === 'b1').text, good.b1.text);
      assert.deepStrictEqual(out.find(o => o.bookingId === 'b0').labels, { guide: polarity(5), accommodation: polarity(2) });
      assert.strictEqual(calls, 4, `goi LLM ${calls} lan`);
      calls = 0;
      const again = await generateTexts(specs, { llm, cacheFile, batch: 10, delayMs: 1, log: () => {} });
      assert.strictEqual(calls, 0, 'chay lai phai doc dem');
      assert.deepStrictEqual(again.map(o => o.text), out.map(o => o.text));
    } finally { fs.rmSync(cacheFile, { force: true }); }
  }],

  ['reviews: loi "Request timed out." (khong co status) duoc thu lai', async () => {
    const { generateTexts } = require('../scripts/seed-ml/reviews');
    const s = { bookingId: 'z1', tourName: 'Kyoto', pois: [], rating: 5, lang: 'en', length: 'short', voice: 'solo',
      detailedRating: { guide: 5, accommodation: 5, transportation: 5, food: 5, activities: 5, valueForMoney: 5 } };
    let calls = 0;
    const llm = { invoke: async () => {
      if (calls++ === 0) throw new Error('Request timed out.');
      return { content: JSON.stringify([{ id: 'z1', text: 'Every single day was a joy and our guide made the whole group feel at home.', mentioned: ['guide'] }]) };
    } };
    const out = await generateTexts([s], { llm, cacheFile: null, delayMs: 1, log: () => {} });
    assert.strictEqual(out.length, 1);
    assert.strictEqual(calls, 2);
  }],

  ['reviews: validateText', () => {
    const { validateText } = require('../scripts/seed-ml/reviews');
    const base = { lang: 'en', voice: 'couple', mentioned: ['food'], text: 'Dinner at the riverside market was the best meal we had on the whole trip.' };
    assert.strictEqual(validateText(base, []), null);
    assert.match(validateText({ ...base, text: 'Too short.' }, []), /ngan/);
    assert.match(validateText({ ...base, mentioned: ['wifi'] }, []), /khia canh/);
    assert.match(validateText({ ...base, text: base.text + ' 4 sao.' }, []), /so sao/);
    assert.match(validateText(base, [base.text.replace('best', 'nicest')]), /trung/);
    assert.strictEqual(validateText({ ...base, lang: 'vi', voice: 'vi_no_diacritics', text: 'Bua toi o cho dem ben song ngon nhat ca chuyen, gia lai re.' }, []), null);
    // Danh gia ngan ('tiny'): cho phep tu 12 ky tu
    assert.strictEqual(validateText({ ...base, length: 'tiny', lang: 'vi', voice: 'vi_no_diacritics', text: 'ks ban, xe cu' }, []), null);
    assert.match(validateText({ ...base, length: 'tiny', text: 'ok' }, []), /ngan/);
  }],

  ['reviews: shortSpecs - danh gia ngan, khoa theo tour, nhieu tieng Viet khong dau', () => {
    const { shortSpecs } = require('../scripts/seed-ml/reviews');
    const tours = Array.from({ length: 6 }, (_, i) => ({ _id: `t${i}`, name: `Tour ${i}`, attractions: ['A', 'B'] }));
    const s = shortSpecs(tours, 300);
    assert.strictEqual(s.length, 300);
    assert.ok(s.every(x => x.length === 'tiny' && /^t\d#s\d+$/.test(x.key) && x.tourName));
    assert.strictEqual(new Set(s.map(x => x.key)).size, 300);
    const vi = s.filter(x => x.lang === 'vi');
    assert.ok(vi.length / 300 >= 0.35 && vi.length / 300 <= 0.45, `vi ${vi.length}`);
    assert.ok(vi.filter(x => x.voice === 'vi_no_diacritics').length / vi.length >= 0.4);
  }],

  ['plan: completed chi khi chuyen da ve (ngay di + thoi luong < hom nay)', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers, planBookings } = require('../scripts/seed-ml/plan');
    const tours = fakeTours().map(t => ({ ...t, durationDays: 14 }));
    const customers = planCustomers({ existingUsers: [], total: 300, now: NOW, rnd: rng(1) });
    const plan = planBookings({ customers, tours, now: NOW, rnd: rng(1) });
    const bad = plan.filter(b => b.status === 'completed' && addDays(b.departureDate, 13) >= NOW);
    assert.strictEqual(bad.length, 0, `${bad.length} booking completed khi khach con dang di`);
  }],
  ['plan: nhieu nguoi dung cu hon so kieu khac "new" -> moi nguoi van co kieu hanh vi', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers, planBookings, BOOKINGS_PER } = require('../scripts/seed-ml/plan');
    const existingUsers = Array.from({ length: 290 }, (_, i) => ({ _id: `u${i}`, fullName: `U ${i}`, email: `u${i}@x`, createdAt: addDays(NOW, -800) }));
    const customers = planCustomers({ existingUsers, total: 300, now: NOW, rnd: rng(1) });
    assert.ok(customers.every(c => BOOKINGS_PER[c.persona]), 'co khach khong co kieu hanh vi');
    assert.doesNotThrow(() => planBookings({ customers, tours: fakeTours(), now: NOW, rnd: rng(1) }));
  }],
  ['docs: booking da tra co chung tu thanh toan, booking huy co ngay + ly do, nhan seed noi bo', () => {
    const { bookingDoc } = require('../scripts/seed-ml/docs');
    const tour = fakeTours()[0];
    const customer = { userId: 'u1', name: 'A B', email: 'a@seed.cmptravel.test' };
    const base = { tourId: 't1', departureDate: addDays(NOW, -40), bookingDate: addDays(NOW, -60), adults: 2, children: 0, rooms: 1,
      tourBaseCost: 1800, vipLevelAtBooking: 'bronze', vipDiscount: 0, subtotal: 1800, totalAmount: 1800 };
    const paid = bookingDoc({ ...base, status: 'completed', paymentStatus: 'paid' }, customer, tour);
    assert.strictEqual(paid.paymentDetails.paidAmount, 1800);
    assert.strictEqual(+paid.paymentDetails.paidAt, +base.bookingDate);
    assert.strictEqual(paid.cmpWalletPayment.paymentConfirmed, true);
    assert.strictEqual(paid.cmpWalletPayment.amountDeducted, 1800);
    assert.ok(!paid.customerInfo.specialRequests, 'khong dung ghi chu cua khach lam nhan seed');
    assert.deepStrictEqual(paid._raw, { seedMl: { tag: 'SEED-ML', seats: 0 } });
    assert.strictEqual(+paid.checkoutDate, +addDays(base.departureDate, 4));

    const cancelledAt = addDays(NOW, -50);
    const c = bookingDoc({ ...base, status: 'cancelled', paymentStatus: 'refunded', cancelledAt }, customer, tour);
    assert.strictEqual(+c.cancellationDate, +cancelledAt);
    assert.ok(c.cancellationReason);
    assert.strictEqual(c.paymentDetails.paidAmount, 1800);
    assert.match(c.paymentDetails.paymentNote, /Refunded \$1800 \(100%\)/);

    const pending = bookingDoc({ ...base, status: 'pending', paymentStatus: 'unpaid' }, customer, tour);
    assert.strictEqual(pending.paymentDetails.paidAmount, 0);
    assert.strictEqual(pending.cmpWalletPayment, undefined);
  }],
  ['db: seatsToRelease chi tra ghe booking seed con giu cho (app da huy thi khong tra lan nua)', () => {
    const { seatsToRelease } = require('../scripts/seed-ml/db');
    const b = (id, status, seats, dep = 'd1') => ({ _id: id, tourId: 't1', departureId: dep, status, seedMl: seats == null ? undefined : { tag: 'SEED-ML', seats } });
    const out = seatsToRelease([
      b('a', 'confirmed', 2), b('b', 'pending', 3), b('c', 'cancelled', 2), // c: app da huy va da tra ghe
      b('d', 'confirmed', 0), // tru ghe that bai -> khong giu
      b('e', 'confirmed', null), // booking cu chua co nhan ghe
      b('f', 'confirmed', 1, 'd2'),
    ]);
    assert.deepStrictEqual(out, [
      { bookingId: 'a', tourId: 't1', departureId: 'd1', seats: 2 },
      { bookingId: 'b', tourId: 't1', departureId: 'd1', seats: 3 },
      { bookingId: 'f', tourId: 't1', departureId: 'd2', seats: 1 },
    ]);
  }],
  ['db: walletRemoval go ca khoan hoan app tao cho booking seed, so du tru dung', () => {
    const { walletRemoval } = require('../scripts/seed-ml/db');
    const tx = [
      { type: 'topup', amount: 2000, reference: 'SEED-ML' },
      { type: 'payment', amount: 1800, reference: 'SEED-ML' },
      { type: 'refund', amount: 900, reference: 'b42' }, // app hoan 50% khi khach huy booking seed b42
      { type: 'topup', amount: 500, reference: 'real' }, // giao dich that
    ];
    const r = walletRemoval(tx, new Set(['b42']));
    assert.deepStrictEqual(r.references.sort(), ['SEED-ML', 'b42']);
    assert.strictEqual(r.net, 2000 - 1800 + 900);
    assert.deepStrictEqual(walletRemoval([{ type: 'topup', amount: 5, reference: 'x' }], new Set()), { references: [], net: 0 });
  }],
  ['reviews: reviewLinks ghep booking <-> danh gia theo verified.bookingId', () => {
    const { reviewLinks } = require('../scripts/seed-ml/reviews');
    const comments = [
      { _id: 'c2', verified: { bookingId: 'SEED-ML:b2' } },
      { _id: 'c1', verified: { bookingId: 'SEED-ML:b1' } },
      { _id: 'cx', verified: { bookingId: 'khac' } },
    ];
    assert.deepStrictEqual(reviewLinks(comments).sort((a, b) => a.bookingId.localeCompare(b.bookingId)),
      [{ bookingId: 'b1', reviewId: 'c1' }, { bookingId: 'b2', reviewId: 'c2' }]);
  }],
  ['plan: cung hat giong -> cung du lieu', () => {
    const { rng } = require('../scripts/seed-ml/random');
    const { planCustomers, planBookings } = require('../scripts/seed-ml/plan');
    const run = () => {
      const customers = planCustomers({ existingUsers: [], total: 50, now: NOW, rnd: rng(7) });
      return JSON.stringify(planBookings({ customers, tours: fakeTours(), now: NOW, rnd: rng(7) }));
    };
    assert.strictEqual(run(), run());
  }]
];

(async () => {
  let pass = 0;
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.message.split('\n')[0]}`); }
  }
  console.log(`\nseed-ml: ${pass === cases.length ? 'all passed' : `${pass}/${cases.length} passed`}`);
  process.exitCode = pass === cases.length ? 0 : 1;
})();

module.exports = { NOW, DAY, addDays, fakeTours };

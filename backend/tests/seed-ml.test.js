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

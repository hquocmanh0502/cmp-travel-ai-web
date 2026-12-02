/**
 * Smart Tour: kiem tra thuat toan tren DO THI NHO TU DUNG, biet truoc dap an.
 * Khong can DB, khong can mang.
 *
 *   node tests/smart-tour.test.js      (hoac: npm run test:smart-tour)
 *
 * Danh gia tren du lieu that (vet can, baseline, do nhay trong so):
 *   node scripts/eval-smart-tour.js
 */
const assert = require('assert');
const st = require('../services/smartTourService');

const { addDays } = st.helpers;
const { MAX_WAIT_DAYS } = st.CONSTANTS;

// ---------------------------------------------------------------- du lieu gia

const OPS = { arrivalPickup: { from: '08:00' }, departureTransfer: { from: '06:00' }, latestArrival: '21:00' };

/** Tour toi gian dung du cac truong ma buildPlans / planConnection doc. */
function tour(id, { days, tz = 'Europe/Paris', departures = [], slots = 10, legs = {}, minAge = 0, physical = 2 }) {
  const availability = departures.map(d => ({ startDate: new Date(`${d}T00:00:00Z`), availableSlots: typeof slots === 'object' ? (slots[d] ?? 10) : slots }));
  return {
    id, name: id, durationDays: days, timezone: tz, minAge, physicalLevel: physical,
    operations: OPS, checkOutTime: '12:00',
    logistics: { airport: { transferMinutes: 45 }, ground: { transferMinutes: 30 } },
    availability,
    departuresByDay: Object.fromEntries(availability.map(a => [a.startDate.toISOString().slice(0, 10), a])),
    legTo: Object.fromEntries(Object.entries(legs).map(([to, l]) => [to, { toTourId: to, mode: 'flight', distanceKm: 500, ...l }])),
    poiThemes: {}, poiNames: {}, food: []
  };
}

/** Input da chuan hoa, ngay xa trong tuong lai de normalizeInput khong doi ngay. */
const D0 = '2030-06-01';
const input = (over = {}) => st.normalizeInput({ startFrom: D0, startTo: addDays(D0, 6), days: 8, budget: 9999, adults: 2, ...over });

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

// ---------------------------------------------------------------- mui gio

test('localToUtc / utcToLocal: Paris 12:00 mua dong = 11:00Z, mua he = 10:00Z', () => {
  assert.strictEqual(new Date(st.localToUtc('2030-01-15', '12:00', 'Europe/Paris')).toISOString(), '2030-01-15T11:00:00.000Z');
  assert.strictEqual(new Date(st.localToUtc('2030-07-15', '12:00', 'Europe/Paris')).toISOString(), '2030-07-15T10:00:00.000Z');
});

test('localToUtc: dung ngay doi gio mua he (31/03/2030, chau Au) van dung', () => {
  // 31/03/2030 02:00 -> 03:00; 12:00 hom do da la gio mua he (UTC+2)
  assert.strictEqual(new Date(st.localToUtc('2030-03-31', '12:00', 'Europe/Paris')).toISOString(), '2030-03-31T10:00:00.000Z');
  assert.deepStrictEqual(st.utcToLocal(Date.parse('2030-03-31T10:00:00Z'), 'Asia/Tokyo'), { day: '2030-03-31', time: '19:00' });
});

// ---------------------------------------------------------------- chang noi

test('Chang noi den truoc 21:00 -> tour sau bat dau NGAY HOM DO, 0 dem noi', () => {
  const A = tour('A', { days: 3, legs: { B: { durationHours: 1.5 } } });
  const B = tour('B', { days: 3, tz: 'Europe/Amsterdam' });
  const c = st.planConnection(A, B, '2030-06-03');
  // Roi KS 12:00 + 45 + 90 + 45 phut = 15:00
  assert.strictEqual(c.arriveAt, '15:00');
  assert.strictEqual(c.earliestStart, '2030-06-03');
  assert.strictEqual(c.connectionNights, 0);
});

test('Chang noi den sau 21:00 -> tour sau bat dau hom sau, +1 dem noi', () => {
  // Bay 10h: roi 06:00 (xe som) -> den 17:30, nhung de chac chan bat buoc den muon
  const A = tour('A', { days: 3, legs: { B: { durationHours: 10 } } });
  A.operations = { ...OPS, departureTransfer: undefined }; // chi con gio tra phong 12:00
  const B = tour('B', { days: 3 });
  const c = st.planConnection(A, B, '2030-06-03');
  assert.strictEqual(c.arriveAt, '23:30');
  assert.strictEqual(c.earliestStart, '2030-06-04');
  assert.strictEqual(c.connectionNights, 1);
});

test('Chang noi qua mui gio Paris -> Tokyo: dung gio dia phuong, chon phuong an it dem hon', () => {
  const A = tour('A', { days: 3, legs: { T: { durationHours: 12 } } });
  const T = tour('T', { days: 4, tz: 'Asia/Tokyo' });
  const c = st.planConnection(A, T, '2030-01-10');
  // Tra phong 12:00 Paris (11:00Z) + 13.5h = 00:30Z = 09:30 Tokyo ngay 11 -> 0 dem.
  // Xe 06:00 cung bat dau ngay 11 nhung den 03:30 (truoc gio don) -> 1 dem -> bi loai.
  assert.strictEqual(c.leaveAt, '12:00');
  assert.strictEqual(c.arriveDay, '2030-01-11');
  assert.strictEqual(c.arriveAt, '09:30');
  assert.strictEqual(c.connectionNights, 0);
});

test('Khong co chang A -> B thi khong noi duoc', () => {
  assert.strictEqual(st.planConnection(tour('A', { days: 3 }), tour('B', { days: 3 }), D0), null);
});

// ---------------------------------------------------------------- tim kiem DFS

/**
 * Do thi mau (moi chang 1.5h, den cung ngay):
 *   A (3 ngay) khoi hanh 01/06        A -> B, A -> C, B -> C
 *   B (3 ngay) khoi hanh 03/06 va 04/06
 *   C (2 ngay) khoi hanh 05/06 (co 1 ghe), 06/06
 *   D (4 ngay) khoi hanh 02/06, khong noi voi ai
 */
function toyCatalog() {
  const leg = { durationHours: 1.5 };
  return {
    A: tour('A', { days: 3, departures: ['2030-06-01'], legs: { B: leg, C: leg } }),
    B: tour('B', { days: 3, departures: ['2030-06-03', '2030-06-04'], legs: { C: leg } }),
    C: tour('C', { days: 2, departures: ['2030-06-05', '2030-06-06'], slots: { '2030-06-05': 1 } }),
    D: tour('D', { days: 4, departures: ['2030-06-02'] })
  };
}
const plansKeys = (plans) => plans.map(p => p.stops.map(s => `${s.tour.id}@${s.startDay.slice(5)}`).join('>')).sort();

test('DFS tren do thi mau: dung tap ke hoach tinh tay (2 nguoi, 8 ngay, toi thieu 5 ngay)', () => {
  // Tinh tay (moi chang den 15:00 cung ngay -> tour sau bat dau ngay ket thuc tour truoc):
  //   A@01 (01-03) -> B@03 (03-05)                 = 5 ngay  ✓
  //   A@01 -> B@03 -> C: C@05 chi 1 ghe, cho 1 ngay -> C@06 (06-07) = 7 ngay ✓
  //   A@01 -> C: C khong co chuyen 03/06 hay 04/06  ✗
  //   B@03 -> C@06 (cho 1 ngay)                    = 5 ngay  ✓
  //   B@04 -> C@06                                 = 4 ngay  ✗ (< 8 - 3)
  //   tour don A, B (3 ngay), D (4 ngay)           ✗ (< 5 ngay); C 2 ngay khong dung mot minh
  const got = plansKeys(st.buildPlans(toyCatalog(), input()));
  assert.deepStrictEqual(got, ['A@06-01>B@06-03', 'A@06-01>B@06-03>C@06-06', 'B@06-03>C@06-06']);
});

test('DFS: moi ke hoach thoa rang buoc (khong lap tour, du ngay, du ghe, cho <= 1 ngay)', () => {
  const inp = input();
  const plans = st.buildPlans(toyCatalog(), inp);
  assert(plans.length > 0);
  for (const p of plans) {
    const ids = p.stops.map(s => s.tour.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'lap tour');
    assert(p.totalDays <= inp.days && p.totalDays >= inp.days - 3, `so ngay ${p.totalDays}`);
    p.stops.forEach(s => assert(s.departure.availableSlots >= inp.seats, 'thieu ghe'));
    p.connections.forEach(c => assert(c.waitDays >= 0 && c.waitDays <= MAX_WAIT_DAYS, 'cho qua lau'));
    if (p.stops.length === 1) assert(p.stops[0].tour.durationDays >= 3, 'tour don 2 ngay');
  }
});

test('DFS: chang noi den cung ngay -> tour sau bat dau dung ngay ket thuc tour truoc', () => {
  const plans = st.buildPlans(toyCatalog(), input());
  const ab = plans.find(p => p.stops.map(s => s.tour.id).join('>') === 'A>B');
  assert(ab, 'phai co ke hoach A>B');
  assert.strictEqual(ab.stops[1].startDay, '2030-06-03');
  assert.strictEqual(ab.connections[0].connectionNights, 0);
});

test('DFS: ghe khong du -> bo qua chuyen do, lay chuyen sau trong gioi han cho 1 ngay', () => {
  const plans = st.buildPlans(toyCatalog(), input());
  const abc = plans.find(p => p.stops.map(s => s.tour.id).join('>') === 'A>B>C');
  assert(abc, 'phai co A>B>C');
  // B ket thuc 05/06; chuyen C 05/06 chi 1 ghe -> lay 06/06, cho 1 ngay = +1 dem
  assert.strictEqual(abc.stops[2].startDay, '2030-06-06');
  assert.strictEqual(abc.connections[1].waitDays, 1);
  assert.strictEqual(abc.connections[1].connectionNights, 1);
  // Doan 1 nguoi thi lay duoc chuyen 05/06
  const solo = st.buildPlans(toyCatalog(), input({ adults: 1 }));
  const abc1 = solo.find(p => p.stops.map(s => s.tour.id).join('>') === 'A>B>C');
  assert.strictEqual(abc1.stops[2].startDay, '2030-06-05');
});

test('DFS: maxTours = 1 chi tra tour don (Level A); khach it ngay thi khong vuot so ngay', () => {
  // 5 ngay -> toi thieu 2 ngay; C (2 ngay) van khong duoc dung mot minh
  const only1 = plansKeys(st.buildPlans(toyCatalog(), input({ days: 5, maxTours: 1 })));
  assert.deepStrictEqual(only1, ['A@06-01', 'B@06-03', 'B@06-04', 'D@06-02']);
  const short = st.buildPlans(toyCatalog(), input({ days: 4 }));
  assert(short.every(p => p.totalDays <= 4));
});

test('DFS: tour vuot do tuoi / the luc bi loai', () => {
  const cat = toyCatalog();
  cat.D.minAge = 12;
  cat.B.physicalLevel = 5;
  const plans = st.buildPlans(cat, input({ childAges: [6], maxPhysical: 3 }));
  assert(plans.every(p => p.stops.every(s => s.tour.id !== 'D' && s.tour.id !== 'B')));
});

// ---------------------------------------------------------------- cham diem

test('interestCoverage: 3 diem rat noi tieng = du diem; khong chon so thich = 1', () => {
  const t = tour('X', { days: 3 });
  t.poiThemes = { museum: 3, nature: 1.5 };
  t.poiNames = { museum: ['Louvre', 'Orsay', 'Pompidou'], nature: ['Park'] };
  const c = st.interestCoverage(t, ['museum', 'nature', 'beach']);
  assert.strictEqual(c.support.museum, 1);
  assert.strictEqual(c.support.nature, 0.5);
  assert.strictEqual(c.support.beach, 0);
  assert.strictEqual(Math.round(c.score * 1000), 500);
  assert.strictEqual(st.interestCoverage(t, []).score, 1);
});

test('WEIGHTS tong = 1', () => {
  const sum = Object.values(st.WEIGHTS).reduce((a, b) => a + b, 0);
  assert(Math.abs(sum - 1) < 1e-9, String(sum));
});

// ---------------------------------------------------------------- dau vao

test('normalizeInput: tre 12+ tinh nguoi lon, em be khong chiem ghe, so thich la bi bo qua', () => {
  const i = input({ adults: 2, childAges: [13, 5, 1], interests: ['museum', 'casino'] });
  assert.strictEqual(i.adults, 3);
  assert.strictEqual(i.children, 1);
  assert.strictEqual(i.infants, 1);
  assert.strictEqual(i.seats, 4);
  assert.deepStrictEqual(i.interests, ['museum']);
  assert(i.notes.some(n => n.includes('casino')));
});

test('normalizeInput: ngay qua khu -> loi 400', () => {
  assert.throws(() => st.normalizeInput({ startFrom: '2020-01-01', startTo: '2020-01-10', days: 5, budget: 1000, adults: 1 }), e => e.status === 400);
});

// ---------------------------------------------------------------- chay

(async () => {
  let pass = 0;
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.message}`); }
  }
  console.log(`\n${pass}/${cases.length} passed`);
  process.exit(pass === cases.length ? 0 : 1);
})();

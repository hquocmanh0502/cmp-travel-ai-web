// Lap ke hoach khach + booking cho du lieu mo phong ML dashboard (ham thuan,
// khong dung DB). Xem docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md
//
// Thu tu: nhap ngay dat theo xu huong x mua vu -> chinh tang truong 30 ngay ->
// chon booking huy -> quyet dinh chuyen tuong lai (confirmed / pending) va
// gan chuyen con ghe trong tour.availability -> chinh lai tang truong lan cuoi.

const { intBetween, pick, shuffle, weighted } = require('./random');

const DAY = 86400000;
const SPAN_DAYS = 540;            // ~18 thang
const HORIZON_DAYS = 120;         // chuyen tuong lai toi da
const MIN_LEAD = 7;               // dat truoc it nhat 7 ngay
const MAX_LEAD = 90;
const CANCEL_RATE = 0.065;
const TARGET_CONFIRMED = 50;
// Booking chua tra chi con "pending" trong han giu cho (services/bookingExpiryService: 3 ngay)
const PENDING_DAYS = 2;
const GROWTH = [1.12, 1.18];      // 30 ngay gan nhat / 30 ngay truoc

// Ty le kieu khach (spec). So booking moi kieu duoc tang so voi bang trong
// spec de tong dat ~1.200 booking (xem ledger: Ruling T1).
const PERSONAS = { loyal_high: 0.10, regular: 0.25, bargain: 0.20, one_time: 0.25, lapsed: 0.10, new: 0.10 };
const BOOKINGS_PER = { loyal_high: [7, 13], regular: [3, 7], bargain: [3, 5], one_time: [1, 1], lapsed: [3, 6], new: [1, 1] };

const FIRST = ['Emma', 'James', 'Sofia', 'Liam', 'Olivia', 'Noah', 'Mia', 'Lucas', 'Chloe', 'Ethan', 'Hannah', 'Daniel',
  'Grace', 'Mateo', 'Ava', 'Leon', 'Isabella', 'Sarah', 'Victor', 'Yuki', 'Oscar', 'Priya', 'Arjun', 'Lena', 'Kenji',
  'Amelie', 'Diego', 'Freya', 'Omar', 'Nora', 'Anh', 'Minh', 'Lan', 'Huy', 'Trang', 'Duc', 'Thao', 'Quan', 'Linh', 'Nam'];
const LAST = ['Wilson', 'Carter', 'Rossi', 'Brown', 'Tanaka', 'Hernandez', 'Muller', 'Dubois', 'Kim', 'Sato', 'Patel',
  'Silva', 'Novak', 'Larsen', 'Costa', 'Nguyen', 'Tran', 'Le', 'Pham', 'Hoang', 'Vu', 'Dang', 'Bui', 'Do'];

/** Xu huong tang tuyen tinh 1.0 -> 2.6 trong 18 thang x he so mua. */
function monthlyWeight(date, now) {
  const start = now.getTime() - SPAN_DAYS * DAY;
  const p = Math.min(1, Math.max(0, (date.getTime() - start) / (SPAN_DAYS * DAY)));
  const m = date.getUTCMonth() + 1;
  const season = m >= 6 && m <= 8 ? 1.55 : m <= 2 ? 1.25 : m >= 9 && m <= 11 ? 0.9 : 1.0;
  return (1 + 1.6 * p) * season;
}
const MAX_WEIGHT = 2.6 * 1.55;

/** Ngay ngau nhien trong [from, to] theo mat do monthlyWeight (lay mau loai bo). */
function sampleDate(rnd, from, to, now) {
  const a = from.getTime();
  const b = to.getTime();
  if (b <= a) return new Date(a);
  for (let i = 0; i < 200; i++) {
    const d = new Date(a + rnd() * (b - a));
    if (rnd() * MAX_WEIGHT <= monthlyWeight(d, now)) return d;
  }
  return new Date(a + rnd() * (b - a));
}

function personaList(total) {
  const keys = Object.keys(PERSONAS);
  const counts = keys.map(k => Math.round(total * PERSONAS[k]));
  counts[counts.length - 1] += total - counts.reduce((s, n) => s + n, 0);
  return keys.flatMap((k, i) => Array(Math.max(0, counts[i])).fill(k));
}

/**
 * @returns [{ userId|null, persona, createdAt, name, email }] - nguoi dung cu truoc.
 * Nguoi dung cu khong nhan kieu 'new' (tai khoan da ton tai lau); createdAt cua ho
 * duoc doi som hon neu kieu hanh vi can lich su dai hon.
 */
function planCustomers({ existingUsers = [], total, now, rnd }) {
  const all = shuffle(rnd, personaList(total));
  const nonNew = all.filter(p => p !== 'new');
  const news = all.filter(p => p === 'new');
  const forExisting = nonNew.slice(0, existingUsers.length);
  const rest = shuffle(rnd, [...nonNew.slice(existingUsers.length), ...news]);

  let newCount = 0;
  const recentNew = Math.round(news.length * 0.54);
  const created = persona => {
    // Khach moi nghieng ve 30 ngay gan nhat (~54%) -> the "User growth" tren dashboard duong;
    // tuneUserGrowth khong doi duoc kieu nay (phai dang ky trong 60 ngay, truoc lan dat)
    // Han ngach co dinh ~54% (ty le ~1,15), khong rut ngau nhien: chi ~30 khach nen ty le ngau nhien dao dong qua lon
    if (persona === 'new') return new Date(now.getTime() - (newCount++ < recentNew ? intBetween(rnd, 1, 29) : intBetween(rnd, 30, 59)) * DAY);
    if (persona === 'lapsed') return new Date(now.getTime() - intBetween(rnd, 450, SPAN_DAYS) * DAY);
    // Khach moi tang dan theo thoi gian (cung xu huong voi booking)
    return sampleDate(rnd, new Date(now.getTime() - SPAN_DAYS * DAY), new Date(now.getTime() - 75 * DAY), now);
  };

  const out = existingUsers.slice(0, total).map((u, i) => {
    const persona = forExisting[i] ?? nonNew[i % nonNew.length]; // nguoi dung cu nhieu hon so kieu -> lap vong
    const planned = created(persona);
    const old = u.createdAt ? new Date(u.createdAt) : planned;
    return { userId: u._id, persona, createdAt: old < planned ? old : planned, name: u.fullName, email: u.email };
  });
  for (let i = 0; out.length < total; i++) {
    const persona = rest[i];
    const first = pick(rnd, FIRST);
    const last = pick(rnd, LAST);
    out.push({
      userId: null,
      persona,
      createdAt: created(persona),
      name: `${first} ${last}`,
      email: `${first}.${last}.${out.length}`.toLowerCase() + '@seed.cmptravel.test'
    });
  }
  return out;
}

const priceOf = t => t.pricing?.adult || t.estimatedCost || 1000;

/** Tour hop voi kieu khach: bargain -> 40% re nhat, loyal_high -> 40% dat nhat. */
function tourPools(tours) {
  const sorted = tours.slice().sort((a, b) => priceOf(a) - priceOf(b));
  const k = Math.max(1, Math.round(sorted.length * 0.4));
  return { cheap: sorted.slice(0, k), pricey: sorted.slice(-k), lower: sorted.slice(0, Math.max(1, Math.round(sorted.length * 0.6))), all: sorted };
}

function draftBookings(customers, tours, now, rnd) {
  const pools = tourPools(tours);
  const out = [];
  customers.forEach((c, idx) => {
    const [lo, hi] = BOOKINGS_PER[c.persona];
    const n = intBetween(rnd, lo, hi);
    // Ngay dat rut thang theo xu huong x mua vu trong cua so cua kieu khach (khong
    // phu thuoc createdAt -> doanh thu theo thang dung hinh dang monthlyWeight,
    // khong bi don ve cuoi do so khach tich luy). createdAt dat lai ben duoi.
    const start = new Date(now.getTime() - SPAN_DAYS * DAY);
    const end = c.persona === 'lapsed' ? new Date(now.getTime() - 270 * DAY) : now;
    const from = c.persona === 'new' ? c.createdAt : start;
    const pool = c.persona === 'bargain' ? pools.cheap : c.persona === 'loyal_high' ? pools.pricey
      : c.persona === 'one_time' || c.persona === 'new' ? pools.lower : pools.all;
    for (let i = 0; i < n; i++) {
      // Khach trung thanh: lan dat cuoi nam trong 45 ngay gan nhat
      const recent = c.persona === 'loyal_high' && i === 0;
      const bookingDate = recent
        ? sampleDate(rnd, new Date(Math.max(from.getTime(), now.getTime() - 45 * DAY)), now, now)
        : sampleDate(rnd, from, end, now);
      const tour = pick(rnd, pool);
      const groupBig = c.persona === 'loyal_high' || c.persona === 'regular';
      out.push({
        customerIdx: idx,
        tourId: tour._id,
        bookingDate,
        lead: intBetween(rnd, MIN_LEAD, MAX_LEAD),
        // Doan nho la chu yeu (cap doi), de hang VIP co dang kim tu thap
        adults: Number(weighted(rnd, groupBig ? { 1: 25, 2: 55, 3: 12, 4: 8 } : { 1: 35, 2: 55, 3: 10 })),
        children: rnd() < 0.2 ? intBetween(rnd, 1, 2) : 0
      });
    }
    // Khach dang ky ngay truoc lan dat dau tien (0-20 ngay)
    if (c.persona !== 'new') {
      const first = Math.min(...out.filter(b => b.customerIdx === idx).map(b => b.bookingDate.getTime()));
      const signup = new Date(first - intBetween(rnd, 0, 20) * DAY);
      c.createdAt = signup < c.createdAt ? signup : (c.userId ? c.createdAt : signup);
      if (c.createdAt.getTime() > first) c.createdAt = signup;
    }
  });
  return out;
}

const ageDays = (d, now) => (now.getTime() - d.getTime()) / DAY;
const inWindow = (b, now, from) => { const a = ageDays(b.bookingDate, now); return a >= from && a < from + 30; };

/**
 * Doi bookingDate (+/-30 ngay) cua cac booking qua khu de ty le 30 ngay nam trong
 * GROWTH. movable(b) quyet dinh booking nao duoc doi; shiftDeparture doi ca ngay di.
 */
function tuneGrowth(list, customers, now, rnd, movable, shiftDeparture) {
  for (let guard = 0; guard < 400; guard++) {
    const recent = list.filter(b => inWindow(b, now, 0)).length;
    const prev = list.filter(b => inWindow(b, now, 30)).length;
    const g = prev ? recent / prev : Infinity;
    if (g >= GROWTH[0] && g <= GROWTH[1]) return;
    const dir = g < GROWTH[0] ? +1 : -1;
    const from = dir > 0 ? 30 : 0;
    const cands = list.filter(b => inWindow(b, now, from) && movable(b, dir)
      && (dir > 0 || b.bookingDate.getTime() - 30 * DAY >= customers[b.customerIdx].createdAt.getTime()));
    if (!cands.length) return;
    const b = pick(rnd, cands);
    b.bookingDate = new Date(b.bookingDate.getTime() + dir * 30 * DAY);
    if (shiftDeparture) b.departureDate = new Date(b.departureDate.getTime() + dir * 30 * DAY);
  }
}

const USER_GROWTH = [1.12, 1.25];
/**
 * The "User growth" tren dashboard = khach tao trong 30 ngay gan nhat / 30 ngay truoc.
 * Chi doi createdAt SOM HON (luon con truoc lan dat dau): qua thap -> day khach o
 * cua so truoc ve 60-90 ngay; qua cao -> day khach o cua so gan nhat sang cua so truoc.
 */
function tuneUserGrowth(customers, now, rnd) {
  const age = c => (now.getTime() - c.createdAt.getTime()) / DAY;
  for (let guard = 0; guard < 300; guard++) {
    const recent = customers.filter(c => age(c) < 30);
    const prev = customers.filter(c => age(c) >= 30 && age(c) < 60);
    const g = prev.length ? recent.length / prev.length : Infinity;
    if (g >= USER_GROWTH[0] && g <= USER_GROWTH[1]) return;
    const pool = (g < USER_GROWTH[0] ? prev : recent).filter(c => c.persona !== 'new');
    if (!pool.length) return;
    const c = pick(rnd, pool);
    c.createdAt = new Date(c.createdAt.getTime() - intBetween(rnd, 30, 45) * DAY);
  }
}

/** Cac chuyen tuong lai con ghe, theo tour; slots tru dan trong bo nho. */
function futureDepartures(tours, now) {
  const end = now.getTime() + HORIZON_DAYS * DAY;
  const map = new Map();
  for (const t of tours) {
    const deps = (t.availability || [])
      .filter(a => a.startDate && new Date(a.startDate) > now && new Date(a.startDate).getTime() <= end && (a.availableSlots || 0) > 0)
      .map(a => ({ id: a._id, start: new Date(a.startDate), slots: a.availableSlots }))
      .sort((a, b) => a.start - b.start);
    map.set(String(t._id), deps);
  }
  return map;
}

function takeSeat(deps, guests, earliest) {
  const d = deps.find(x => x.slots >= guests && x.start >= earliest);
  if (d) d.slots -= guests;
  return d || null;
}

/**
 * @returns [{ customerIdx, tourId, departureDate, departureId|null, bookingDate,
 *             adults, children, status, paymentStatus, cancelledAt|null }]
 */
function planBookings({ customers, tours, now, rnd }) {
  const list = draftBookings(customers, tours, now, rnd);
  // So ngay cua tour (giong checkoutDate trong docs.js): ve = ngay di + (ngay - 1)
  const daysOf = new Map(tours.map(t => [String(t._id), t.durationDays || 5]));
  const tripDays = b => (daysOf.get(String(b.tourId)) || 5) - 1;
  // Lan 1: chinh tang truong tren ngay dat (chua co ngay di)
  tuneGrowth(list, customers, now, rnd, () => true, false);

  // Booking huy: dung ty le, chon trong cac booking da dat tren 7 ngay
  const older = list.filter(b => ageDays(b.bookingDate, now) > MIN_LEAD);
  const nCancel = Math.round(list.length * CANCEL_RATE);
  for (const b of shuffle(rnd, older).slice(0, nCancel)) b.cancel = true;

  // Booking dat trong 7 ngay gan nhat bat buoc khoi hanh tuong lai; them
  // cac booking 8-60 ngay de du ~TARGET_CONFIRMED chuyen confirmed.
  const deps = futureDepartures(tours, now);
  const anyFuture = t => (deps.get(String(t)) || []).length > 0;
  const mustFuture = list.filter(b => !b.cancel && ageDays(b.bookingDate, now) <= MIN_LEAD);
  const optional = shuffle(rnd, list.filter(b => !b.cancel && ageDays(b.bookingDate, now) > MIN_LEAD
    && ageDays(b.bookingDate, now) <= 60 && b.lead > ageDays(b.bookingDate, now)));
  const pricey = tourPools(tours).all;

  const placeFuture = b => {
    const earliest = new Date(b.bookingDate.getTime() + MIN_LEAD * DAY);
    let tourId = b.tourId;
    let seat = anyFuture(tourId) ? takeSeat(deps.get(String(tourId)), b.adults + b.children, earliest) : null;
    if (!seat) {
      // Tour khong con chuyen phu hop -> tour co gia gan nhat con ghe
      const base = priceOf(tours.find(t => String(t._id) === String(b.tourId)));
      for (const t of pricey.slice().sort((x, y) => Math.abs(priceOf(x) - base) - Math.abs(priceOf(y) - base))) {
        seat = takeSeat(deps.get(String(t._id)) || [], b.adults + b.children, earliest);
        if (seat) { tourId = t._id; break; }
      }
    }
    if (!seat) return false;
    b.tourId = tourId;
    b.departureId = seat.id;
    b.departureDate = seat.start;
    return true;
  };

  let confirmed = 0;
  for (const b of mustFuture.sort((x, y) => x.bookingDate - y.bookingDate)) {
    if (!placeFuture(b)) { b.drop = true; continue; }
    const pending = ageDays(b.bookingDate, now) <= PENDING_DAYS && rnd() < 0.6;
    b.status = pending ? 'pending' : 'confirmed';
    if (!pending) confirmed++;
  }
  for (const b of optional) {
    if (confirmed >= TARGET_CONFIRMED) break;
    if (placeFuture(b)) { b.status = 'confirmed'; confirmed++; }
  }

  // Con lai: qua khu (completed) hoac huy
  for (const b of list) {
    if (b.drop || b.status) continue;
    // Chuyen qua khu phai VE truoc hom nay (khong danh dau completed khi khach dang di)
    const maxPast = Math.floor(ageDays(b.bookingDate, now)) - 1 - (b.cancel ? 0 : tripDays(b));
    const lead = Math.min(b.lead, Math.max(MIN_LEAD, maxPast));
    b.departureDate = new Date(b.bookingDate.getTime() + lead * DAY);
    b.departureId = null;
    if (b.cancel) {
      b.status = 'cancelled';
      // Huy sau khi dat, truoc ngay di (va khong sau hom nay)
      const last = Math.min(b.departureDate.getTime() - DAY, now.getTime());
      b.cancelledAt = new Date(b.bookingDate.getTime() + rnd() * Math.max(DAY, last - b.bookingDate.getTime()));
    } else if (b.departureDate.getTime() + tripDays(b) * DAY >= now.getTime()) {
      // Chua ve kip -> chuyen sang mot chuyen tuong lai (confirmed); het ghe thi bo
      if (placeFuture(b)) b.status = 'confirmed';
      else b.drop = true;
    } else {
      b.status = 'completed';
    }
  }

  const final = list.filter(b => !b.drop);
  // Lan 2: chinh tang truong bang booking completed (doi ca ngay dat lan ngay di)
  tuneGrowth(final, customers, now, rnd, (b, dir) => b.status === 'completed'
    && (dir < 0 || b.departureDate.getTime() + (30 + tripDays(b)) * DAY < now.getTime())
    && customers[b.customerIdx].persona !== 'lapsed', true);

  tuneUserGrowth(customers, now, rnd);

  return final.sort((x, y) => x.bookingDate - y.bookingDate).map(b => ({
    customerIdx: b.customerIdx,
    tourId: b.tourId,
    departureDate: b.departureDate,
    departureId: b.departureId,
    bookingDate: b.bookingDate,
    adults: b.adults,
    children: b.children,
    status: b.status,
    paymentStatus: b.status === 'pending' ? 'unpaid' : b.status === 'cancelled' ? 'refunded' : 'paid',
    cancelledAt: b.cancelledAt || null
  }));
}

module.exports = { PERSONAS, BOOKINGS_PER, monthlyWeight, planCustomers, planBookings, DAY };

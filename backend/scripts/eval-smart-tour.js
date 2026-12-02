// backend/scripts/eval-smart-tour.js
//
// Danh gia dinh luong Smart Tour. CHI DOC DB, khong ghi gi.
//
//   node scripts/eval-smart-tour.js [--n=50] [--brute=12] [--seed=2026]
//   (hoac: npm run eval:smart-tour)
//
// 4 phan, ket qua in ra man hinh va ghi vao reports/smart-tour-eval.md:
//
//   1. Dung dan: so DFS co cat nhanh (buildPlans) voi VET CAN khong cat nhanh
//      (liet ke moi hoan vi 1-3 tour x moi to hop ngay khoi hanh, chi kiem tra
//      rang buoc o cuoi). Kiem tra: moi ke hoach DFS deu hop le, DFS khong bo sot
//      chuoi tour nao, va diem cao nhat cua DFS = diem cao nhat cua vet can.
//   2. So voi baseline "bo loc thong thuong" (1 tour, loc ngay/ngan sach/so ngay,
//      sap theo gia re nhat hoac rating cao nhat), bang cac chi so DOC LAP voi
//      ham diem cua Smart Tour: % so thich co diem tham quan, % so ngay dung, ...
//   3. Do nhay trong so: tang/giam tung trong so 20% (chuan hoa lai tong = 1),
//      xem top-1 va top-3 thay doi bao nhieu.
//   4. Thoi gian chay va so phuong an.
//
// Kich ban sinh ngau nhien CO SEED (chay lai ra dung kich ban do). Ngay khoi hanh
// tinh tu hom nay, nen ket qua thay doi nhe theo thoi gian (chuyen bi day cho,
// chuyen da chay qua).

require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const st = require('../services/smartTourService');
const { SMARTTOUR_INTERESTS } = require('../config/travel-vocabulary');

const { MAX_WAIT_DAYS, MAX_SHORTER_DAYS, MIN_SINGLE_TOUR_DAYS, MAX_TOURS_PER_PLAN } = st.CONSTANTS;
const { addDays, daysBetween, calendarDay } = st.helpers;

const arg = (name, def) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : def;
};
const N = arg('n', 50);
const N_BRUTE = arg('brute', 12);
const SEED = arg('seed', 2026);

// ---------------------------------------------------------------- tien ich

/** PRNG co seed (mulberry32) de kich ban lap lai duoc. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(SEED);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const sample = (arr, k) => [...arr].sort(() => rand() - 0.5).slice(0, k);

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const quantile = (xs, q) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const pct = (v) => (Number.isNaN(v) ? '-' : `${(v * 100).toFixed(1)}%`);
const num = (v, d = 1) => (Number.isNaN(v) ? '-' : v.toFixed(d));
const keyOf = (p) => p.stops.map(s => s.tour.id).sort().join('+');            // tap tour
const seqOf = (p) => p.stops.map(s => s.tour.id).join('>');                   // chuoi tour co thu tu
const fullKey = (p) => p.stops.map(s => `${s.tour.id}@${s.startDay}`).join('>'); // chuoi + ngay
const time = (fn) => { const t = process.hrtime.bigint(); const r = fn(); return [r, Number(process.hrtime.bigint() - t) / 1e6]; };

// ---------------------------------------------------------------- kich ban

function makeScenario(i) {
  const today = new Date().toISOString().slice(0, 10);
  const startFrom = addDays(today, 1 + Math.floor(rand() * 60));
  const days = pick([5, 6, 7, 8, 9, 10, 12, 14]);
  const adults = pick([1, 2, 2, 2, 3, 4]);
  const childAges = rand() < 0.25 ? [2 + Math.floor(rand() * 10)] : [];
  return {
    id: i + 1,
    startFrom,
    startTo: addDays(startFrom, pick([14, 21, 30, 42])),
    days,
    budget: days * pick([400, 600, 800, 1000, 1300]),
    adults,
    childAges,
    interests: sample(SMARTTOUR_INTERESTS, 1 + Math.floor(rand() * 3)),
    pace: rand() < 0.7 ? 'any' : pick(['relaxed', 'balanced', 'packed']),
    maxTours: 3
  };
}

const describe = (s) =>
  `${s.days}d, ${s.startFrom}..${s.startTo}, $${s.budget}/ng, ${s.adults}NL` +
  (s.childAges.length ? `+${s.childAges.length}TE` : '') + `, [${s.interests.join(',')}]` +
  (s.pace !== 'any' ? `, ${s.pace}` : '');

// ---------------------------------------------------------------- 1. vet can

/**
 * Vet can KHONG cat nhanh: moi hoan vi 1..maxTours tour khac nhau, moi to hop
 * ngay khoi hanh (tour sau chi lay ngay trong tam chuyen di cua khach), roi moi
 * kiem tra rang buoc o cuoi. Dung chung planConnection (mo hinh di chuyen) va
 * cac hang so luat voi Smart Tour, nhung KHONG dung code tim kiem cua no.
 */
function bruteForce(catalog, input) {
  const tours = Object.values(catalog).filter(t => !st.tourBlocked(t, input));
  const minDays = Math.max(2, input.days - MAX_SHORTER_DAYS);
  const depsOf = new Map(tours.map(t => [t.id, (t.availability || [])
    .map(a => ({ day: calendarDay(a.startDate), dep: a }))
    .filter(d => (d.dep.availableSlots || 0) >= input.seats)]));

  // Nho ket qua planConnection (ham thuan) de vet can chay noi
  const connMemo = new Map();
  const conn = (A, B, endDay) => {
    const k = `${A.id}>${B.id}@${endDay}`;
    if (!connMemo.has(k)) connMemo.set(k, st.planConnection(A, B, endDay));
    return connMemo.get(k);
  };

  let checked = 0;
  const valid = [];

  /** Kiem tra day du rang buoc cua mot chuoi da chon xong ngay. */
  const check = (stops) => {
    checked++;
    const first = stops[0];
    if (first.startDay < input.startFrom || first.startDay > input.startTo) return;
    const connections = [];
    for (let i = 1; i < stops.length; i++) {
      const prev = stops[i - 1];
      const c = conn(prev.tour, stops[i].tour, prev.endDay);
      if (!c) return;
      const wait = daysBetween(c.earliestStart, stops[i].startDay);
      if (wait < 0 || wait > MAX_WAIT_DAYS) return;
      connections.push({ ...c, waitDays: wait, connectionNights: c.connectionNights + wait, startDay: stops[i].startDay });
    }
    const totalDays = daysBetween(first.startDay, stops[stops.length - 1].endDay) + 1;
    if (totalDays > input.days || totalDays < minDays) return;
    if (stops.length === 1 && first.tour.durationDays < MIN_SINGLE_TOUR_DAYS) return;
    valid.push({ stops: [...stops], connections, totalDays });
  };

  // Moi to hop ngay cho mot hoan vi co dinh
  const assignDays = (perm, i, stops, horizonEnd) => {
    if (i === perm.length) return check(stops);
    const t = perm[i];
    for (const d of depsOf.get(t.id)) {
      // Ngay cua tour dau: ca nam; tour sau: trong tam chuyen di (dieu kien can
      // hien nhien cua moi ke hoach hop le, khong phai heuristic cat nhanh)
      if (i > 0 && (d.day < stops[0].startDay || d.day > horizonEnd)) continue;
      const s = { tour: t, departure: d.dep, startDay: d.day, endDay: addDays(d.day, t.durationDays - 1) };
      assignDays(perm, i + 1, [...stops, s], i === 0 ? addDays(d.day, input.days - 1) : horizonEnd);
    }
  };

  const permute = (perm) => {
    if (perm.length) assignDays(perm, 0, [], null);
    if (perm.length === input.maxTours) return;
    for (const t of tours) if (!perm.includes(t)) permute([...perm, t]);
  };
  permute([]);
  return { valid, checked };
}

function evalCorrectness(catalog, scenarios) {
  const rows = [];
  for (const sc of scenarios) {
    const input = st.normalizeInput(sc);
    const [dfs, dfsMs] = time(() => st.buildPlans(catalog, input));
    const [{ valid: brute, checked }, bruteMs] = time(() => bruteForce(catalog, input));

    const bruteKeys = new Set(brute.map(fullKey));
    const dfsSeqs = new Set(dfs.map(seqOf));
    const unsound = dfs.filter(p => !bruteKeys.has(fullKey(p))).length;          // DFS sinh ke hoach sai luat
    const missedSeqs = [...new Set(brute.map(seqOf))].filter(s => !dfsSeqs.has(s)).length; // DFS bo sot chuoi tour

    // Cham diem ca hai tap bang cung pipeline. Mau so quang duong (maxTravelKm)
    // phu thuoc tap ung vien nen dat chung = gia tri cua vet can cho cong bang.
    const rb = st.rankPlans(brute, { ...input });
    const maxKm = Math.max(5000, ...rb.affordable.map(p => p.connections.reduce((s, c) => s + (c.distanceKm || 0), 0)));
    const inputD = { ...input };
    const rd = st.rankPlans(dfs, inputD);
    if (inputD.maxTravelKm !== maxKm) {
      // Khong xay ra khi DFS khong bo sot chuoi nao; ghi lai neu co
      console.warn(`  [#${sc.id}] maxTravelKm khac nhau: DFS ${inputD.maxTravelKm} / vet can ${maxKm}`);
    }
    const bestB = rb.scored[0];
    const bestD = rd.scored[0];
    const gap = bestB && bestD ? bestB.rawScore - bestD.rawScore : (bestB ? bestB.rawScore : 0);

    rows.push({
      id: sc.id, desc: describe(sc),
      dfs: dfs.length, brute: brute.length, checked, unsound, missedSeqs,
      bestD: bestD ? bestD.rawScore : null, bestB: bestB ? bestB.rawScore : null, gap,
      bestBWait: bestB ? bestB.connections.reduce((s, c) => s + c.waitDays, 0) : 0,
      bestBName: bestB ? bestB.stops.map(s => `${s.tour.name}@${s.startDay}`).join(' > ') : '-',
      bestDName: bestD ? bestD.stops.map(s => `${s.tour.name}@${s.startDay}`).join(' > ') : '-',
      sameTop6: rb.picked.map(keyOf).join('|') === rd.picked.map(keyOf).join('|'),
      sameTop6Set: rb.picked.map(keyOf).sort().join('|') === rd.picked.map(keyOf).sort().join('|'),
      // Lech top-6 chi do hoa diem? Toan bo day diem da xep cua hai ben giong het
      // -> khac biet chi do thu tu duyet cac phuong an bang diem, roi luat da dang
      // (moi tour toi da 2 lan) chon tiep khac nhau
      sameTop6Scores: rb.scored.map(p => p.rawScore.toFixed(9)).join('|') === rd.scored.map(p => p.rawScore.toFixed(9)).join('|'),
      dfsMs, bruteMs
    });
    process.stdout.write('.');
  }
  process.stdout.write('\n');
  return rows;
}

// ---------------------------------------------------------------- 2. baseline

/**
 * "Bo loc thong thuong": chi 1 tour, khoi hanh trong khoang ngay, du cho, tour
 * khong dai hon so ngay khach co, gia <= ngan sach. Moi tour lay chuyen som nhat.
 */
function baseline(catalog, input, sortBy) {
  const plans = [];
  for (const t of Object.values(catalog)) {
    if (st.tourBlocked(t, input) || t.durationDays > input.days) continue;
    const dep = (t.availability || [])
      .map(a => ({ day: calendarDay(a.startDate), a }))
      .filter(d => d.day >= input.startFrom && d.day <= input.startTo && (d.a.availableSlots || 0) >= input.seats)
      .sort((x, y) => (x.day < y.day ? -1 : 1))[0];
    if (!dep) continue;
    const plan = st.pricePlan({
      stops: [{ tour: t, departure: dep.a, startDay: dep.day, endDay: addDays(dep.day, t.durationDays - 1) }],
      connections: [], totalDays: t.durationDays
    }, input);
    if (plan.costPerPerson <= input.budget) plans.push(plan);
  }
  const cmp = sortBy === 'price'
    ? (a, b) => a.costPerPerson - b.costPerPerson
    : (a, b) => (b.stops[0].tour.rating || 0) - (a.stops[0].tour.rating || 0) || a.costPerPerson - b.costPerPerson;
  return plans.sort(cmp).slice(0, 3);
}

/** Chi so doc lap voi trong so cua Smart Tour, tinh cho MOT ke hoach. */
function metrics(plan, input) {
  const cov = plan.stops.map(s => st.interestCoverage(s.tour, input.interests));
  const hit = input.interests.length
    ? input.interests.filter(th => cov.some(c => c.matched[th])).length / input.interests.length
    : 1;
  const daysOf = plan.stops.map(s => s.tour.durationDays);
  const total = daysOf.reduce((a, b) => a + b, 0);
  const comfort = plan.stops.reduce((s, x, i) => s + st.weatherScore(x.tour, x.startDay).score * daysOf[i], 0) / total;
  return {
    hit,                                          // % so thich co it nhat 1 diem tham quan
    fullHit: hit === 1 ? 1 : 0,                   // dap ung DU moi so thich
    daysUsed: plan.totalDays / input.days,        // % so ngay khach co duoc dung
    budgetUse: plan.costPerPerson / input.budget, // % ngan sach
    comfort,                                      // thoi tiet thang khoi hanh 0..1
    cities: plan.stops.length
  };
}

function evalBaseline(catalog, scenarios) {
  const systems = {
    'Smart Tour': (input) => st.rankPlans(st.buildPlans(catalog, input), input).picked.slice(0, 3),
    'Lọc + rẻ nhất': (input) => baseline(catalog, input, 'price'),
    'Lọc + rating cao nhất': (input) => baseline(catalog, input, 'rating')
  };
  const agg = {};
  for (const name of Object.keys(systems)) agg[name] = { any: [], top1: [], top3: [], score1: [] };

  for (const sc of scenarios) {
    for (const [name, run] of Object.entries(systems)) {
      const input = st.normalizeInput(sc);
      const plans = run(input);
      agg[name].any.push(plans.length ? 1 : 0);
      if (!plans.length) continue;
      agg[name].top1.push(metrics(plans[0], input));
      plans.forEach(p => agg[name].top3.push(metrics(p, input)));
      // Diem Smart Tour cua ke hoach top-1 (tham khao; Smart Tour toi uu chinh diem nay)
      const scInput = st.normalizeInput(sc);
      scInput.maxTravelKm = 5000;
      agg[name].score1.push(st.scorePlan(plans[0], scInput).rawScore);
    }
  }
  return agg;
}

// ---------------------------------------------------------------- 3. do nhay

function evalSensitivity(catalog, scenarios) {
  const base = st.WEIGHTS;
  const normalize = (w) => {
    const sum = Object.values(w).reduce((a, b) => a + b, 0);
    return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / sum]));
  };
  const variants = [];
  for (const k of Object.keys(base)) {
    for (const f of [0.8, 1.2]) variants.push({ name: `${k} ×${f}`, weights: normalize({ ...base, [k]: base[k] * f }) });
  }
  variants.push({ name: 'Tất cả bằng nhau (1/8)', weights: normalize(Object.fromEntries(Object.keys(base).map(k => [k, 1]))) });
  variants.push({ name: 'Bỏ sở thích (interests = 0)', weights: normalize({ ...base, interests: 0 }) });

  // Chi xet kich ban co it nhat 3 ket qua (de top-3 co nghia)
  const cases = [];
  for (const sc of scenarios) {
    const input = st.normalizeInput(sc);
    const plans = st.buildPlans(catalog, input);
    const r = st.rankPlans(plans, { ...input });
    if (r.picked.length < 3) continue;
    // Diem goc tot nhat cua moi tap tour, de biet top-1 moi kem top-1 cu bao nhieu
    const baseScore = {};
    r.scored.forEach(p => { const k = keyOf(p); if (!(k in baseScore)) baseScore[k] = p.rawScore; });
    cases.push({ sc, plans, top: r.picked.slice(0, 3).map(keyOf), baseScore });
  }

  return {
    cases: cases.length,
    rows: variants.map(v => {
      let same1 = 0;
      let near1 = 0;
      let overlap = 0;
      for (const c of cases) {
        const input = st.normalizeInput(c.sc);
        const top = st.rankPlans(c.plans, input, v.weights).picked.slice(0, 3).map(keyOf);
        if (top[0] === c.top[0]) same1++;
        // Top-1 moi kem top-1 goc khong qua 1 diem (thang 100) theo trong so goc:
        // doi cho giua hai phuong an gan nhu hoa diem
        if (c.baseScore[c.top[0]] - (c.baseScore[top[0]] ?? -1) <= 0.01 + 1e-9) near1++;
        overlap += top.filter(k => c.top.includes(k)).length / 3;
      }
      return { name: v.name, same1: same1 / cases.length, near1: near1 / cases.length, overlap: overlap / cases.length };
    })
  };
}

// ---------------------------------------------------------------- 4. hieu nang

function evalPerformance(catalog, scenarios) {
  const rows = scenarios.map(sc => {
    const input = st.normalizeInput(sc);
    const [plans, buildMs] = time(() => st.buildPlans(catalog, input));
    const [r, rankMs] = time(() => st.rankPlans(plans, input));
    return { candidates: plans.length, results: r.picked.length, buildMs, rankMs, totalMs: buildMs + rankMs };
  });
  return rows;
}

// ---------------------------------------------------------------- bao cao

function report({ catalog, scenarios, correctness, baselineAgg, sens, perf, startedAt }) {
  const L = [];
  const tours = Object.values(catalog);
  const departures = tours.reduce((s, t) => s + (t.availability || []).length, 0);
  L.push('# Đánh giá Smart Tour');
  L.push('');
  L.push(`> Sinh bởi \`node scripts/eval-smart-tour.js --n=${N} --brute=${N_BRUTE} --seed=${SEED}\` lúc ${startedAt}.`);
  L.push(`> Dữ liệu: ${tours.length} tour, ${departures} chuyến khởi hành. Script chỉ đọc DB.`);
  L.push(`> ${scenarios.length} kịch bản sinh ngẫu nhiên có seed (5–14 ngày, ngân sách $400–1.300/ngày/người, 1–4 người lớn, 25% có trẻ em, 1–3 sở thích).`);
  L.push('');

  // 1
  const c = correctness;
  const totalUnsound = c.reduce((s, r) => s + r.unsound, 0);
  const totalMissed = c.reduce((s, r) => s + r.missedSeqs, 0);
  const optimal = c.filter(r => Math.abs(r.gap) < 1e-9).length;
  const sameTop = c.filter(r => r.sameTop6).length;
  L.push('## 1. Đúng đắn: DFS cắt nhánh so với vét cạn');
  L.push('');
  L.push('Vét cạn liệt kê **mọi hoán vị 1–3 tour × mọi tổ hợp ngày khởi hành**, chỉ kiểm tra ràng buộc ở cuối. Hai bên dùng chung mô hình chặng nối (`planConnection`) và cùng hàm chấm điểm, nhưng vét cạn không dùng code tìm kiếm của Smart Tour.');
  L.push('');
  L.push('| Chỉ số | Kết quả |');
  L.push('|---|---|');
  L.push(`| Số kịch bản | ${c.length} |`);
  L.push(`| Kế hoạch DFS vi phạm ràng buộc (sai) | **${totalUnsound}** |`);
  L.push(`| Chuỗi tour hợp lệ mà DFS bỏ sót | **${totalMissed}** |`);
  L.push(`| Kịch bản DFS tìm đúng điểm cao nhất | **${optimal}/${c.length}** |`);
  L.push(`| Kịch bản top-6 hiển thị giống hệt | ${sameTop}/${c.length}` +
    (sameTop < c.length ? ` (${c.filter(r => !r.sameTop6 && r.sameTop6Scores).length} kịch bản còn lại chỉ khác vì hoà điểm: toàn bộ dãy điểm hai bên giống hệt, khác ở phương án được ưu tiên khi bằng điểm)` : '') + ' |');
  L.push(`| Phương án vét cạn phải kiểm tra (trung bình) | ${Math.round(mean(c.map(r => r.checked))).toLocaleString('en-US')} |`);
  L.push(`| Phương án DFS sinh ra (trung bình) | ${Math.round(mean(c.map(r => r.dfs))).toLocaleString('en-US')} |`);
  L.push(`| Thời gian vét cạn / DFS (trung vị) | ${num(quantile(c.map(r => r.bruteMs), 0.5), 0)} ms / ${num(quantile(c.map(r => r.dfsMs), 0.5), 0)} ms |`);
  L.push('');
  const extra = c.reduce((s, r) => s + r.brute - r.dfs, 0);
  L.push(extra === 0
    ? `Tập kế hoạch hợp lệ của DFS **trùng khớp hoàn toàn** với vét cạn (${c.reduce((s, r) => s + r.dfs, 0).toLocaleString('en-US')} kế hoạch), trong khi DFS chỉ phải sinh khoảng ${Math.round(mean(c.map(r => r.checked / Math.max(1, r.dfs))))} lần ít phương án hơn nhờ cắt nhánh sớm.`
    : `Vét cạn tìm thêm ${extra} kế hoạch: các biến thể "chờ thêm 1 ngày" khi tour sau đã có chuyến ngay ngày sớm nhất. DFS cố ý chỉ lấy ngày sớm nhất cho mỗi chuỗi tour (không nhân đôi kế hoạch). Dòng "điểm cao nhất" cho biết việc bỏ các biến thể đó có làm mất phương án tốt nhất hay không.`);
  L.push('');
  const gaps = c.filter(r => r.gap > 1e-9);
  if (gaps.length) {
    L.push('**Kịch bản DFS chưa đạt điểm cao nhất:**');
    L.push('');
    L.push('| # | Kịch bản | Tốt nhất (vét cạn) | Tốt nhất (DFS) | Chênh |');
    L.push('|---|---|---|---|---|');
    gaps.forEach(r => L.push(`| ${r.id} | ${r.desc} | ${r.bestBName} (${num(r.bestB * 100)}) | ${r.bestDName} (${num(r.bestD * 100)}) | ${num(r.gap * 100, 2)} điểm |`));
    L.push('');
  }
  L.push('<details><summary>Chi tiết từng kịch bản</summary>');
  L.push('');
  L.push('| # | Kịch bản | DFS | Vét cạn (hợp lệ / đã kiểm) | Sai | Sót | Điểm max DFS / vét cạn | ms DFS / vét cạn |');
  L.push('|---|---|---|---|---|---|---|---|');
  c.forEach(r => L.push(`| ${r.id} | ${r.desc} | ${r.dfs} | ${r.brute} / ${r.checked.toLocaleString('en-US')} | ${r.unsound} | ${r.missedSeqs} | ${r.bestD == null ? '-' : num(r.bestD * 100)} / ${r.bestB == null ? '-' : num(r.bestB * 100)} | ${num(r.dfsMs, 0)} / ${num(r.bruteMs, 0)} |`));
  L.push('');
  L.push('</details>');
  L.push('');

  // 2
  L.push('## 2. So với bộ lọc thông thường');
  L.push('');
  L.push('Baseline: chỉ 1 tour, khởi hành trong khoảng ngày, đủ chỗ, không dài hơn số ngày khách có, giá ≤ ngân sách; sắp theo **giá rẻ nhất** hoặc **rating cao nhất**. So sánh top-3 (và top-1) bằng các chỉ số **độc lập với hàm điểm của Smart Tour**:');
  L.push('');
  L.push('- *Sở thích có điểm tham quan*: tỉ lệ sở thích khách chọn mà chuyến đi có ít nhất 1 điểm tham quan thật (Wikidata/OSM) phù hợp.');
  L.push('- *Đáp ứng đủ mọi sở thích*: tỉ lệ kế hoạch có điểm tham quan cho **tất cả** sở thích.');
  L.push('- *Số ngày được dùng*: tổng ngày của chuyến / số ngày khách có.');
  L.push('');
  L.push('| Hệ thống | Có kết quả | Sở thích có điểm TQ (top-3) | Đủ mọi sở thích (top-3) | Số ngày được dùng (top-3) | Thời tiết (top-3) | % ngân sách (top-3) | Sở thích có điểm TQ (top-1) | Số ngày được dùng (top-1) | Điểm Smart Tour của top-1* |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const [name, a] of Object.entries(baselineAgg)) {
    const m = (arr, k) => mean(arr.map(x => x[k]));
    L.push(`| ${name} | ${pct(mean(a.any))} | ${pct(m(a.top3, 'hit'))} | ${pct(m(a.top3, 'fullHit'))} | ${pct(m(a.top3, 'daysUsed'))} | ${num(m(a.top3, 'comfort'), 2)} | ${pct(m(a.top3, 'budgetUse'))} | ${pct(m(a.top1, 'hit'))} | ${pct(m(a.top1, 'daysUsed'))} | ${num(mean(a.score1) * 100)} |`);
  }
  L.push('');
  L.push('\\* Cột cuối chỉ để tham khảo: Smart Tour tối ưu chính điểm này nên đương nhiên cao hơn. Các cột còn lại là thước đo công bằng.');
  L.push('');
  L.push(`"Có kết quả" của Smart Tour thấp hơn là do **luật cố ý**: không đề xuất chuyến ngắn hơn số ngày khách có quá ${MAX_SHORTER_DAYS} ngày, và không đề xuất tour 2 ngày đứng một mình. Baseline thì sẵn sàng đưa tour 3 ngày cho khách có 14 ngày (xem cột "Số ngày được dùng"). Khi không có kết quả, Smart Tour trả về gợi ý nới ràng buộc nào.`);
  L.push('');

  // 3
  L.push('## 3. Độ nhạy trọng số');
  L.push('');
  L.push(`Tăng/giảm từng trọng số 20% (chuẩn hoá lại tổng = 1), xếp hạng lại, so với kết quả gốc. Xét ${sens.cases} kịch bản có ít nhất 3 kết quả.`);
  L.push('');
  L.push('- *Top-1 giữ nguyên*: kế hoạch đứng đầu không đổi.');
  L.push('- *Top-1 mới gần hoà điểm*: kế hoạch đứng đầu mới kém kế hoạch cũ không quá 1 điểm (thang 100) theo trọng số gốc, tức là chỉ đổi chỗ giữa hai phương án gần như ngang nhau.');
  L.push('');
  L.push('| Thay đổi | Top-1 giữ nguyên | Top-1 mới gần hoà điểm | Top-3 trùng (trung bình) |');
  L.push('|---|---|---|---|');
  sens.rows.forEach(r => L.push(`| ${r.name} | ${pct(r.same1)} | ${pct(r.near1)} | ${pct(r.overlap)} |`));
  L.push('');
  const pm = sens.rows.filter(r => r.name.includes('×'));
  const ctrl = sens.rows.filter(r => !r.name.includes('×'));
  const worst = pm.reduce((a, b) => (b.same1 < a.same1 ? b : a));
  L.push(`Với thay đổi ±20%: top-1 giữ nguyên trung bình **${pct(mean(pm.map(r => r.same1)))}** (thấp nhất ${pct(worst.same1)} ở *${worst.name}*), top-1 mới gần hoà điểm trung bình **${pct(mean(pm.map(r => r.near1)))}**, top-3 trùng trung bình **${pct(mean(pm.map(r => r.overlap)))}**. ` +
    `Đối chứng (đổi hẳn cấu trúc trọng số): top-3 trùng chỉ ${ctrl.map(r => `${pct(r.overlap)} (${r.name})`).join(', ')}.`);
  L.push('');

  // 4
  L.push('## 4. Hiệu năng');
  L.push('');
  const col = (k) => perf.map(r => r[k]);
  L.push('| Chỉ số | Trung vị | p95 | Lớn nhất |');
  L.push('|---|---|---|---|');
  L.push(`| Số phương án hợp lệ | ${quantile(col('candidates'), 0.5)} | ${quantile(col('candidates'), 0.95)} | ${Math.max(...col('candidates'))} |`);
  L.push(`| Tìm kiếm DFS (ms) | ${num(quantile(col('buildMs'), 0.5), 0)} | ${num(quantile(col('buildMs'), 0.95), 0)} | ${num(Math.max(...col('buildMs')), 0)} |`);
  L.push(`| Tính giá + chấm điểm + chọn (ms) | ${num(quantile(col('rankMs'), 0.5), 0)} | ${num(quantile(col('rankMs'), 0.95), 0)} | ${num(Math.max(...col('rankMs')), 0)} |`);
  L.push(`| Tổng (ms, không tính nạp DB) | ${num(quantile(col('totalMs'), 0.5), 0)} | ${num(quantile(col('totalMs'), 0.95), 0)} | ${num(Math.max(...col('totalMs')), 0)} |`);
  L.push('');
  L.push(`Kịch bản không có kết quả nào: ${perf.filter(r => !r.results).length}/${perf.length} (Smart Tour khi đó trả về gợi ý nới ràng buộc).`);
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------- main

async function main() {
  const startedAt = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  await connectDB();
  const catalog = await st.loadCatalog();
  const scenarios = Array.from({ length: N }, (_, i) => makeScenario(i));

  console.log(`\n1/4 Vet can vs DFS tren ${Math.min(N_BRUTE, N)} kich ban (cham)...`);
  const correctness = evalCorrectness(catalog, scenarios.slice(0, N_BRUTE));
  console.log(`2/4 So voi baseline tren ${N} kich ban...`);
  const baselineAgg = evalBaseline(catalog, scenarios);
  console.log('3/4 Do nhay trong so...');
  const sens = evalSensitivity(catalog, scenarios);
  console.log('4/4 Hieu nang...');
  const perf = evalPerformance(catalog, scenarios);

  const md = report({ catalog, scenarios, correctness, baselineAgg, sens, perf, startedAt });
  const out = path.join(__dirname, '..', 'reports', 'smart-tour-eval.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, md);

  // Tom tat ra man hinh
  const sum = (k) => correctness.reduce((s, r) => s + r[k], 0);
  console.log('\n=== Tom tat ===');
  console.log(`Dung dan : sai ${sum('unsound')}, bo sot ${sum('missedSeqs')}, dat diem max ${correctness.filter(r => Math.abs(r.gap) < 1e-9).length}/${correctness.length}`);
  for (const [name, a] of Object.entries(baselineAgg)) {
    console.log(`${name.padEnd(24)} co KQ ${pct(mean(a.any))}  so thich co diem TQ ${pct(mean(a.top3.map(x => x.hit)))}  du moi so thich ${pct(mean(a.top3.map(x => x.fullHit)))}  ngay dung ${pct(mean(a.top3.map(x => x.daysUsed)))}`);
  }
  const pm = sens.rows.filter(r => r.name.includes('×'));
  console.log(`Do nhay  : ±20% -> top-1 giu nguyen TB ${pct(mean(pm.map(r => r.same1)))} (thap nhat ${pct(Math.min(...pm.map(r => r.same1)))}), gan hoa diem TB ${pct(mean(pm.map(r => r.near1)))}, top-3 trung TB ${pct(mean(pm.map(r => r.overlap)))}`);
  console.log(`Hieu nang: trung vi ${num(quantile(perf.map(r => r.totalMs), 0.5), 0)} ms, p95 ${num(quantile(perf.map(r => r.totalMs), 0.95), 0)} ms`);
  console.log(`\nBao cao: ${path.relative(process.cwd(), out)}`);
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (e) => {
    console.error(e);
    await mongoose.disconnect();
    process.exit(1);
  });
}

module.exports = { makeScenario, bruteForce, baseline, metrics };

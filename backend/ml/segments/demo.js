// backend/ml/segments/demo.js
//
// Demo mo hinh B (phan nhom khach RFM + K-Means) truoc hoi dong - KHONG can DB.
//
//   node ml/segments/demo.js                       (in so lieu huan luyen + tam cac nhom)
//   node ml/segments/demo.js --recency 30 --frequency 3 --monetary 9000 --cancel 0.1
//       (xep mot khach gia dinh vao nhom; thieu tham so thi dung mac dinh)

const seg = require('../../services/customerSegments');

const m = seg.getModel();
if (!m) {
  console.log('khong nap duoc model (chay "npm run train:segments" de huan luyen)');
  process.exit(0);
}
const bar = (x, max) => '█'.repeat(Math.max(0, Math.round((x / max) * 20))).padEnd(20, '·');
const num = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: d }) : '-');
const met = m.metrics || {};

console.log(`\nPhan nhom khach: K-Means tren 5 dac trung ${m.features.join(', ')}`);
console.log(`  ${met.nCustomers ?? '?'} khach co booking da thanh toan, chon k = ${met.k ?? m.names.length}`);
if (met.silhouetteByK) {
  console.log('\n  Silhouette theo k (cao hon = cac nhom tach bach hon; chi chon trong k = 4..7):');
  // Thanh ve tu (min - 25% khoang) de chenh lech giua cac k nhin thay duoc
  const vals = Object.values(met.silhouetteByK);
  const hi = Math.max(...vals), lo = Math.min(...vals) - (hi - Math.min(...vals)) * 0.25;
  for (const [k, s] of Object.entries(met.silhouetteByK)) {
    console.log(`    k=${k} ${bar(s - lo, hi - lo || 1)} ${s.toFixed(3)}${Number(k) === met.k ? '  <= chon' : ''}`);
  }
}
if (Number.isFinite(met.silhouette)) {
  console.log(`\n  silhouette: K-Means ${met.silhouette.toFixed(3)}  vs  luat chia nguong RFM ${num(met.ruleSilhouette, 3)}`);
}
if (Number.isFinite(met.ariVsPersona)) {
  console.log(`  ARI so voi nhan mo phong: K-Means ${met.ariVsPersona.toFixed(3)}  vs  luat ${num(met.ruleAriVsPersona, 3)}`);
}

console.log('\n  Tam cac nhom (gia tri goc):');
console.log(`    ${'Nhom'.padEnd(18)} ${'So khach'.padStart(8)} ${'Ngay tu lan cuoi'.padStart(16)} ${'So lan dat'.padStart(10)} ${'Tong chi'.padStart(10)} ${'Ty le huy'.padStart(9)}`);
m.names.forEach((name, i) => {
  const c = m.centersOriginal?.[i] || [];
  const cancel = Number.isFinite(c[4]) ? `${(c[4] * 100).toFixed(1)}%` : '-';
  console.log(`    ${name.padEnd(18)} ${String(m.sizes?.[i] ?? '-').padStart(8)} ${num(c[0]).padStart(16)} ${num(c[1], 1).padStart(10)} ${('$' + num(c[2])).padStart(10)} ${cancel.padStart(9)}`);
});

const args = process.argv.slice(2);
if (args.length) {
  const get = (flag, def) => {
    const i = args.indexOf(flag);
    const v = i >= 0 ? Number(args[i + 1]) : NaN;
    return Number.isFinite(v) ? v : def;
  };
  const recencyDays = Math.max(0, get('--recency', 30));
  const frequency = Math.max(1, get('--frequency', 1));
  const monetary = Math.max(0, get('--monetary', 3000));
  const cancelRate = Math.min(1, Math.max(0, get('--cancel', 0)));
  const r = seg.assign({ recencyDays, frequency, monetary, avgSpend: monetary / frequency, cancelRate });
  console.log(`\n  Khach gia dinh: ${recencyDays} ngay tu lan dat cuoi, ${frequency} lan dat, tong chi $${num(monetary)}, huy ${(cancelRate * 100).toFixed(0)}%`);
  console.log(`  => Nhom: ${r.name}`);
  console.log(`     Goi y: ${r.action}`);
}

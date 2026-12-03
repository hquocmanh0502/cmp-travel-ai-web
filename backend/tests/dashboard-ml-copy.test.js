// Dashboard ML chi hien KET QUA cho quan tri vien; thuat toan / do do / o chay thu
// de danh cho phan thuyet trinh (script ml/*/demo.js).
//   node tests/dashboard-ml-copy.test.js
const fs = require('fs');
const path = require('path');

const FILES = ['ReviewInsights.jsx', 'CustomerSegments.jsx']
  .map(f => path.join(__dirname, '../../travelie_dashboard/src/pages/ML', f));
const BANNED = /TF-IDF|logistic|K-Means|silhouette|Pair F1|Try the model|confidence|analyzeReview/i;

const bad = [];
for (const f of FILES) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (BANNED.test(line) && !/^\s*\/\//.test(line)) bad.push(`${path.basename(f)}:${i + 1}: ${line.trim()}`);
  });
}
if (bad.length) {
  console.log('  FAIL  dashboard ML pages still show algorithm details:\n    ' + bad.join('\n    '));
  process.exit(1);
}
console.log('  ok    dashboard ML pages show results only (no algorithm names, scores or try-the-model box)');

// Customer Segments hien toan tieng Anh: ten nhom / goi y tu model (tieng Viet) phai duoc dich.
const seg = fs.readFileSync(FILES[1], 'utf8');
const model = JSON.parse(fs.readFileSync(path.join(__dirname, '../ml/segments/model.json'), 'utf8'));
const { NO_BOOKING } = require('../services/customerSegments');
const segBad = [];
for (const name of [...model.names, NO_BOOKING.name]) {
  const entry = seg.match(new RegExp(`'${name}':\\s*\\{([^}]*)\\}`));
  if (!entry || !/\ben:\s*'[^']+'/.test(entry[1]) || !/\baction:\s*'[^']+'/.test(entry[1])) segBad.push(`missing English name/action for "${name}"`);
}
// Khong render chuoi tieng Viet tu API: ten goc (s.name), goi y goc (s.action), cot "(VI)"
seg.split('\n').forEach((line, i) => {
  if (/^\s*\/\//.test(line)) return;
  if (/\(VI\)|>\{s\.name\}<|\{s\.action\}|:\s*s\.action\b/.test(line)) segBad.push(`CustomerSegments.jsx:${i + 1}: ${line.trim()}`);
});
if (segBad.length) {
  console.log('  FAIL  Customer Segments still shows Vietnamese text:\n    ' + segBad.join('\n    '));
  process.exit(1);
}
console.log('  ok    Customer Segments shows English names and actions only');
console.log('\ndashboard-ml-copy: all passed');

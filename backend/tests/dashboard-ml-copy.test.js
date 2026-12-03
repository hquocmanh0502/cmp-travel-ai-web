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
console.log('\ndashboard-ml-copy: all passed');

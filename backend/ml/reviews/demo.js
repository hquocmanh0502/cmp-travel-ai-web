// backend/ml/reviews/demo.js
//
// Demo mo hinh A (cam xuc theo khia canh) truoc hoi dong - KHONG can OpenAI, KHONG can DB.
//
//   node ml/reviews/demo.js "Huong dan vien nhiet tinh nhung khach san hoi ban"
//   node ml/reviews/demo.js            (go tung danh gia, Enter de phan tich, Ctrl+C de thoat)
//   REVIEWS_MODEL=duong/dan/model.json node ml/reviews/demo.js "..."   (nap model khac)

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const aspects = require('../../services/reviewAspects');

const MODEL_FILE = process.env.REVIEWS_MODEL || path.join(__dirname, 'model.json');
const pct = (p) => `${(p * 100).toFixed(1)}%`.padStart(6);
const bar = (p) => '█'.repeat(Math.round(p * 20)).padEnd(20, '·');
const SIGN = { positive: '+ khen', neutral: '0 trung tinh', negative: '- che' };

function metricsTable() {
  let m;
  try { m = JSON.parse(fs.readFileSync(MODEL_FILE, 'utf8')).metrics; } catch { return; }
  if (!m?.model) return;
  const f = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1).padStart(6) : '     -');
  console.log(`\n  Do do (cv = kiem dinh cheo tren ${m.nTrain ?? '?'} danh gia; hand = ${m.nHandwritten ?? '?'} cau viet tay)`);
  console.log('                            F1 cap (khia canh+cuc)  Do chinh xac cuc  F1 nhac toi');
  for (const [name, key] of [['Mo hinh (TF-IDF+LR)', 'model'], ['Tu dien (doi chung)', 'lexicon']]) {
    for (const split of ['cv', 'hand']) {
      const s = m[key]?.[split];
      if (!s) continue;
      console.log(`  ${name.padEnd(20)} ${split.padEnd(4)} ${f(s.pairF1)}                  ${f(s.polarityAccuracy)}            ${f(s.mentionMicroF1)}`);
    }
  }
}

function show(text) {
  const t0 = process.hrtime.bigint();
  const r = aspects.analyze(text);
  const us = Number(process.hrtime.bigint() - t0) / 1000;
  console.log(`\n  Danh gia: ${text}`);
  if (!r) { console.log('  (khong nap duoc model)'); return; }
  const found = Object.entries(r.aspects);
  if (!found.length) console.log('  => khong nhan ra khia canh nao');
  for (const [a, v] of found) {
    console.log(`    ${a.padEnd(15)} nhac toi ${bar(v.mentionProb)} ${pct(v.mentionProb)}   ${SIGN[v.polarity].padEnd(12)} ${pct(v.confidence)}`);
  }
  console.log(`  (${us.toFixed(0)} µs)`);
}

if (!aspects.loadModel(MODEL_FILE) || !aspects.hasModel()) {
  console.log(`khong nap duoc model: ${MODEL_FILE} (chay "npm run train:reviews" de huan luyen)`);
  process.exit(0);
}

const texts = process.argv.slice(2);
if (texts.length) {
  texts.forEach(show);
  metricsTable();
} else {
  metricsTable();
  console.log('\nMo hinh cam xuc theo khia canh - go mot danh gia (tieng Viet / Anh), Ctrl+C de thoat.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '\n> ' });
  rl.prompt();
  rl.on('line', (line) => { const s = line.trim(); if (s) show(s); rl.prompt(); });
}

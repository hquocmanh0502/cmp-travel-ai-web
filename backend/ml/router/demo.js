// backend/ml/router/demo.js
//
// Demo bo dinh tuyen ML truoc hoi dong - KHONG can OpenAI, KHONG can DB.
//
//   node ml/router/demo.js "gia tour kyoto 2 nguoi lon bn"
//   node ml/router/demo.js            (go tung cau, Enter de phan loai, Ctrl+C de thoat)
//   node ml/router/demo.js --history "vay 3 nguoi thi sao?"   (gia lap cau tiep noi)

const readline = require('readline');
const router = require('../../chat/shared/router');
const { TOOLS } = require('../../chat/shared/tools');

const ALL = TOOLS.length;
const pct = (p) => `${(p * 100).toFixed(1)}%`.padStart(6);
const bar = (p) => '█'.repeat(Math.round(p * 20)).padEnd(20, '·');

function show(text, hasHistory) {
  const t0 = process.hrtime.bigint();
  const c = router.classify(text);
  const r = router.route(text, { hasHistory });
  const us = Number(process.hrtime.bigint() - t0) / 1000;
  if (!c) { console.log('  (khong nap duoc model.json)'); return; }
  console.log(`\n  Cau hoi : ${text}${hasHistory ? '   [co luot truoc]' : ''}`);
  Object.entries(c.probs).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .forEach(([label, p]) => console.log(`    ${label.padEnd(17)} ${bar(p)} ${pct(p)}`));
  if (r.fallback) {
    console.log(`  => DUONG LUI (${r.reason}): gui du ${ALL} cong cu + model mac dinh, nhu khi chua co router`);
  } else {
    console.log(`  => ${r.label} (${r.reason}): chi gui ${r.tools.length}/${ALL} cong cu: ${r.tools.join(', ')}`);
  }
  console.log(`  (${us.toFixed(0)} µs)`);
}

const args = process.argv.slice(2);
const hasHistory = args.includes('--history');
const texts = args.filter(a => a !== '--history');

if (texts.length) {
  texts.forEach(t => show(t, hasHistory));
} else {
  console.log('Bo dinh tuyen ML - go cau hoi (tieng Viet / Anh), Ctrl+C de thoat. Bat dau bang ">" de gia lap cau tiep noi.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '\n> ' });
  rl.prompt();
  rl.on('line', (line) => {
    const s = line.trim();
    if (s) s.startsWith('>') ? show(s.slice(1).trim(), true) : show(s, false);
    rl.prompt();
  });
}

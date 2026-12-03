// Script demo mo hinh cho phan thuyet trinh (khong can DB / OpenAI).
//   node tests/ml-demo.test.js
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const run = (script, args = [], env = {}) => execFileSync(process.execPath, [path.join(ROOT, script), ...args], {
  cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 30000,
});
let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message.split('\n')[0]}`); }
}
const has = (out, s) => { if (!out.includes(s)) throw new Error(`thieu "${s}" trong:\n${out}`); };

check('reviews demo: a mixed review shows guide and hotel', () => {
  const out = run('ml/reviews/demo.js', ['Huong dan vien nhiet tinh nhung khach san hoi ban']);
  has(out, 'guide'); has(out, 'accommodation'); has(out, 'F1');
});
check('reviews demo: emoji only -> no aspect found, no crash', () => {
  has(run('ml/reviews/demo.js', ['😀']), 'khong nhan ra khia canh nao');
});
check('reviews demo: missing model file -> message, no crash', () => {
  has(run('ml/reviews/demo.js', ['abc'], { REVIEWS_MODEL: path.join(ROOT, 'ml/reviews/__missing__.json') }), 'khong nap duoc model');
});
check('segments demo: shows silhouette and all group names', () => {
  const out = run('ml/segments/demo.js');
  has(out, 'silhouette');
  const names = JSON.parse(fs.readFileSync(path.join(ROOT, 'ml/segments/model.json'), 'utf8')).names;
  names.forEach(n => has(out, n));
});
check('segments demo: partial customer args -> a group, no NaN', () => {
  const out = run('ml/segments/demo.js', ['--recency', '30', '--frequency', '3']);
  has(out, '=> Nhom:');
  if (out.includes('NaN')) throw new Error('co NaN');
});

if (failed) { console.log(`\nml-demo: ${failed} failed`); process.exit(1); }
console.log('\nml-demo: all passed');

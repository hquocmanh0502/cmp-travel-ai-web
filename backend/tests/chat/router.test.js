const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const router = require('../../chat/shared/router');
const config = require('../../ml/router/labels.json');
const predictions = require('../../ml/router/predictions.json');
const dataDir = path.resolve(__dirname, '../../ml/router/data');

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('training Unicode version and legacy model loading', () => {
  const model = require('../../ml/router/model.json');
  assert.equal(typeof model.unicodeVersion, 'string');
  assert.ok(model.unicodeVersion.trim().length > 0);
  const {unicodeVersion, ...legacy} = model;
  withArtifact(legacy, () => assert.ok(router.classify('tour')));
});

test('JS matches Python', () => {
  const texts = ['test_real.jsonl', 'test_handwritten.jsonl'].flatMap(name =>
    fs.readFileSync(path.join(dataDir, name), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line).text));
  assert.deepEqual(predictions.map(row => row.text), texts);
  for (const {text, probs} of predictions) {
    const actual = router.classify(text);
    for (const label of config.labels) {
      assert.ok(Math.abs(actual.probs[label] - probs[label]) <= 1e-6, text + ' / ' + label);
    }
    assert.equal(actual.confidence, Math.max(...Object.values(actual.probs)));
    assert.equal(actual.confidence, actual.probs[actual.label]);
  }
});

test('no-diacritics parity', () => {
  for (const [a, b] of [['giá tour kyoto bao nhiêu', 'gia tour kyoto bao nhieu'],
    ['huỷ tour được hoàn bao nhiêu', 'huy tour dc hoan bn']]) {
    assert.equal(router.classify(a).label, router.classify(b).label);
  }
});

test('follow-up -> fallback', () => {
  for (const text of ['vậy 3 người thì sao?', 'adjust for me pls']) {
    assert.equal(router.isFollowUp(text, true), true);
    const result = router.route(text, {hasHistory: true});
    assert.equal(result.reason, 'follow-up');
    assert.equal(result.fallback, true);
    assert.equal(result.tools, null);
    assert.equal(result.model, null);
  }
  assert.equal(router.isFollowUp('adjust for me pls', false), false);
});

test('multi-intent -> union or fallback', () => {
  const r = router.route('giá tour Kyoto 2 người và nên ăn gì ở đó', {hasHistory: false});
  assert.ok(r.fallback || ['quote_price', 'search_knowledge'].every(t => r.tools.includes(t)));
});

test('odd inputs', () => {
  for (const text of ['', '?', '🙂🙂', 'Maldives', 'x'.repeat(1000)]) {
    const r = router.route(text, {hasHistory: false});
    assert.ok(r.fallback || config.labels.includes(r.label));
  }
});

// Codex review cuoi (I1): hai cau hoi trong mot tin nhan, khong co chu "and"
test('two questions in one message -> fallback (I1)', () => {
  const r = router.route('How much does the Kyoto tour cost per adult? Which hotels are available?', {hasHistory: false});
  assert.equal(r.fallback, true);
  // mot cau hoi co dau ? o cuoi van duoc dinh tuyen binh thuong
  assert.equal(router.route('how do I top up my wallet?', {hasHistory: false}).fallback, false);
});

// Codex review cuoi (I2): cau tiep noi dai hon 4 tu, dung "it" / "instead" / "thay vì"
test('follow-up markers it/instead/thay vi (I2)', () => {
  assert.equal(router.route('How much would it cost for two adults instead', {hasHistory: true}).fallback, true);
  assert.equal(router.route('Thay vì Paris thì đi Rome được không bạn', {hasHistory: true}).fallback, true);
  assert.equal(router.isFollowUp('How much would it cost for two adults instead', false), false);
});

// Codex review cuoi (I3): nhan dung nhung thieu cong cu can cho luong do
test('tool sets cover cancel-on-web and tours-by-month (I3)', () => {
  assert.ok(config.tools.refund.includes('site_help'));
  assert.ok(config.tools.search_tours.includes('get_departures'));
});

function withArtifact(data, fn) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'router-test-'));
  try {
    const file = path.join(directory, 'model.json');
    fs.writeFileSync(file, JSON.stringify(data));
    router.loadModel(file);
    fn();
  } finally {
    router.loadModel();
    fs.rmSync(directory, {recursive: true, force: true});
  }
}

test('word + char sigmoid, single and union routing', () => {
  const model = {...require('../../ml/router/model.json'), kind: 'ovr_sigmoid', threshold: 0.4,
    features: [
      {analyzer: 'word', ngram: [1, 2], vocab: {'đi an': 0}, idf: [2], sublinearTf: true},
      {analyzer: 'char_wb', ngram: [2, 5], vocab: {' a': 0}, idf: [3], sublinearTf: true}
    ]};
  model.coef = model.labels.map(l => l === 'price' ? [2, 0] : l === 'travel_knowledge' ? [0, 1] : [0, 0]);
  model.intercept = model.labels.map(l => ['price', 'travel_knowledge'].includes(l) ? 0 : -12);
  model.sigmoid = model.labels.map(() => [-1, 0]);
  withArtifact(model, () => {
    const result = router.route('ĐI ăn', {hasHistory: false});
    const mass = x => 1 / (1 + Math.exp(-x));
    assert.ok(Math.abs(result.confidence - mass(2)/(mass(2)+mass(1)+10*mass(-12))) < 1e-8);
    assert.deepEqual(result.tools, [...new Set([...config.tools.price, ...config.tools.travel_knowledge])]);
    assert.equal(result.model, config.models.price);
    assert.equal(router.route('ĐI ăn', {hasHistory: true}).fallback, true);
  });
  model.secondThreshold = 0.49;
  withArtifact(model, () => assert.deepEqual(router.route('ĐI ăn', {hasHistory: false}).tools, config.tools.price));
});

function unavailable() {
  assert.equal(router.classify('hi'), null);
  assert.deepEqual(router.route('hi', {hasHistory: false}), {
    label: null, confidence: 0, fallback: true, reason: 'model unavailable', tools: null, model: null
  });
}

test('missing model', () => {
  try {
    router.loadModel('không-tồn-tại.json');
    unavailable();
  } finally {
    router.loadModel();
  }
});

test('corrupt model', () => withArtifact({...require('../../ml/router/model.json'), coef: []}, unavailable));

let passed = 0;
for (const [name, run] of cases) {
  try {
    run();
    console.log('✓ ' + name);
    passed++;
  } catch (error) {
    console.error('✗ ' + name, error);
  }
}
console.log(passed + '/' + cases.length + ' passed');
if (passed !== cases.length) process.exitCode = 1;

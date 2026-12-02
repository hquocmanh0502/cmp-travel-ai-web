const fs = require('node:fs');
const path = require('node:path');
const config = require('../../ml/router/labels.json');

const defaultPath = path.resolve(__dirname, '../../ml/router/model.json');
let model;

function finiteVector(value, size) {
  return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

function valid(m) {
  if (m.version !== 1 || !['softmax', 'ovr_sigmoid'].includes(m.kind) ||
      m.preprocess?.lowercase !== true || m.preprocess.stripAccents !== 'unicode' ||
      !Array.isArray(m.labels) || m.labels.length !== config.labels.length ||
      !config.labels.every(label => m.labels.includes(label)) ||
      ![m.threshold, m.secondThreshold].every(t => Number.isFinite(t) && t > 0 && t < 1) ||
      !Array.isArray(m.features) || !m.features.length) return false;

  let width = 0;
  for (const f of m.features) {
    const indices = Object.values(f.vocab);
    if (!['word', 'char_wb'].includes(f.analyzer) || typeof f.sublinearTf !== 'boolean' ||
        !finiteVector(f.ngram, 2) || !f.ngram.every(Number.isInteger) ||
        f.ngram[0] < 1 || f.ngram[1] < f.ngram[0] ||
        !indices.length || !finiteVector(f.idf, indices.length) ||
        new Set(indices).size !== indices.length ||
        !indices.every(i => Number.isInteger(i) && i >= 0 && i < indices.length)) return false;
    width += indices.length;
  }
  return finiteVector(m.intercept, m.labels.length) &&
    Array.isArray(m.coef) && m.coef.length === m.labels.length && m.coef.every(row => finiteVector(row, width)) &&
    (m.kind === 'softmax' ? m.sigmoid === null :
      Array.isArray(m.sigmoid) && m.sigmoid.length === m.labels.length && m.sigmoid.every(s => finiteVector(s, 2)));
}

function loadModel(file = defaultPath) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    model = valid(data) ? data : null;
  } catch {
    model = null;
  }
}

function normalize(text) {
  // unicodeVersion ghi bang Unicode cua Python; Node dung bang cua runtime hien tai.
  // NFKD sap xep lai hai dau co lop ket hop 240 va 1 neu ky tu giua co lop khac 0.
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, mark => {
    const probe = '\u0345' + mark + '\u0334';
    return probe.normalize('NFD') === probe ? mark : '';
  });
}

function* terms(text, block) {
  const [lo, hi] = block.ngram;
  if (block.analyzer === 'word') {
    const words = text.match(/[\p{L}\p{N}_]{2,}/gu) || [];
    for (let n = lo; n <= Math.min(hi, words.length); n++) {
      for (let i = 0; i + n <= words.length; i++) yield words.slice(i, i + n).join(' ');
    }
  } else {
    for (const word of text.match(/[^\p{White_Space}\u001c-\u001f]+/gu) || []) {
      const chars = [' ', ...word, ' '];
      for (let n = lo; n <= hi; n++) {
        for (let i = 0; i < Math.max(1, chars.length - n + 1); i++) yield chars.slice(i, i + n).join('');
        if (n >= chars.length) break;
      }
    }
  }
}

function classify(text) {
  if (!model) return null;
  const normalized = normalize(text);
  const scores = [...model.intercept];
  let offset = 0;
  for (const block of model.features) {
    const weights = new Map();
    for (const term of terms(normalized, block)) {
      if (!Object.hasOwn(block.vocab, term)) continue;
      const i = block.vocab[term];
      weights.set(i, (weights.get(i) || 0) + 1);
    }
    let squares = 0;
    for (const [i, count] of weights) {
      const weight = (block.sublinearTf ? 1 + Math.log(count) : count) * block.idf[i];
      weights.set(i, weight);
      squares += weight * weight;
    }
    const length = Math.sqrt(squares);
    for (const [i, weight] of weights) {
      for (let k = 0; k < scores.length; k++) scores[k] += weight / length * model.coef[k][offset + i];
    }
    offset += block.idf.length;
  }
  const peak = Math.max(...scores);
  const masses = scores.map((score, i) => {
    if (model.kind === 'softmax') return Math.exp(score - peak);
    const [a, b] = model.sigmoid[i];
    return 1 / (1 + Math.exp(a * score + b));
  });
  const total = masses.reduce((a, b) => a + b, 0);
  const probs = Object.fromEntries(model.labels.map((l, i) => [l, total ? masses[i] / total : 1 / masses.length]));
  const label = model.labels[masses.indexOf(Math.max(...masses))];
  return { label, confidence: probs[label], probs };
}

// Tu bao hieu cau dang tro ve luot truoc (da bo dau): "vay", "con", "no", "thay vi",
// "cung"; tieng Anh: "it", "instead", "same", "those"... (Codex review cuoi, I2:
// "How much would it cost for two adults instead" truoc day lot qua)
const FOLLOW_UP_WORDS = new Set([
  'vay', 'con', 'no', 'thay', 'cung', 'nua',
  'adjust', 'that', 'it', 'its', 'instead', 'same', 'those', 'these', 'them', 'also', 'again', 'else'
]);

function isFollowUp(text, hasHistory) {
  if (!hasHistory) return false;
  const words = normalize(text).match(/[\p{L}\p{N}_]+/gu) || [];
  return words.length <= 4 || words.some(w => FOLLOW_UP_WORDS.has(w));
}

function route(text, {hasHistory = false} = {}) {
  const result = classify(text);
  const label = result?.label ?? null;
  const confidence = result?.confidence ?? 0;
  const fallback = reason => ({ label, confidence, fallback: true, reason, tools: null, model: null });
  if (!result) return fallback('model unavailable');
  if (isFollowUp(text, hasHistory)) return fallback('follow-up');
  if (confidence < model.threshold) return fallback('low confidence');
  // Cau ghep co the co y thu hai ma phan bo xac suat khong the hien duoc.
  if (/(?:^|\s)(?:and|va|và)(?=\s|$)/iu.test(text)) return fallback('compound request');
  // Hai cau hoi trong mot tin nhan ("...per adult? Which hotels...?") co the can hai
  // nhom cong cu (Codex review cuoi, I1)
  if ((text.match(/\?/g) || []).length > 1 || /\?\s*\S/.test(text.trim().replace(/\?+$/, '?'))) return fallback('multiple questions');
  const second = model.labels.filter(l => l !== label).sort((a, b) => result.probs[b] - result.probs[a])[0];
  const union = result.probs[second] >= model.secondThreshold;
  const tools = union ? [...new Set([...config.tools[label], ...config.tools[second]])] : [...config.tools[label]];
  return { label, confidence, fallback: false, reason: union ? 'two intents' : 'confident', tools, model: config.models[label] };
}

loadModel();
module.exports = { classify, route, isFollowUp, loadModel };

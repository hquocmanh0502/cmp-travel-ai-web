/**
 * Mo hinh A: cam xuc theo khia canh cua danh gia tour (huan luyen: ml/reviews/train.py).
 * Moi khia canh: hoi quy logistic "co nhac toi" (nhi phan, nguong rieng) + "cuc" (3 lop softmax).
 */
const fs = require('node:fs');
const path = require('node:path');
const { normalize, vectorize, dot } = require('../ml/shared/tfidf');

const ASPECTS = ['guide', 'accommodation', 'transportation', 'food', 'activities', 'valueForMoney'];
const POLARITIES = ['negative', 'neutral', 'positive'];
const SCORE = { positive: 1, neutral: 0, negative: -1 };
const defaultPath = path.resolve(__dirname, '../ml/reviews/model.json');
let model;
// Danh gia that toi da vai nghin ky tu; cat de mot van ban rat dai khong chan event loop
// (suy luan dong bo, ~1,7 ms / danh gia binh thuong).
const MAX_ANALYZE_CHARS = 2000;

// Giong het CLAUSE_SPLIT trong ml/reviews/train.py (chay tren chuoi da bo dau, chu thuong).
const CLAUSE_SPLIT = /[.!?;\n]+|(?<![\p{L}\p{N}_])(?:but|however|although|though|whereas|nhung|tuy nhien)(?![\p{L}\p{N}_])/u;

function clauses(text) {
  const t = normalize(text);
  const parts = t.split(CLAUSE_SPLIT).map(x => x.trim()).filter(Boolean);
  return parts.length ? parts : [t];
}

const finite = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

function valid(m) {
  if (m?.version !== 1 || m.preprocess?.lowercase !== true || m.preprocess.stripAccents !== 'unicode' ||
      !Array.isArray(m.features) || !m.features.length) return false;
  let width = 0;
  for (const f of m.features) {
    const n = Object.keys(f.vocab || {}).length;
    if (!['word', 'char_wb'].includes(f.analyzer) || !finite(f.ngram, 2) || !n || !finite(f.idf, n)) return false;
    width += n;
  }
  return ASPECTS.every(a => {
    const me = m.mention?.[a], po = m.polarity?.[a];
    return me && finite(me.coef, width) && Number.isFinite(me.intercept) && me.threshold > 0 && me.threshold < 1 &&
      po && Array.isArray(po.labels) && po.labels.length === 3 && po.labels.every(l => POLARITIES.includes(l)) &&
      finite(po.intercept, 3) && Array.isArray(po.coef) && po.coef.length === 3 && po.coef.every(r => finite(r, width));
  });
}

function loadModel(file = defaultPath) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    model = valid(data) ? data : null;
  } catch {
    model = null;
  }
  return Boolean(model);
}

function scores(vec) {
  const mention = {}, polarity = {};
  for (const a of ASPECTS) {
    const me = model.mention[a];
    mention[a] = 1 / (1 + Math.exp(-(me.intercept + dot(vec, me.coef))));
    const po = model.polarity[a];
    const scores = po.coef.map((row, k) => po.intercept[k] + dot(vec, row));
    const peak = Math.max(...scores);
    const masses = scores.map(s => Math.exp(s - peak));
    const total = masses.reduce((x, y) => x + y, 0);
    polarity[a] = Object.fromEntries(po.labels.map((l, k) => [l, masses[k] / total]));
  }
  return { mention, polarity };
}

/** Xac suat tho tren ca cau (dung cho test doi chieu voi Python). */
function probabilities(text) {
  if (model === undefined) loadModel();
  if (!model) return null;
  return scores(vectorize(text, model.features));
}

/** Cuc moi khia canh lay tu menh de co xac suat nhac toi khia canh do cao nhat (hoa: menh de dau). */
function clausePolarity(text) {
  const per = clauses(text).map(c => scores(vectorize(c, model.features)));
  return Object.fromEntries(ASPECTS.map(a => {
    let best = per[0];
    for (const c of per) if (c.mention[a] > best.mention[a]) best = c;
    return [a, best.polarity[a]];
  }));
}

/** { aspects: { [aspect]: { polarity, confidence, mentionProb } } } | null khi khong co mo hinh. */
function analyze(input) {
  const text = String(input ?? '').slice(0, MAX_ANALYZE_CHARS);
  const raw = probabilities(text);
  if (!raw) return null;
  const aspects = {};
  const polarity = model.polarityMode === 'clause' ? clausePolarity(text) : raw.polarity;
  for (const a of ASPECTS) {
    if (raw.mention[a] < model.mention[a].threshold) continue;
    const probs = polarity[a];
    const best = POLARITIES.reduce((x, y) => (probs[y] > probs[x] ? y : x));
    aspects[a] = { polarity: best, confidence: probs[best], mentionProb: raw.mention[a] };
  }
  return { aspects };
}

/** Ghi vao comment.aiAnalysis.aspectSentiments: positive 1, neutral 0, negative -1. */
function toAspectScores(result) {
  return Object.fromEntries(Object.entries(result?.aspects || {}).map(([a, v]) => [a, SCORE[v.polarity]]));
}

module.exports = { ASPECTS, MAX_ANALYZE_CHARS, clauses, loadModel, probabilities, analyze, toAspectScores, hasModel: () => probabilities('') !== null };

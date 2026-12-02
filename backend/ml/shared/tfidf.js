/**
 * TF-IDF giong scikit-learn (TfidfVectorizer: lowercase, strip_accents='unicode',
 * norm='l2', token_pattern mac dinh; char_wb) cho mo hinh xuat ra JSON dang
 *   features: [{ analyzer: 'word'|'char_wb', ngram: [lo, hi], vocab, idf, sublinearTf }]
 * Chep tu chat/shared/router.js (router giu ban rieng, da duoc kiem chung).
 */

function normalize(text) {
  // NFKD sap xep lai hai dau co lop ket hop 240 va 1 neu ky tu giua co lop khac 0.
  return String(text ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, mark => {
    const probe = 'ͅ' + mark + '̴';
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

/** Vector thua: Map<chi so toan cuc (noi cac khoi theo thu tu), trong so da chuan hoa L2 theo khoi>. */
function vectorize(text, features) {
  const normalized = normalize(text);
  const out = new Map();
  let offset = 0;
  for (const block of features) {
    const counts = new Map();
    for (const term of terms(normalized, block)) {
      if (!Object.hasOwn(block.vocab, term)) continue;
      const i = block.vocab[term];
      counts.set(i, (counts.get(i) || 0) + 1);
    }
    let squares = 0;
    for (const [i, count] of counts) {
      const weight = (block.sublinearTf ? 1 + Math.log(count) : count) * block.idf[i];
      counts.set(i, weight);
      squares += weight * weight;
    }
    const length = Math.sqrt(squares);
    for (const [i, weight] of counts) out.set(offset + i, weight / length);
    offset += block.idf.length;
  }
  return out;
}

const dot = (vec, coef) => { let s = 0; for (const [i, w] of vec) s += w * coef[i]; return s; };

module.exports = { normalize, terms, vectorize, dot };

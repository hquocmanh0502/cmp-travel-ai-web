// Sinh danh gia tour bang LLM (Gemini mien phi) cho du lieu ML phan tich cam xuc
// theo khia canh. Moi danh gia co diem 6 khia canh; van ban do LLM viet phai khop
// diem do. Ket qua dem trong JSONL theo KHOA ON DINH 'tourId#thu tu' (khong theo
// bookingId - id doi moi lan chay seed-ml-data.js) -> chay lai khong ton luot goi.

const fs = require('fs');
const { rng, intBetween, pick, weighted } = require('./random');

const ASPECTS = ['guide', 'accommodation', 'transportation', 'food', 'activities', 'valueForMoney'];
const REVIEW_RATE = 0.82; // spec ~70%; nang len de du >= 60 cau moi muc 1-3 sao (xem ledger)
// 1-3 sao moi muc 10% (du >= 60 cau cho mo hinh hoc y che), trung binh tour ~3,8
const STARS = { 5: 0.40, 4: 0.28, 3: 0.10, 2: 0.10, 1: 0.12 };
const OFF_RATE = 0.15;
const VOICES = ['family_with_kids', 'couple', 'solo', 'senior', 'picky_backpacker', 'terse', 'compares_past_trips'];
const LENGTHS = { short: 35, medium: 45, long: 20 };
const LENGTH_HINT = { tiny: 'ONE short sentence or a fragment of 4-15 words, like a quick comment typed on a phone', short: '1-2 sentences', medium: '3-5 sentences', long: '6-9 sentences' };
const VI_CHARS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const STAR_TEXT = /\b[1-5]\s*(stars?|sao)\b/i;

const polarity = s => (s >= 4 ? 'positive' : s === 3 ? 'neutral' : 'negative');
const clamp = n => Math.max(1, Math.min(5, n));
const keyOf = s => s.key || s.bookingId;

/** Bam chuoi -> so nguyen 32 bit (hat giong cho tung khoa). */
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Dac ta cua mot danh gia, chi phu thuoc khoa -> on dinh giua cac lan chay. */
function specFor(key) {
  const r = rng(hash(key));
  const rating = Number(weighted(r, STARS));
  const detailedRating = Object.fromEntries(ASPECTS.map(a => [a, clamp(rating + pick(r, [-1, 0, 0, 0, 1]))]));
  if (r() < OFF_RATE) {
    // Mot khia canh lech han diem tong (vd 5 sao nhung che do an)
    const a = pick(r, ASPECTS);
    detailedRating[a] = rating >= 3 ? intBetween(r, 1, rating - 2) : intBetween(r, rating + 2, 5);
  }
  const lang = r() < 0.3 ? 'vi' : 'en';
  const voice = lang === 'vi' && r() < 0.2 ? 'vi_no_diacritics' : pick(r, VOICES);
  return { key, rating, detailedRating, lang, length: weighted(r, LENGTHS), voice };
}

/**
 * ~70% booking completed co danh gia. Khoa = '<tourId|tourName>#<j>' theo thu tu
 * ngay di trong tung tour.
 * @param completed [{ bookingId, tourId?, tourName, pois, departureDate? }]
 */
function planReviews(completed, rnd) {
  const perTour = new Map();
  const sorted = completed.slice().sort((a, b) => (a.departureDate || 0) - (b.departureDate || 0));
  const out = [];
  for (const b of sorted) {
    if (rnd() >= REVIEW_RATE) continue;
    const tour = String(b.tourId || b.tourName);
    const j = perTour.get(tour) || 0;
    perTour.set(tour, j + 1);
    out.push({ ...b, ...specFor(`${tour}#${j}`) });
  }
  return out;
}

/**
 * Danh gia NGAN bo sung cho tap huan luyen: danh gia Gemini dai TB ~320 ky tu, khach
 * that hay viet 1 cau / vai chu, viet tat, khong dau (ledger: Ruling T1 mo hinh A).
 * Khoa '<tourId>#s<i>' -> van chia CV theo tour duoc.
 */
function shortSpecs(tours, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = tours[i % tours.length];
    const key = `${t._id}#s${i}`;
    const base = specFor(key);
    const r = rng(hash(key + ':short'));
    const lang = r() < 0.4 ? 'vi' : 'en';
    const voice = lang === 'vi' && r() < 0.5 ? 'vi_no_diacritics' : pick(r, VOICES);
    out.push({ ...base, key, tourName: t.name, pois: (t.attractions || []).slice(0, 2), lang, voice, length: 'tiny' });
  }
  return out;
}

function grams(text) {
  const t = ' ' + text.toLowerCase().replace(/\s+/g, ' ').trim() + ' ';
  const g = new Set();
  for (let i = 0; i + 3 <= t.length; i++) g.add(t.slice(i, i + 3));
  return g;
}
function jaccard(a, b) {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

/** Ly do loai (khong dau), null = hop le. accepted: van ban (hoac tap 3-gram) da nhan. */
function validateText(item, accepted = []) {
  const text = (item.text || '').trim();
  if (text.length < (item.length === 'tiny' ? 12 : 40)) return 'qua ngan';
  if (!Array.isArray(item.mentioned) || item.mentioned.some(a => !ASPECTS.includes(a))) return 'khia canh khong hop le';
  if (STAR_TEXT.test(text)) return 'nhac so sao';
  const hasVi = VI_CHARS.test(text);
  if (item.lang === 'en' && hasVi) return 'sai ngon ngu (en co dau tieng Viet)';
  if (item.lang === 'vi' && item.voice !== 'vi_no_diacritics' && !hasVi) return 'sai ngon ngu (vi thieu dau)';
  const g = grams(text);
  if (accepted.some(a => jaccard(g, a instanceof Set ? a : grams(a)) >= 0.6)) return 'gan trung cau da co';
  return null;
}

const VOICE_HINT = {
  family_with_kids: 'a parent travelling with young children',
  couple: 'one half of a couple',
  solo: 'a solo traveller',
  senior: 'a retired traveller in their late 60s',
  picky_backpacker: 'an experienced, hard-to-please traveller',
  terse: 'someone who writes very plainly and briefly',
  compares_past_trips: 'someone who compares this trip with earlier tours they took',
  vi_no_diacritics: 'a Vietnamese traveller typing WITHOUT diacritics (khong dau), casual, may use abbreviations like hdv, ks, ok'
};

function buildPrompt(batch) {
  const lines = batch.map(s => JSON.stringify({
    id: keyOf(s),
    tour: s.tourName,
    places: s.pois,
    language: s.lang === 'vi' ? 'Vietnamese' : 'English',
    length: LENGTH_HINT[s.length],
    writer: VOICE_HINT[s.voice],
    satisfaction_1to5: s.detailedRating
  }));
  return `You write realistic customer reviews of guided tours for a travel website.
For each request below write ONE review. Rules:
- Write in the requested language and length, in the voice of the writer. Vary openings and structure; do not start reviews the same way.
- The opinion about each aspect must match its satisfaction score (1-2 = unhappy, 3 = mixed/so-so, 4-5 = happy). Aspects: guide, accommodation (hotel), transportation, food, activities, valueForMoney (price vs quality).
- Mention only 1 to 4 aspects that the writer would naturally talk about, prefer the ones with extreme scores. Do not list aspects, do not use the aspect names as labels.
- You may mention one of the places. Never mention a star rating or a numeric score.
- "mentioned" = the aspects the review actually expresses an opinion about.
Return ONLY a JSON array: [{"id": "...", "text": "...", "mentioned": ["guide", ...]}]

Requests:
${lines.join('\n')}`;
}

function parseReply(content) {
  const text = typeof content === 'string' ? content : (content || []).map(c => c.text || '').join('');
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return null;
  try { const arr = JSON.parse(m[0]); return Array.isArray(arr) ? arr : null; } catch { return null; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const TRANSIENT = e => [429, 500, 502, 503, 504].includes(e.status || e.response?.status) || /time(d)? ?out|ECONNRESET|overloaded|high demand/i.test(e.message || '');

/**
 * @param specs  ket qua planReviews (hoac bat ky { key|bookingId, lang, voice, detailedRating, ... })
 * @returns [{ ...spec, text, mentioned, labels }] theo thu tu specs; spec bi loai qua
 *          maxTries lan thi bo qua (khong tra cau rong).
 */
async function generateTexts(specs, { llm, cacheFile, batch = 5, delayMs = 4500, maxTries = 6, maxTransient = 30, log = console.log }) {
  const cache = new Map();
  if (cacheFile && fs.existsSync(cacheFile)) {
    for (const line of fs.readFileSync(cacheFile, 'utf8').split('\n')) {
      if (line.trim()) { const o = JSON.parse(line); cache.set(o.key, o); }
    }
  }
  const accepted = [...cache.values()].map(o => grams(o.text));
  const tries = new Map();
  let pending = specs.filter(s => !cache.has(keyOf(s)));
  let calls = 0;
  let rejected = 0;
  let transient = 0; // loi tam thoi lien tiep -> cho tang dan (Gemini mien phi hay qua tai 503)
  while (pending.length) {
    const chunk = pending.slice(0, batch);
    let items;
    try {
      if (calls++) await sleep(delayMs);
      items = parseReply((await llm.invoke(buildPrompt(chunk))).content);
    } catch (e) {
      if (!TRANSIENT(e) || ++transient > maxTransient) throw e;
      const wait = Math.min(delayMs * 2 ** Math.min(transient, 4), 120000);
      log(`  LLM tạm lỗi (${e.status || e.message}), chờ ${Math.round(wait / 1000)}s rồi thử lại...`);
      await sleep(wait);
      continue;
    }
    transient = 0;
    const byId = new Map((items || []).map(it => [String(it.id), it]));
    for (const s of chunk) {
      const it = byId.get(String(keyOf(s)));
      const cand = it && { lang: s.lang, voice: s.voice, length: s.length, text: String(it.text || '').trim(), mentioned: it.mentioned || [] };
      const why = cand ? validateText(cand, accepted) : 'thieu trong phan hoi';
      if (why) {
        rejected++;
        tries.set(keyOf(s), (tries.get(keyOf(s)) || 0) + 1);
        continue;
      }
      const labels = Object.fromEntries(cand.mentioned.map(a => [a, polarity(s.detailedRating[a])]));
      const rec = { key: keyOf(s), lang: s.lang, voice: s.voice, length: s.length, rating: s.rating, detailedRating: s.detailedRating, text: cand.text, mentioned: cand.mentioned, labels };
      cache.set(rec.key, rec);
      accepted.push(grams(rec.text));
      if (cacheFile) fs.appendFileSync(cacheFile, JSON.stringify(rec) + '\n');
    }
    pending = pending.filter(s => !cache.has(keyOf(s)) && (tries.get(keyOf(s)) || 0) < maxTries);
    log(`  đã có ${specs.length - pending.length}/${specs.length}, bị loại ${rejected}`);
  }
  return specs.filter(s => cache.has(keyOf(s))).map(s => {
    const c = cache.get(keyOf(s));
    return { ...s, text: c.text, mentioned: c.mentioned, labels: c.labels };
  });
}

/** Danh gia seed vua ghi -> [{ bookingId, reviewId }] (verified.bookingId = 'SEED-ML:<id booking>'). */
function reviewLinks(comments) {
  const prefix = 'SEED-ML:';
  return comments.filter(c => String(c.verified?.bookingId || '').startsWith(prefix))
    .map(c => ({ bookingId: c.verified.bookingId.slice(prefix.length), reviewId: c._id }));
}

module.exports = { ASPECTS, polarity, planReviews, specFor, shortSpecs, validateText, generateTexts, grams, jaccard, buildPrompt, reviewLinks };

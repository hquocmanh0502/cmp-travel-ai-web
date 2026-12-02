/**
 * Loc spam / noi dung doc hai CHAY CUC BO - khong goi mang, khong can Python.
 *
 * Thay cho pipeline cu (BERT tren api-inference.huggingface.co + Detoxify): ten
 * mien do da ngung hoat dong va Detoxify khong chay tren may demo, nen moi binh
 * luan deu bi coi la sach (kiem toan 03/12/2026).
 *
 * Quy tac:
 *  - Doc hai (chui the, xuc pham) tieng Anh + tieng Viet: co dau, khong dau, teencode,
 *    keo dai chu ("fuuuck"), thay so ("b1tch"), che dau sao ("f***"). Co -> chan.
 *  - Spam: tinh diem tu link, so dien thoai, tu khoa quang cao, chu IN HOA, ky tu lap.
 *    Diem 2-3 -> dua admin duyet (flag), tu 4 -> chan.
 * Tu ngan de nham ("ngu"/"ngủ", "lon"/"lớn", "ass"/"assessment") chi bat theo cum tu
 * hoac tren chu co dau, va luon theo ranh gioi tu.
 */

const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (list, { stretch = false, suffix = '' } = {}) => new RegExp(
  `${B}(?:${list.map(w => stretch ? [...w].map(c => c === ' ' ? '\\s+' : `${esc(c)}+`).join('') : esc(w).replace(/ /g, '\\s+')).join('|')})${suffix}${E}`, 'iu');

// --- Doc hai ---------------------------------------------------------------
const EN_TOXIC = words(['fuck', 'motherfucker', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'idiot', 'moron',
  'dumbass', 'retard', 'wtf', 'stfu', 'piss off', 'screw you', 'go to hell', 'son of a bitch'],
{ stretch: true, suffix: '(?:s|es|ing|in|er|ers|ed|y|head|face|ted)?' });
const EN_INSULT = /\byou(?:\s+are|'re|\s+r)?\s+(?:a\s+|an\s+|so\s+|such\s+an?\s+)?(?:stupid|dumb|loser|idiot|moron|pig|trash)\b/i;
const EN_MASKED = /(?<![\p{L}])(?:f[*#@]{2,}k?|sh[*#]+t|b[*#]+tch)(?![\p{L}])/iu;
// Tieng Viet co dau
const VI_TOXIC = words(['đồ ngu', 'thằng ngu', 'con ngu', 'ngu như bò', 'ngu như chó', 'ngu như lợn', 'óc chó', 'đồ chó',
  'con chó', 'chó má', 'mẹ kiếp', 'địt', 'đụ', 'lồn', 'buồi', 'cặc', 'đĩ', 'cút đi', 'cút ngay', 'cút xéo', 'khốn nạn',
  'đồ khốn', 'thằng khốn', 'chết tiệt', 'súc vật', 'câm mồm', 'im mồm', 'đéo', 'đếch', 'mất dạy', 'láo toét', 'vãi lồn']);
// Tieng Viet khong dau: chi cum tu khong trung voi tu thuong
const VI_PLAIN = words(['do ngu', 'thang ngu', 'con ngu', 'oc cho', 'me kiep', 'dit me', 'dit con', 'du ma', 'khon nan',
  'suc vat', 'cam mom', 'do khon', 'mat day']);
// Teencode chui the
const VI_TEEN = words(['dm', 'đm', 'dmm', 'đmm', 'dcm', 'đcm', 'dcmm', 'đcmm', 'vcl', 'vkl', 'vl', 'clm', 'cmm', 'cc', 'cl', 'dkm', 'đkm', 'dmcs']);

// --- Spam ------------------------------------------------------------------
const URL_RE = /(?:https?:\/\/|www\.)[^\s]+|(?<![\p{L}\p{N}@])[a-z0-9-]+\.(?:com|net|org|xyz|top|vn|info|biz|club|online|site|shop|ly|me|io|cc)(?:\/[^\s]*)?(?![\p{L}])/giu;
const PHONE_RE = /(?<!\d)(?:\+?84|0)(?:[\s.-]?\d){8,10}(?!\d)/;
const PROMO = words(['viagra', 'casino', 'ca do', 'ca cuoc', 'kiem tien', 'vay tien', 'lai suat thap', 'crypto', 'bitcoin',
  'forex', 'buy now', 'click here', 'free money', 'act now', 'limited offer', 'giam gia soc', 'inbox', 'lien he zalo',
  'nhan thuong', 'sale off', 'cheap', 'discount code', 'earn money', 'work from home', 'make money', 'tang like', 'hack']);

/** Bo dau tieng Viet: "Giảm giá sốc" -> "giam gia soc". */
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const unleet = (s) => s.replace(/[013457@$!]/g, (c, i) => (/[\p{L}]/u.test(s[i - 1] || '') || /[\p{L}]/u.test(s[i + 1] || '') ? LEET[c] : c));

/**
 * @param {string} input
 * @returns {{isSpam, isToxic, label, confidence, toxicity_detected, toxic_type, reasons, modelUsed, detection_details}}
 */
function moderate(input) {
  const text = String(input || '').normalize('NFC').slice(0, 2000);
  const lower = text.toLowerCase();
  const leet = unleet(lower);
  const flat = plain(lower);
  const reasons = [];

  // Doc hai
  let toxicType = null;
  if (EN_TOXIC.test(lower) || EN_TOXIC.test(leet) || EN_MASKED.test(lower)) toxicType = 'profanity';
  else if (EN_INSULT.test(lower) || EN_INSULT.test(leet)) toxicType = 'insult';
  else if (VI_TOXIC.test(lower) || VI_PLAIN.test(flat) || VI_TEEN.test(lower)) toxicType = 'vi_profanity';
  if (toxicType) reasons.push(`Offensive language (${toxicType})`);

  // Spam
  const urls = (text.match(URL_RE) || []).length;
  const phone = PHONE_RE.test(text);
  const promo = (flat.match(new RegExp(PROMO.source, 'giu')) || []).length;
  const letters = text.replace(/[^\p{L}]/gu, '');
  const caps = letters.length > 15 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.7;
  const charRun = /(.)\1{5,}/u.test(text);
  const tokens = flat.split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2);
  const counts = tokens.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map());
  const wordRepeat = [...counts.values()].some(n => n >= 4);

  const spamScore = Math.min(urls * 2, 4) + (phone ? 2 : 0) + Math.min(promo * 2, 4) + (caps ? 1 : 0) + (charRun ? 1 : 0) + (wordRepeat ? 1 : 0);
  if (urls) reasons.push(`${urls} link(s)`);
  if (phone) reasons.push('Phone number');
  if (promo) reasons.push('Advertising keywords');
  if (caps) reasons.push('Mostly capital letters');
  if (charRun || wordRepeat) reasons.push('Repeated characters or words');

  const isToxic = Boolean(toxicType);
  const isSpam = isToxic || spamScore >= 2;
  const confidence = isToxic ? 0.9 : spamScore === 0 ? 0 : Math.min(0.95, 0.3 + 0.15 * spamScore);
  return {
    isSpam,
    isToxic,
    label: isSpam ? 'spam' : 'ham',
    confidence: Math.round(confidence * 100) / 100,
    toxicity_detected: isToxic,
    toxic_type: toxicType || 'none',
    reasons,
    modelUsed: 'local-rules',
    processedAt: new Date(),
    detection_details: { spam_score: spamScore, urls, phone, promo, caps, repeated: charRun || wordRepeat }
  };
}

module.exports = { moderate };

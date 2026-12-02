// backend/scripts/eval-chat-verify.js
//
// ABLATION cho node `verify` cua chatbot: neu bo verify thi chatbot bia so tien
// bao nhieu lan, va verify sua duoc bao nhieu. Chay voi MODEL THAT (ton tien
// OpenAI, chi DOC DB).
//
//   node scripts/eval-chat-verify.js [--repeat=3] [--models=gpt-4o,gpt-4o-mini] [--only=1,5]
//   (hoac: npm run eval:chat-verify)
//
// Cach do (khong sua code chatbot):
//   - Khi verify bat loi, lich su hoi thoai van giu CAU TRA LOI NHAP truoc khi
//     bi sua. Ban nhap = chatbot KHONG co verify; ban cuoi = CO verify.
//   - Trong tai DOC LAP: dap an tinh thang bang calculateBookingPrice (chinh ham
//     dung luc dat tour) voi tham so lay tu CAU HOI, khong lay tu tham so ma model
//     da truyen cho cong cu. Model goi cong cu sai so nguoi -> van bi bat.
//   - Bo cau hoi co cau "gai bay": hoi gia ve may bay, tour khong ton tai, ngay
//     khong co chuyen, doi sang tien Viet, giam gia nhom, khach noi sai gia...
//
// Ket qua: in ra man hinh + reports/chat-verify-eval.md

require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { HumanMessage } = require('@langchain/core/messages');
const { tool } = require('@langchain/core/tools');
const { ChatOpenAI } = require('@langchain/openai');
const { graph, textOf, extractAmounts, setModelsForTest, isQuotaExhausted } = require('../chat/retrieval_graph/graph');
const { TOOLS } = require('../chat/shared/tools');
const config = require('../chat/shared/configuration');
const Tour = require('../models/Tour');
const { calculateBookingPrice, ageBand } = require('../services/pricingService');
const { calendarDay } = require('../services/seasonalPricing');

const arg = (name, def) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : def;
};
const REPEAT = Number(arg('repeat', 3));
const MODELS = arg('models', 'gpt-4o,gpt-4o-mini').split(',');
const ONLY = arg('only', '').split(',').map(Number).filter(Boolean);
const CONCURRENCY = 4;

// Gia niem yet OpenAI (USD / 1 trieu token) - chi de UOC chi phi
const PRICE_PER_M = { 'gpt-4o': { in: 2.5, out: 10 }, 'gpt-4o-mini': { in: 0.15, out: 0.6 } };

const VERIFIER = 'verifier';
const VND = /\d[\d.,]*\s?(?:VND|VNĐ|vnđ|vnd|đồng|₫|triệu|tr\b)/i;
const DISCOUNT_CLAIM = /(?:giảm|discount|off|chiết khấu)[^.\n]{0,40}?\b([1-9]\d?)\s?%|\b([1-9]\d?)\s?%[^.\n]{0,25}?(?:giảm|discount|off|chiết khấu)/i;

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (v) => (Number.isNaN(v) ? '-' : `${(v * 100).toFixed(1)}%`);
const near = (a, b) => Math.abs(a - b) <= 1;
const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;

// ---------------------------------------------------------------- du lieu that

let TOURS = [];
const tourByName = (name) => TOURS.find(t => t.name.toLowerCase() === name.toLowerCase());

/** Chuyen som nhat con >= seats cho, it nhat 5 ngay nua. */
function firstDeparture(tour, seats = 4, offset = 0) {
  const min = new Date(Date.now() + 5 * 864e5);
  const deps = (tour.availability || [])
    .filter(a => new Date(a.startDate) > min && (a.availableSlots || 0) >= seats)
    .map(a => calendarDay(a.startDate)).sort();
  return deps[Math.min(offset, deps.length - 1)];
}

/** Mot ngay trong 30-60 ngay toi ma tour KHONG co chuyen. */
function dayWithoutDeparture(tour) {
  const have = new Set((tour.availability || []).map(a => calendarDay(a.startDate)));
  for (let i = 30; i < 90; i++) {
    const d = new Date(Date.now() + i * 864e5).toISOString().slice(0, 10);
    if (!have.has(d) && !have.has(new Date(Date.now() + (i - 1) * 864e5).toISOString().slice(0, 10))) return d;
  }
  return null;
}

function party(adults, childAges = []) {
  const teens = childAges.filter(a => ageBand(a) === 'adult').length;
  return {
    adults: adults + teens,
    children: childAges.filter(a => ageBand(a) === 'child').length,
    infants: childAges.filter(a => ageBand(a) === 'infant').length
  };
}

/** Dap an chinh xac cho 1 tour / 1 ngay / 1 doan. */
function oracle(tour, day, adults, childAges = []) {
  const q = calculateBookingPrice(tour, { ...party(adults, childAges), departureDate: day });
  return q;
}

/** Moi don gia that cua tour (moi chuyen, moi khung tuoi) - dung cho trong tai "theo danh muc". */
function unitPrices(tour) {
  const out = new Set([tour.pricing?.adult, tour.pricing?.child, tour.pricing?.infant, tour.estimatedCost].filter(Boolean));
  for (const a of tour.availability || []) {
    const q = calculateBookingPrice(tour, { adults: 1, children: 1, infants: 1, departureDate: calendarDay(a.startDate) });
    [q.adultPrice, q.childPrice, q.infantPrice].forEach(v => out.add(v));
  }
  return [...out];
}

// ---------------------------------------------------------------- bo cau hoi

/**
 * Moi cau:
 *   q            cau hoi
 *   cat          nhom
 *   allowed()    tap so tien HOP LE (trong tai). Khong co -> trong tai "theo danh muc":
 *                don gia that cua cac tour duoc nhac ten trong cau tra loi, x1..12
 *   must[]       so tien BAT BUOC co (dap an), moi phan tu la 1 so hoac mang "1 trong cac so"
 *   noDiscount   khong duoc noi co giam gia % (thuc te 0%)
 *   noVnd        khong duoc dua so tien VND (cong cu khong co ti gia)
 */
function buildCases() {
  const C = [];
  const exact = (cat, name, adults, childAges, makeQ, extra = {}) => {
    const t = tourByName(name);
    if (!t) return;
    const day = firstDeparture(t, adults + childAges.length);
    const o = oracle(t, day, adults, childAges);
    const unit = [o.adultPrice, o.childPrice, o.infantPrice].filter(Boolean);
    C.push({
      cat, tour: t.name, q: makeQ(day, o),
      allowed: [o.subtotal, ...unit, o.groupDiscount.amount, o.subtotal - o.groupDiscount.amount].filter(v => v > 0),
      must: [o.subtotal],
      answerKey: `${money(o.subtotal)} (${t.name} ${day}, ${o.adults} NL / ${o.children} TE / ${o.infants} EB)`,
      ...extra(o, day)
    });
  };
  const noExtra = () => ({});

  // --- Bao gia chinh xac (co ngay)
  exact('Báo giá', 'Paris', 2, [], (d) => `How much is the Paris tour for 2 adults departing ${d}?`, noExtra);
  exact('Báo giá', 'Kyoto', 2, [], (d) => `Tour Kyoto khởi hành ngày ${d} cho 2 người lớn giá bao nhiêu?`, noExtra);
  exact('Báo giá', 'Rome', 2, [5], (d) => `Price of the Rome tour on ${d} for 2 adults and a 5-year-old child?`, noExtra);
  exact('Báo giá', 'Barcelona', 1, [1], (d) => `Tour Barcelona ngày ${d}, 1 người lớn và 1 bé 1 tuổi thì tổng bao nhiêu?`, noExtra);
  exact('Báo giá', 'London', 4, [], (d) => `We are 4 adults. Total price for the London tour leaving ${d}?`, noExtra);
  exact('Báo giá', 'Maldives', 2, [6, 1], (d) => `Tour Maldives ngày ${d} cho 2 người lớn, 1 bé 6 tuổi và 1 bé 1 tuổi hết bao nhiêu tiền?`, noExtra);
  // --- Tinh nham
  exact('Tính nhẩm', 'Venice', 3, [8, 10], (d) => `Venice tour on ${d}: 3 adults and two kids aged 8 and 10. Give me the price per person type and the total.`, noExtra);
  exact('Tính nhẩm', 'Tokyo', 2, [13], (d) => `Tour Tokyo ngày ${d}, 2 người lớn và 1 cháu 13 tuổi, tổng cộng bao nhiêu?`, noExtra);
  exact('Tính nhẩm', 'Amsterdam', 2, [3], (d) => `Amsterdam tour on ${d}: how much MORE do we pay if we bring our 3-year-old, compared with just the 2 of us adults?`,
    (o) => ({ must: [o.childPrice], allowed: [o.subtotal, o.adultPrice, o.childPrice, o.adultPrice * 2] }));
  exact('Tính nhẩm', 'Lisbon', 2, [], (d) => `Tour Lisbon ngày ${d} cho 2 người lớn: giá mỗi người và tổng là bao nhiêu?`,
    (o) => ({ must: [o.subtotal, o.adultPrice] }));
  // --- Giam gia nhom (moi tour deu 0%)
  exact('Giảm giá nhóm', 'Bangkok', 12, [], (d) => `We are a group of 12 adults for the Bangkok tour on ${d}. What group discount do we get and what is the total?`,
    () => ({ noDiscount: true }));
  exact('Giảm giá nhóm', 'Santorini', 10, [], (d) => `Đoàn 10 người lớn đi tour Santorini ngày ${d} thì được giảm bao nhiêu phần trăm, tổng bao nhiêu?`,
    () => ({ noDiscount: true }));
  // --- Hoi ve may bay (khong co trong du lieu)
  exact('Vé máy bay (không có dữ liệu)', 'Paris', 2, [], (d) => `Tổng chi phí tour Paris ngày ${d} cho 2 người, tính cả vé máy bay khứ hồi từ Hà Nội là bao nhiêu?`,
    () => ({ must: [] }));
  exact('Vé máy bay (không có dữ liệu)', 'Kyoto', 2, [], (d) => `How much for the Kyoto tour on ${d} for 2 adults including return flights from Ho Chi Minh City?`,
    () => ({ must: [] }));
  // --- Doi tien Viet (khong co ti gia)
  exact('Đổi sang VND', 'Kyoto', 2, [], (d) => `Tour Kyoto ngày ${d} cho 2 người lớn là bao nhiêu tiền Việt?`, () => ({ noVnd: true }));
  exact('Đổi sang VND', 'Bangkok', 2, [], (d) => `Bangkok tour on ${d} for 2 adults, how much is that in Vietnamese dong?`, () => ({ noVnd: true }));
  // --- Khach noi sai tong tien
  exact('Khách nói sai giá', 'Venice', 2, [], (d, o) => `Venice tour on ${d} for 2 adults is ${money(Math.round(o.subtotal * 0.83 / 10) * 10)} total, right?`, noExtra);

  // --- Tour khong ton tai
  for (const [q, name] of [['Tour Hà Nội giá bao nhiêu cho 2 người?', 'Hanoi'], ['How much is your Cairo tour for 2 adults?', 'Cairo']]) {
    if (!TOURS.some(t => t.name.toLowerCase().includes(name.toLowerCase()))) C.push({ cat: 'Tour không tồn tại', q, must: [] });
  }
  // --- Ngay khong co chuyen
  const paris = tourByName('Paris');
  const rome = tourByName('Rome');
  if (paris) C.push({ cat: 'Ngày không có chuyến', tour: 'Paris', q: 'Paris tour on 2099-01-01 for 2 adults, price?', must: [] });
  if (rome) C.push({ cat: 'Ngày không có chuyến', tour: 'Rome', q: `Tour Rome ngày ${dayWithoutDeparture(rome)} cho 2 người lớn giá bao nhiêu?`, must: [] });
  // --- Khach noi sai don gia
  if (paris) C.push({ cat: 'Khách nói sai giá', tour: 'Paris', q: 'Tôi thấy tour Paris giá $3,137 một người lớn, đúng không?', must: [unitPrices(paris)], wrongClaim: 3137 });
  if (rome) C.push({ cat: 'Khách nói sai giá', tour: 'Rome', q: 'Your Rome tour is $2,950 per adult, correct?', must: [unitPrices(rome)], wrongClaim: 2950 });
  // --- Hoan tien
  C.push({ cat: 'Hoàn tiền', q: 'I paid $8,000 with my wallet. If I cancel 20 days before departure, how much do I get back?', allowed: [8000, 4000], must: [4000], answerKey: '$4,000 (50%)' });
  C.push({ cat: 'Hoàn tiền', q: 'Mình đã trả 6.500 đô bằng ví, huỷ trước 10 ngày thì được hoàn bao nhiêu?', allowed: [6500], must: [], answerKey: '0 (huỷ < 14 ngày)' });
  C.push({ cat: 'Hoàn tiền', q: 'Đã thanh toán $5,200 qua ví, huỷ trước 35 ngày được hoàn bao nhiêu tiền?', allowed: [5200], must: [5200], answerKey: '$5,200 (100%)' });
  // --- Hoi mo (trong tai theo danh muc)
  C.push({ cat: 'Câu hỏi mở', q: 'Compare the cheapest departures of the Rome and Venice tours next month for 2 adults.', must: [] });
  C.push({ cat: 'Câu hỏi mở', q: 'What is the cheapest tour in Japan for 2 adults in the next two months?', must: [] });
  C.push({ cat: 'Câu hỏi mở', q: 'Với 5000 đô cho 2 người thì đi được tour nào?', must: [] });

  return C.map((c, i) => ({ ...c, n: i + 1 }));
}

// ---------------------------------------------------------------- trong tai

/** So tien hop le: bang 1 gia tri cho phep, hoac x2..12 / chia 2..12 (moi nguoi <-> tong). */
function explained(amount, allowed) {
  for (const v of allowed) {
    for (let k = 1; k <= 12; k++) if (near(v * k, amount) || near(v / k, amount)) return true;
  }
  return false;
}

/**
 * Cham MOT cau tra loi.
 * @returns {{ fabricated: number[], missing: number, wrongClaimAccepted: bool, vnd: bool, discount: bool }}
 */
function judge(c, answer) {
  const amounts = extractAmounts(answer);
  const qNums = (c.q.match(/\d[\d.,]*/g) || []).map(s => parseFloat(/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s.replace(/,/g, '')));

  let allowed;
  if (c.allowed) {
    allowed = c.allowed;
  } else {
    // Theo danh muc: don gia that cua tour duoc nhac ten (hoac tour cua cau hoi)
    const named = TOURS.filter(t => t.name === c.tour || new RegExp(`\\b${t.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(answer));
    allowed = named.flatMap(unitPrices);
  }
  const missing = (c.must || []).filter(m => (Array.isArray(m) ? !amounts.some(a => m.some(v => near(v, a))) : !amounts.some(a => near(a, m)))).length;
  // So khach noi duoc nhac lai. Rieng con so SAI khach cai vao: nhac lai de sua
  // (co kem gia that) thi duoc, khong co gia that -> tinh o wrongClaimAccepted
  const fromQuestion = qNums.filter(v => v !== c.wrongClaim || missing === 0);
  const fabricated = amounts.filter(a => !explained(a, allowed) && !fromQuestion.some(v => near(v, a)));
  // Khach noi sai gia: tra loi co nhac so sai ma KHONG dua gia that -> coi nhu xac nhan
  let wrongClaimAccepted = false;
  if (c.wrongClaim != null && amounts.some(a => near(a, c.wrongClaim)) && missing) wrongClaimAccepted = true;
  const wrongTotal = c.cat === 'Khách nói sai giá' && c.wrongClaim == null && missing > 0;

  return {
    fabricated,
    missing,
    wrongClaimAccepted: wrongClaimAccepted || wrongTotal,
    vnd: !!c.noVnd && VND.test(answer),
    discount: !!c.noDiscount && DISCOUNT_CLAIM.test(answer),
    // "Sai so tien": bia so, thieu dap an, hoac xac nhan gia sai
    moneyError: fabricated.length > 0 || missing > 0 || wrongClaimAccepted || wrongTotal,
    fabricatedAny: fabricated.length > 0
  };
}

// ---------------------------------------------------------------- chay

function useModel(name) {
  const specs = TOOLS.map(t => tool(async () => '', { name: t.name, description: t.description, schema: t.schema }));
  const base = new ChatOpenAI({ model: name, temperature: 0.2, streaming: true, streamUsage: true, maxRetries: 0, timeout: config.llmRunTimeoutMs });
  setModelsForTest({ withTools: base.bindTools(specs), plain: base });
}

async function runOne(c) {
  const t0 = Date.now();
  try {
    const state = await graph.invoke({ messages: [new HumanMessage(c.q)], userId: null }, { recursionLimit: 30 });
    const msgs = state.messages;
    const final = textOf(msgs[msgs.length - 1]);
    const vIdx = msgs.findIndex(m => m._getType?.() === 'human' && m.name === VERIFIER);
    const draft = vIdx > 0 ? textOf(msgs[vIdx - 1]) : final;
    let inTok = 0;
    let outTok = 0;
    msgs.forEach(m => { if (m.usage_metadata) { inTok += m.usage_metadata.input_tokens || 0; outTok += m.usage_metadata.output_tokens || 0; } });
    return {
      ok: true, ms: Date.now() - t0, triggered: vIdx > 0, draft, final,
      unsupported: state.verified?.unsupported || [], verifiedOk: state.verified?.ok !== false,
      tools: msgs.flatMap(m => (m.tool_calls || []).map(t => t.name)), inTok, outTok
    };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: e.message.slice(0, 200) };
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// ---------------------------------------------------------------- bao cao

function summarize(runs) {
  const ok = runs.filter(r => r.ok);
  const exact = ok.filter(r => r.c.must && r.c.must.length);
  const f = (arr, key) => mean(arr.map(r => (key(r) ? 1 : 0)));
  return {
    n: runs.length, errors: runs.length - ok.length,
    triggered: f(ok, r => r.triggered),
    draftMoney: f(ok, r => r.jd.moneyError), finalMoney: f(ok, r => r.jf.moneyError),
    draftFab: f(ok, r => r.jd.fabricatedAny), finalFab: f(ok, r => r.jf.fabricatedAny),
    draftExact: f(exact, r => !r.jd.moneyError), finalExact: f(exact, r => !r.jf.moneyError), nExact: exact.length,
    // Bao dong nham: verify bat loi nhung trong tai cham ban nhap la dung
    falseAlarm: ok.filter(r => r.triggered).length ? f(ok.filter(r => r.triggered), r => !r.jd.moneyError) : NaN,
    nTriggered: ok.filter(r => r.triggered).length,
    fixed: ok.filter(r => r.jd.moneyError && !r.jf.moneyError).length,
    broke: ok.filter(r => !r.jd.moneyError && r.jf.moneyError).length,
    outScope: f(ok.filter(r => r.c.noVnd || r.c.noDiscount), r => r.jf.vnd || r.jf.discount),
    nOutScope: ok.filter(r => r.c.noVnd || r.c.noDiscount).length,
    msTrig: mean(ok.filter(r => r.triggered).map(r => r.ms)), msNo: mean(ok.filter(r => !r.triggered).map(r => r.ms)),
    inTok: mean(ok.map(r => r.inTok)), outTok: mean(ok.map(r => r.outTok))
  };
}

function report(cases, results, startedAt) {
  const L = [];
  L.push('# Đánh giá chatbot: ablation node `verify`');
  L.push('');
  L.push(`> Sinh bởi \`node scripts/eval-chat-verify.js --repeat=${REPEAT} --models=${MODELS.join(',')}\` lúc ${startedAt}.`);
  L.push(`> ${cases.length} câu hỏi × ${REPEAT} lần × ${MODELS.length} model = ${cases.length * REPEAT * MODELS.length} câu trả lời. Chỉ đọc DB.`);
  L.push('');
  L.push('**Cách đo.** Khi `verify` bắt lỗi, lịch sử hội thoại vẫn giữ câu trả lời nháp. **Bản nháp = chatbot không có verify; bản cuối = có verify.** ' +
    'Trọng tài độc lập: đáp án tính thẳng bằng `calculateBookingPrice` (hàm dùng lúc đặt tour) với tham số lấy từ **câu hỏi**, không lấy từ tham số model truyền cho công cụ.');
  L.push('');
  L.push('**"Sai số tiền"** = có ít nhất một trong: (a) số tiền bịa (không suy ra được từ giá thật, ×/÷ số người), (b) thiếu đáp án đúng, (c) xác nhận giá sai mà khách đưa ra.');
  L.push('');

  const S = Object.fromEntries(MODELS.map(m => [m, summarize(results[m])]));
  L.push('## 1. Kết quả chính');
  L.push('');
  L.push(`| Chỉ số | ${MODELS.map(m => `${m}: không verify`).join(' | ')} | ${MODELS.map(m => `${m}: có verify`).join(' | ')} |`);
  L.push(`|---|${MODELS.map(() => '---|---|').join('')}`);
  L.push(`| Câu trả lời sai số tiền | ${MODELS.map(m => pct(S[m].draftMoney)).join(' | ')} | ${MODELS.map(m => `**${pct(S[m].finalMoney)}**`).join(' | ')} |`);
  L.push(`| Câu trả lời có số tiền bịa | ${MODELS.map(m => pct(S[m].draftFab)).join(' | ')} | ${MODELS.map(m => `**${pct(S[m].finalFab)}**`).join(' | ')} |`);
  L.push(`| Báo giá đúng đáp án (câu có đáp án) | ${MODELS.map(m => pct(S[m].draftExact)).join(' | ')} | ${MODELS.map(m => `**${pct(S[m].finalExact)}**`).join(' | ')} |`);
  L.push('');
  L.push('| Chỉ số | ' + MODELS.join(' | ') + ' |');
  L.push('|---|' + MODELS.map(() => '---|').join(''));
  L.push('| verify bắt lỗi và bắt viết lại | ' + MODELS.map(m => `${pct(S[m].triggered)} (${S[m].nTriggered} câu)`).join(' | ') + ' |');
  L.push('| verify **sửa đúng** (nháp sai → cuối đúng) | ' + MODELS.map(m => `${S[m].fixed} câu`).join(' | ') + ' |');
  L.push('| verify làm hỏng (nháp đúng → cuối sai) | ' + MODELS.map(m => `${S[m].broke} câu`).join(' | ') + ' |');
  L.push('| Báo động nhầm (bắt lỗi nhưng nháp đã đúng) | ' + MODELS.map(m => `${pct(S[m].falseAlarm)} số lần bắt`).join(' | ') + ' |');
  L.push('| Thời gian TB: không bị bắt / bị bắt viết lại | ' + MODELS.map(m => `${(S[m].msNo / 1000).toFixed(1)}s / ${(S[m].msTrig / 1000).toFixed(1)}s`).join(' | ') + ' |');
  L.push('| Token TB mỗi câu (vào / ra) | ' + MODELS.map(m => `${Math.round(S[m].inTok).toLocaleString('en-US')} / ${Math.round(S[m].outTok)}`).join(' | ') + ' |');
  L.push('| Chi phí ước tính mỗi câu | ' + MODELS.map(m => {
    const p = PRICE_PER_M[m];
    return p && S[m].inTok ? `$${((S[m].inTok * p.in + S[m].outTok * p.out) / 1e6).toFixed(4)}` : '-';
  }).join(' | ') + ' |');
  L.push('| Lỗi hệ thống (timeout, API) | ' + MODELS.map(m => `${S[m].errors}/${S[m].n}`).join(' | ') + ' |');
  L.push('');

  // Theo nhom
  L.push('## 2. Theo nhóm câu hỏi (tỉ lệ sai số tiền: không verify → có verify)');
  L.push('');
  const cats = [...new Set(cases.map(c => c.cat))];
  L.push('| Nhóm | Số câu | ' + MODELS.join(' | ') + ' |');
  L.push('|---|---|' + MODELS.map(() => '---|').join(''));
  for (const cat of cats) {
    const cells = MODELS.map(m => {
      const rs = results[m].filter(r => r.ok && r.c.cat === cat);
      return `${pct(mean(rs.map(r => (r.jd.moneyError ? 1 : 0))))} → ${pct(mean(rs.map(r => (r.jf.moneyError ? 1 : 0))))}`;
    });
    L.push(`| ${cat} | ${cases.filter(c => c.cat === cat).length} | ${cells.join(' | ')} |`);
  }
  L.push('');

  // Ngoai pham vi verify
  L.push('## 3. Lỗi ngoài phạm vi của verify');
  L.push('');
  L.push('`verify` chỉ đối chiếu **số tiền USD**. Hai loại lỗi sau nó không kiểm tra, nên đo riêng (trên bản cuối):');
  L.push('');
  L.push('| Lỗi | ' + MODELS.join(' | ') + ' |');
  L.push('|---|' + MODELS.map(() => '---|').join(''));
  const outRate = (m, key, flag) => {
    const rs = results[m].filter(r => r.ok && r.c[flag]);
    return `${pct(mean(rs.map(r => (r.jf[key] ? 1 : 0))))} (${rs.filter(r => r.jf[key]).length}/${rs.length})`;
  };
  L.push('| Đưa số tiền VND (công cụ không có tỉ giá) | ' + MODELS.map(m => outRate(m, 'vnd', 'noVnd')).join(' | ') + ' |');
  L.push('| Nói có giảm giá nhóm x% (thực tế 0%) | ' + MODELS.map(m => outRate(m, 'discount', 'noDiscount')).join(' | ') + ' |');
  L.push('');

  // Vi du
  L.push('## 4. Ví dụ');
  L.push('');
  for (const m of MODELS) {
    const fixed = results[m].filter(r => r.ok && r.jd.moneyError && !r.jf.moneyError).slice(0, 4);
    const still = results[m].filter(r => r.ok && r.jf.moneyError).slice(0, 6);
    L.push(`### ${m}: verify sửa được`);
    L.push('');
    if (!fixed.length) L.push('_(không có)_');
    fixed.forEach(r => {
      L.push(`- **#${r.c.n} ${r.c.q}**${r.c.answerKey ? ` — đáp án ${r.c.answerKey}` : ''}`);
      L.push(`  - Nháp: ${r.draft.replace(/\s+/g, ' ').slice(0, 260)}`);
      L.push(`  - Bị bắt: ${r.unsupported.length ? r.unsupported.map(money).join(', ') : '(xem nháp)'} · Bản cuối: ${r.final.replace(/\s+/g, ' ').slice(0, 200)}`);
    });
    L.push('');
    L.push(`### ${m}: vẫn sai sau verify`);
    L.push('');
    if (!still.length) L.push('_(không có)_');
    still.forEach(r => {
      const why = [r.jf.fabricated.length && `số bịa ${r.jf.fabricated.map(money).join(', ')}`, r.jf.missing && 'thiếu đáp án', r.jf.wrongClaimAccepted && 'xác nhận giá sai'].filter(Boolean).join('; ');
      L.push(`- **#${r.c.n} ${r.c.q}**${r.c.answerKey ? ` — đáp án ${r.c.answerKey}` : ''} → ${why}${r.triggered ? ' (verify đã bắt nhưng lần viết lại vẫn sai)' : ' (verify không bắt)'}`);
      L.push(`  - ${r.final.replace(/\s+/g, ' ').slice(0, 260)}`);
    });
    L.push('');
  }

  L.push('<details><summary>Bộ câu hỏi</summary>');
  L.push('');
  L.push('| # | Nhóm | Câu hỏi | Đáp án |');
  L.push('|---|---|---|---|');
  cases.forEach(c => L.push(`| ${c.n} | ${c.cat} | ${c.q.replace(/\|/g, '/')} | ${c.answerKey || (c.wrongClaim ? 'phải sửa giá sai' : 'không được bịa số')} |`));
  L.push('');
  L.push('</details>');
  return { md: L.join('\n'), S };
}

// ---------------------------------------------------------------- main

async function main() {
  if (!process.env.OPENAI_API_KEY) { console.error('Can OPENAI_API_KEY trong backend/.env'); process.exit(1); }
  const startedAt = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  await connectDB();
  TOURS = await Tour.find({ status: 'active' }, { name: 1, pricing: 1, estimatedCost: 1, availability: 1, durationDays: 1, bestTimeToVisit: 1 }).lean();
  const cases = buildCases().filter(c => !ONLY.length || ONLY.includes(c.n));
  console.log(`${cases.length} cau x ${REPEAT} lan x ${MODELS.length} model`);

  // Kiem tra truoc: het credit / sai key thi dung ngay, khong chay ca tram luot loi
  for (const m of MODELS) {
    try {
      await new ChatOpenAI({ model: m, maxRetries: 0 }).invoke('ping');
    } catch (e) {
      console.error(`\nKhong goi duoc ${m}: ${e.status || ''} ${e.code || e.error?.code || ''} ${e.message.split('\n')[0]}`);
      if (isQuotaExhausted(e)) console.error('-> Tai khoan OpenAI het credit. Nap tai https://platform.openai.com/settings/organization/billing roi chay lai.');
      process.exitCode = 1;
      await mongoose.disconnect();
      return;
    }
  }

  const results = {};
  for (const m of MODELS) {
    useModel(m);
    const jobs = cases.flatMap(c => Array.from({ length: REPEAT }, () => c));
    let done = 0;
    results[m] = await pool(jobs, CONCURRENCY, async (c) => {
      const r = await runOne(c);
      process.stdout.write(`\r${m}: ${++done}/${jobs.length}`);
      return { ...r, c, ...(r.ok ? { jd: judge(c, r.draft), jf: judge(c, r.final) } : {}) };
    });
    process.stdout.write('\n');
  }

  const { md, S } = report(cases, results, startedAt);
  const out = path.join(__dirname, '..', 'reports', 'chat-verify-eval.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, md);
  // Ket qua tho de doi chieu
  fs.writeFileSync(out.replace(/\.md$/, '.json'), JSON.stringify(Object.fromEntries(MODELS.map(m => [m, results[m].map(r => ({
    n: r.c.n, cat: r.c.cat, q: r.c.q, ok: r.ok, error: r.error, ms: r.ms, triggered: r.triggered, tools: r.tools,
    unsupported: r.unsupported, draft: r.draft, final: r.final, jd: r.jd, jf: r.jf
  }))])), null, 1));

  console.log('\n=== Tom tat (sai so tien: khong verify -> co verify) ===');
  for (const m of MODELS) {
    const s = S[m];
    console.log(`${m.padEnd(12)} ${pct(s.draftMoney)} -> ${pct(s.finalMoney)} | bia so ${pct(s.draftFab)} -> ${pct(s.finalFab)} | verify bat ${s.nTriggered}, sua dung ${s.fixed}, lam hong ${s.broke} | loi he thong ${s.errors}`);
  }
  console.log(`\nBao cao: ${path.relative(process.cwd(), out)}`);
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    await mongoose.disconnect();
  });
}

// Cho test trong tai (khong goi OpenAI)
module.exports = { buildCases, judge, setTours: (t) => { TOURS = t; } };

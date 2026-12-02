const path = require('node:path');
const fs = require('node:fs/promises');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
// Prevent Mongoose model initialization from creating collections or indexes.
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);
const connectDB = require('../config/db');
const ChatChunk = require('../models/ChatChunk');
const { searchKnowledge } = require('../chat/shared/retrieval');

// Each pair shares a manually checked source and a literal piece of answer evidence.
const pairs = [
  ['tour', '6a4f6660ced0f74000a3406c', 'Mango Sticky Rice', 'Which three local foods does the Bangkok tour highlight?', 'Tour Bangkok giới thiệu ba món đặc sản nào?'],
  ['itinerary', '6a4f6660ced0f74000a34066', 'Day 4: Discover Tsukiji Outer Market', 'On what day will we visit Tsukiji Outer Market in Tokyo?', 'Theo lịch trình Tokyo, ngày nào mình ghé chợ ngoài Tsukiji?'],
  ['poi', '6a4f6660ced0f74000a34070', 'Baroque fountain in Rome, Italy Typical visit 20 min', 'How long should I allow for the Trevi Fountain stop in Rome?', 'Ở Rome nên dành bao lâu để tham quan đài phun nước Trevi?'],
  ['poi', '6a4f6660ced0f74000a34066', 'art museum in Tokyo, Japan Typical visit 120 min', 'How much time should I set aside for the Tokyo National Museum?', 'Mình nên dành bao nhiêu thời gian cho Bảo tàng Quốc gia Tokyo?'],
  ['faq', '6a4f6660ced0f74000a34067', 'Osaka is 43 km away', 'How far is the recommended Osaka extension from Kyoto?', 'Từ Kyoto đến Osaka bao nhiêu kilômét nếu nối thêm tour?'],
  ['itinerary', '6a4f6660ced0f74000a34075', 'Day 4: Discover Notre-Dame Cathedral', 'Which day of the Paris itinerary takes me to Notre-Dame?', 'Trong lịch trình Paris, ngày thứ mấy đoàn tham quan nhà thờ Đức Bà?'],
  ['poi', '6a4f6660ced0f74000a3406c', 'monument in Bangkok, Thailand Typical visit 20 min', 'How much time is suggested at Victory Monument in Bangkok?', 'Ở Bangkok, thời lượng gợi ý để thăm Tượng đài Chiến thắng là bao lâu?'],
  ['faq', '6a4f6660ced0f74000a34070', '30% deposit', 'What deposit confirms my Rome booking and when is the balance due?', 'Để giữ chỗ tour Rome cần đặt cọc bao nhiêu và khi nào trả phần còn lại?'],
  ['itinerary', '6a4f6660ced0f74000a3406c', 'Day 2: Discover Grand Palace', 'Which day includes the Grand Palace and a Pad Thai tasting in Bangkok?', 'Ngày nào ở Bangkok có cả tham quan Hoàng cung và thưởng thức Pad Thai?'],
  ['blog', '6a4f66c2fbff1857202aab1d', 'valley carved by glaciers', 'What shaped the valley around Lauterbrunnen and Staubbach Falls?', 'Địa hình thung lũng quanh Lauterbrunnen và thác Staubbach hình thành nhờ đâu?'],
  ['blog', '6a4f66c2fbff1857202aab1e', 'Amstel River meets the IJmeer', 'Which lake meets the Amstel River at Amsterdam?', 'Tại Amsterdam, sông Amstel gặp hồ nào?'],
  ['blog', '6a4f66c2fbff1857202aab1c', '298 square kilometres is dry land', 'How much of the Maldives is dry land in square kilometres?', 'Diện tích đất nổi của Maldives là bao nhiêu kilômét vuông?'],
  ['blog', '6a4f66c2fbff1857202aab1f', 'Caribbean carnival vibes to Italian street fairs', 'What examples of festivals illustrate Toronto’s cultural diversity?', 'Bài viết về Toronto nêu những lễ hội nào để minh họa sự đa dạng văn hóa?'],
  ['blog', '6a4f66c3fbff1857202aab20', 'Coast Mountains and the Pacific Ocean', 'Which mountains and ocean frame Vancouver?', 'Vancouver nằm giữa dãy núi và đại dương nào?'],
  ['policy', 'policy:pricing', 'Groups of 10+ paying guests', 'How many paying travellers qualify for a group discount?', 'Cần bao nhiêu khách trả tiền để được giảm giá theo đoàn?'],
  ['policy', 'policy:refund', 'refunded to the wallet', 'Where does a refund go if I paid with the CMP wallet?', 'Nếu thanh toán bằng ví CMP thì tiền hoàn sẽ được chuyển về đâu?'],
  ['policy', 'policy:vip', 'Gold from $15,000', 'How much must I spend to reach Gold membership?', 'Phải chi tiêu bao nhiêu để đạt hạng thành viên Vàng?'],
  ['policy', 'policy:smart-tour', 'any connection night are included', 'Does Smart Tour cover an overnight stay between two connected tours?', 'Smart Tour có bao gồm tiền nghỉ đêm giữa hai tour nối tiếp không?']
];

const questions = pairs.flatMap(([source, refId, evidence, en, vi]) =>
  Object.entries({ en, vi }).map(([lang, query]) => ({ lang, query, labels: [source + '/' + refId], evidence })));
const negatives = [
  ['en', 'What is the baggage allowance on the Reykjavík to Nuuk flight?', 'Nuuk'],
  ['vi', 'Phà ra đảo Socotra bán vé ở bến nào?', 'Socotra'],
  ['en', 'Which permits do hikers need on the Svalbard glacier crossing?', 'Svalbard'],
  ['vi', 'Tour Paris có cung cấp xe lăn hiệu Permobil F5 không?', 'Permobil'],
  ['en', 'Can I pay for a Bangkok booking with Dogecoin?', 'Dogecoin']
].map(([lang, query, absentTerm]) => ({ lang, query, absentTerm, labels: [] }));

const key = row => row.source + '/' + row.refId;
async function readCorpus() {
  return ChatChunk.find({}, { source: 1, refId: 1, title: 1, text: 1 }).lean();
}
function validate(corpus) {
  for (const q of questions) {
    for (const label of q.labels) {
      if (!corpus.some(c => key(c) === label && c.text.includes(q.evidence)))
        throw new Error('Thiếu nguồn hoặc nội dung đáp án: ' + label);
    }
  }
  for (const q of negatives) {
    if (corpus.some(c => c.text.toLowerCase().includes(q.absentTerm.toLowerCase())))
      throw new Error('Cần kiểm tra lại câu ngoài kho: ' + q.query);
  }
}
const table = (headers, rows) => [headers, headers.map(() => '---'), ...rows]
  .map(row => '| ' + row.map(v => String(v).replaceAll('|', '\\|')).join(' | ') + ' |').join('\n');

async function evaluate(mode, depth) {
  const rows = [];
  const backends = new Set();
  for (const q of [...questions, ...negatives]) {
    const chunks = await searchKnowledge(q.query, depth, { mode, onBackend: b => backends.add(b) });
    const docs = [...new Set(chunks.map(key))];
    const ranks = q.labels.map(label => docs.indexOf(label) + 1).filter(Boolean);
    rows.push({ ...q, docs, ranks, score: chunks[0]?.score });
  }
  return { rows, backend: [...backends].join(', ') };
}

function metrics(rows) {
  const avg = fn => rows.reduce((sum, r) => sum + fn(r), 0) / rows.length;
  return [rows.length, ...[1, 3, 5].map(k =>
    (100 * avg(r => r.ranks.filter(i => i <= k).length / r.labels.length)).toFixed(1) + '%'),
    avg(r => r.ranks.length ? 1 / Math.min(...r.ranks) : 0).toFixed(3)];
}

async function main() {
  await connectDB();
  const corpus = await readCorpus();
  validate(corpus);
  const titles = new Map(corpus.map(c => [key(c), c.title]));
  const topThree = r => r.docs.slice(0, 3).map(id => titles.get(id) || id).join('<br>') || '—';
  const report = ['# Đánh giá truy xuất tài liệu của chatbot', '',
    '> Sinh bởi `node backend/scripts/eval-chat-rag.js` lúc ' + new Date().toISOString() + '.',
    '> Dữ liệu đọc từ Atlas: ' + corpus.length + ' chunk, ' + new Set(corpus.map(key)).size + ' tài liệu.',
    '', '## 1. Cách đo', '',
    '18 ý hỏi có đáp án, mỗi ý có một bản tiếng Anh và một bản tiếng Việt. Mỗi câu có một tài liệu chuẩn. Năm câu ngoài kho được thống kê riêng.',
    'Mỗi truy vấn yêu cầu tối đa ' + corpus.length + ' chunk. Gộp theo cặp source/refId và lấy thứ hạng xuất hiện đầu tiên. Recall@k là tỷ lệ tài liệu chuẩn có mặt trong k tài liệu đầu, lấy trung bình theo câu. MRR là trung bình nghịch đảo hạng đúng đầu tiên trên toàn bộ kết quả; câu không thấy nguồn đúng nhận 0.',
    'Khi các chunk bằng điểm từ khóa, phép đo ưu tiên _id nhỏ hơn để có thể lặp lại kết quả. Bộ truy xuất chưa đặt ngưỡng tin cậy. Với câu ngoài kho, báo cáo số lần trả nguồn ngoài mong đợi và điểm thô của kết quả đầu. Điểm này không phải xác suất.', ''];
  for (const [mode, name] of [['keyword', 'Từ khóa'], ['vector', 'Vector']]) {
    report.push('## ' + (mode === 'keyword' ? '2' : '3') + '. ' + name, '');
    let run;
    try {
      run = await evaluate(mode, corpus.length);
    } catch (err) {
      if (mode !== 'vector' || err.code !== 'VECTOR_UNAVAILABLE') throw err;
      const note = 'Vector: bỏ qua — ' + err.message + '. Không tính số liệu vector.';
      console.log(note);
      report.push(note, '');
      continue;
    }
    const positive = run.rows.filter(r => r.labels.length);
    const outside = run.rows.filter(r => !r.labels.length);
    const summary = [['Chung', positive], ['EN', positive.filter(r => r.lang === 'en')],
      ['VI', positive.filter(r => r.lang === 'vi')]].map(([label, rows]) => [label, ...metrics(rows)]);
    const scores = table(['Nhóm', 'Số câu', 'Recall@1', 'Recall@3', 'Recall@5', 'MRR'], summary);
    const note = 'Ngoài kho: ' + outside.filter(r => r.docs.length).length + '/' + outside.length + ' câu trả về ít nhất một nguồn.';
    console.log(name + ' (' + run.backend + ')\n' + scores + '\n' + note);
    report.push('Cơ chế đã chạy: ' + run.backend + '.', '', scores, '', '### Kết quả theo câu hỏi', '',
      table(['Ngôn ngữ', 'Câu hỏi', 'Nguồn chuẩn', 'Hạng đúng', 'Ba nguồn đầu (theo hạng)'],
        positive.map(r => [r.lang, r.query, r.labels.map(id => titles.get(id)).join(', '), r.ranks.join(', ') || '—', topThree(r)])),
      '', '### Câu hỏi ngoài kho', '', note, '',
      table(['Ngôn ngữ', 'Câu hỏi', 'Điểm đầu', 'Ba nguồn đầu (theo hạng)'],
        outside.map(r => [r.lang, r.query, r.score?.toFixed(3) ?? '—', topThree(r)])), '');
  }
  const dir = path.join(__dirname, '../reports');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'rag-eval.md'), report.join('\n'));
  console.log('Đã ghi backend/reports/rag-eval.md');
}

module.exports = { readCorpus, validate, questions, negatives };
if (require.main === module) main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());

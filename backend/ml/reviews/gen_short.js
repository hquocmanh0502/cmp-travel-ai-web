/**
 * Sinh ~300 danh gia NGAN (1 cau / cum tu, co tieng Viet khong dau, viet tat) bo
 * sung cho tap huan luyen mo hinh cam xuc theo khia canh. Chi doc tour tu DB.
 * Ket qua: ml/reviews/data/generated_short.jsonl (dem - chay lai khong goi Gemini).
 *
 *   cd backend && node ml/reviews/gen_short.js        (can CHAT_PROVIDER=gemini)
 */
require('dotenv').config({ quiet: true });
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../../config/db');
const config = require('../../chat/shared/configuration');
const { shortSpecs, generateTexts } = require('../../scripts/seed-ml/reviews');

const N = 300;
const CACHE = path.join(__dirname, 'data', 'generated_short.jsonl');

async function main() {
  await connectDB();
  const tours = await mongoose.connection.db.collection('tours')
    .find({}, { projection: { name: 1, attractions: 1 } }).sort({ _id: 1 }).toArray();
  await mongoose.disconnect();
  if (config.provider !== 'gemini' || !config.hasApiKey()) throw new Error('Cần CHAT_PROVIDER=gemini và GEMINI_API_KEY.');
  const { ChatOpenAI } = require('@langchain/openai');
  const llm = new ChatOpenAI({ model: config.resolveModel('gpt-4o-mini'), temperature: 0.9, maxRetries: 0, timeout: 90000, ...config.llmOptions() });
  const specs = shortSpecs(tours.map(t => ({ ...t, _id: String(t._id) })), N);
  const out = await generateTexts(specs, { llm, cacheFile: CACHE, batch: 10 });
  console.log(`Đánh giá ngắn sẵn sàng: ${out.length}/${N}`);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });

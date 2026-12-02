const test = require('node:test');
const mongoose = require('mongoose');
const { questions, negatives, readCorpus, validate } = require('../../scripts/eval-chat-rag');
const connectDB = require('../../config/db');

test('Đối chiếu nguồn, bằng chứng của 36 câu và 5 câu ngoài kho với Atlas (chỉ đọc)', async () => {
  try {
    await connectDB();
    validate(await readCorpus());
    console.log(`Hợp lệ: ${questions.length} câu có nhãn, ${negatives.length} câu ngoài kho.`);
  } finally {
    await mongoose.disconnect();
  }
});

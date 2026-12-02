require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { HumanMessage } = require('@langchain/core/messages');
const { ChatOpenAI } = require('@langchain/openai');
const config = require('../chat/shared/configuration');
const { graph, textOf, isQuotaExhausted, setModelFactoryForTest } = require('../chat/retrieval_graph/graph');
const { CASES, VI } = require('../tests/chat/eval-live.test');
const { buildCases, judge, setTours } = require('./eval-chat-verify');
const Tour = require('../models/Tour');
const { models } = require('../ml/router/labels.json');

const modes = ['off', 'tools', 'full'];
const prices = { 'gpt-4o-mini': [0.15, 0.6], 'gpt-4o': [2.5, 10] };
const output = path.join(__dirname, '../reports/chat-router-e2e');
const modelFor = name => new ChatOpenAI({
  model: name, temperature: 0.2, streaming: true, streamUsage: true, maxRetries: 0, timeout: config.llmRunTimeoutMs
});

function options(args) {
  const opts = { repeat: 2, modes, only: [] };
  for (const arg of args) {
    const match = /^--(repeat|modes|only)=(.+)$/.exec(arg);
    if (!match) throw Error(`Tùy chọn không hợp lệ: ${arg}`);
    const [, key, value] = match;
    const values = value.split(',');
    if (key === 'modes') {
      if (!values.every(m => modes.includes(m))) throw Error(`Chế độ không hợp lệ: ${value}`);
      opts.modes = [...new Set(values)];
    } else {
      if (!values.every(v => /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v))) ||
          (key === 'repeat' && values.length !== 1)) throw Error(`Giá trị không hợp lệ: ${arg}`);
      opts[key] = key === 'repeat' ? Number(value) : values.map(Number);
    }
  }
  return opts;
}

function liveChecks(c, state, tools, answer) {
  const problems = [];
  for (const t of c.tools || []) if (!tools.includes(t)) problems.push(`did not call ${t}`);
  if (c.toolsAny && !c.toolsAny.some(t => tools.includes(t))) problems.push(`called none of ${c.toolsAny.join('/')}`);
  if (c.tools?.length === 0 && tools.length) problems.push('should not call tools');
  if (state.verified && !state.verified.ok) problems.push('unsupported amounts');
  if (c.vi && !VI.test(answer)) problems.push('not answered in Vietnamese');
  if (c.expect && !c.expect(answer)) problems.push('expectation failed');
  if (c.cards && !c.cards(state.cards || [])) problems.push('cards check failed');
  return problems;
}

async function loadCases() {
  const tours = await Tour.find({ status: 'active' }, 'name pricing estimatedCost availability durationDays bestTimeToVisit').lean();
  setTours(tours);
  const live = await Promise.all(CASES.map(async (c, i) => {
    let page = null;
    if (c.page) {
      const { tourName, ...rest } = c.page;
      const tour = tourName ? await Tour.findOne({ name: tourName }, '_id').lean() : null;
      page = tour ? { ...rest, tourId: String(tour._id) } : rest;
    }
    return { ...c, page, suite: 'live', id: i + 1 };
  }));
  return live.concat(buildCases().map(c => ({ ...c, suite: 'verify', id: live.length + c.n })));
}

async function runOne(c, repeat) {
  const row = { id: c.id, suite: c.suite, repeat, question: c.q };
  const start = performance.now();
  try {
    const state = await graph.invoke({ messages: [new HumanMessage(c.q)], userId: null, page: c.page || null }, { recursionLimit: 30 });
    row.ms = Math.round(performance.now() - start);
    const msgs = state.messages;
    const final = textOf(msgs.at(-1));
    const verifier = msgs.findIndex(m => m._getType?.() === 'human' && m.name === 'verifier');
    const draft = verifier > 0 ? textOf(msgs[verifier - 1]) : final;
    const tools = msgs.flatMap(m => (m.tool_calls || []).map(t => t.name));
    const route = state.route || null;
    const usage = [];
    for (const [index, m] of msgs.entries()) {
      if (m._getType?.() !== 'ai') continue;
      // Sau khi verify yeu cau viet lai, graph quay ve model mac dinh.
      const routed = config.routerMode === 'full' && route && !route.fallback && Array.isArray(route.tools) &&
        (verifier < 0 || index < verifier);
      const model = m.response_metadata?.model_name || (routed && route.model) || config.chatModel;
      const input = m.usage_metadata?.input_tokens ?? null;
      const output = m.usage_metadata?.output_tokens ?? null;
      const key = Object.keys(prices).find(k => model === k || model.startsWith(k + '-20'));
      const usd = key && input !== null && output !== null ? (input * prices[key][0] + output * prices[key][1]) / 1e6 : null;
      usage.push({ model, input, output, usd });
    }
    const checks = c.suite === 'live' ? { problems: liveChecks(c, state, tools, final) }
      : { draftJudge: judge(c, draft), finalJudge: judge(c, final) };
    return { ...row, draft, final, tools, route, routeEscalated: !!state.routeEscalated, usage, ...checks };
  } catch (e) {
    return { ...row, ms: row.ms ?? Math.round(performance.now() - start), error: e.message };
  }
}

function rate(rows, test) {
  if (!rows.length) return '—';
  const count = rows.filter(test).length;
  return `${count}/${rows.length} (${(100 * count / rows.length).toFixed(1)}%)`;
}

function writeReport(data) {
  const lines = ['# Đánh giá đầu cuối bộ định tuyến chatbot', '',
    `> Sinh bởi \`node scripts/eval-chat-router.js ${data.args.join(' ')}\` lúc ${data.startedAt}.`, '',
    '## Cách đo', '',
    `Tập huấn luyện của router do LLM sinh. Bài đo này dùng hai bộ câu hỏi kiểm thử. Các câu 1–${CASES.length} thuộc eval-live, tiếp theo là eval-chat-verify. Mỗi câu được chọn chạy ${data.options.repeat} lần mỗi chế độ.`,
    'Tỷ lệ đạt tính trên mọi lượt eval-live đã thử. Trọng tài chấm riêng bản nháp và bản cuối của các lượt eval-chat-verify hoàn tất. Token và chi phí cộng theo từng phản hồi của model trong các lượt hoàn tất, kể cả lần viết lại. Thời gian trung bình tính trên mọi lượt đã thử.',
    'Khi bật router, một lượt hoàn tất có route rỗng hoặc fallback được tính là dùng đường lui. Nhãn và tỷ lệ viết lại lấy từ trạng thái cuối của graph. Dấu — biểu thị thiếu dữ liệu hoặc chỉ số không áp dụng.', '',
    '## Kết quả', '', data.status, '',
    '| Chế độ | Trạng thái | Lượt thử | Lỗi chạy | Đạt eval-live | Sai tiền nháp | Sai tiền cuối | Token vào / ra | Chi phí (USD) | TB (ms) | Đường lui | Viết lại | Phân bố nhãn (lượt) |',
    '|---|---|---:|---:|---|---|---|---|---:|---:|---|---|---|'];
  for (const [mode, { status, runs }] of Object.entries(data.results)) {
    const ok = runs.filter(r => !r.error);
    const live = runs.filter(r => r.suite === 'live');
    const verify = ok.filter(r => r.suite === 'verify');
    const usage = ok.flatMap(r => r.usage);
    const sum = key => usage.length && ok.every(r => r.usage.length) && usage.every(u => u[key] !== null)
      ? usage.reduce((s, u) => s + u[key], 0) : null;
    const labels = {};
    if (mode !== 'off') for (const r of ok) {
      const label = r.route?.label || '(trống)';
      labels[label] = (labels[label] || 0) + 1;
    }
    const cells = [mode, status, runs.length, runs.length - ok.length, rate(live, r => r.problems?.length === 0),
      rate(verify, r => r.draftJudge.moneyError), rate(verify, r => r.finalJudge.moneyError),
      `${sum('input') ?? '—'} / ${sum('output') ?? '—'}`, sum('usd')?.toFixed(6) ?? '—',
      runs.length ? Math.round(runs.reduce((s, r) => s + r.ms, 0) / runs.length) : '—',
      mode === 'off' ? '—' : rate(ok, r => !r.route || r.route.fallback), rate(ok, r => r.routeEscalated),
      Object.entries(labels).map(([k, n]) => `${k} (${n})`).join(', ') || '—'];
    lines.push('| ' + cells.join(' | ') + ' |');
  }
  lines.push('', 'Theo mục 5.5, chỉ cân nhắc bật router mặc định khi số câu đạt giảm tối đa một câu so với off và tỷ lệ sai số tiền không tăng.', '');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output + '.json', JSON.stringify(data, null, 2) + '\n');
  fs.writeFileSync(output + '.md', lines.join('\n'));
}

async function main() {
  const args = process.argv.slice(2);
  const opts = options(args);
  const data = { startedAt: new Date().toISOString(), args, options: opts, results: {} };
  const available = fs.existsSync(path.join(__dirname, '../chat/shared/router.js'));
  for (const mode of opts.modes) {
    const status = mode !== 'off' && !available ? 'router unavailable' : 'Chưa chạy';
    data.results[mode] = { status, runs: [] };
    if (status === 'router unavailable') console.log(`${mode}: ${status}`);
  }
  const runnable = opts.modes.filter(m => data.results[m].status === 'Chưa chạy');
  if (!runnable.length) {
    data.status = 'Không có chế độ khả dụng.';
    writeReport(data);
    process.exitCode = 1;
    return;
  }
  try {
    const names = new Set([config.chatModel, ...(runnable.includes('full') ? Object.values(models) : [])]);
    for (const model of names) {
      try {
        await modelFor(model).invoke('ping');
      } catch (e) {
        const reason = isQuotaExhausted(e) ? 'Tài khoản OpenAI hết credit (out of credits).' : e.message.split('\n')[0];
        throw Error(`Preflight ${model}: ${reason} Chưa chạy câu hỏi nào.`);
      }
    }
    await mongoose.connect(process.env.MONGODB_URI, { autoCreate: false, autoIndex: false });
    const cases = (await loadCases()).filter(c => !opts.only.length || opts.only.includes(c.id));
    if (opts.only.some(id => !cases.some(c => c.id === id))) throw Error('Số câu trong --only nằm ngoài bộ kiểm thử.');
    setModelFactoryForTest(modelFor);
    for (const mode of runnable) {
      config.routerMode = mode;
      const result = data.results[mode];
      for (const c of cases) {
        for (let i = 1; i <= opts.repeat; i++) result.runs.push(await runOne(c, i));
      }
      result.status = 'Đã chạy';
      console.log(`${mode}: ${result.runs.length} lượt`);
    }
    data.status = 'Đã chạy các chế độ khả dụng.';
  } catch (e) {
    data.status = e.message;
    throw e;
  } finally {
    await mongoose.disconnect();
    writeReport(data);
  }
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });

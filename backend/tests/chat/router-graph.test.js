/**
 * Bo dinh tuyen gan vao graph chatbot (CHAT_ROUTER=off|tools|full).
 * Khong goi OpenAI, khong can DB: model kich ban + router gia.
 *
 *   node tests/chat/router-graph.test.js      (hoac: npm run test:chat)
 */
const assert = require('assert');
const { AIMessage, HumanMessage } = require('@langchain/core/messages');
const config = require('../../chat/shared/configuration');
const { graph, setModelFactoryForTest, setRouterForTest, setModelsForTest } = require('../../chat/retrieval_graph/graph');
const { TOOLS } = require('../../chat/shared/tools');

const ALL = TOOLS.map(t => t.name).sort();

/**
 * Model kich ban: moi lan agent goi model, ghi lai ten model + cong cu duoc bind,
 * roi tra buoc tiep theo cua kich ban.
 */
function scripted(steps) {
  const calls = [];
  let i = 0;
  const make = (name, tools) => ({
    bindTools: (specs) => make(name, specs.map(s => s.name).sort()),
    invoke: async () => {
      calls.push({ model: name, tools });
      return steps[Math.min(i++, steps.length - 1)]();
    }
  });
  return { calls, factory: (name) => make(name, null) };
}

/** Router gia: tra ket qua dinh san, ghi lai tham so duoc goi. */
function fakeRouter(result) {
  const seen = [];
  return { seen, route: (text, opts) => { seen.push({ text, ...opts }); return typeof result === 'function' ? result(text) : result; } };
}

const ask = (messages) => graph.invoke({ messages, userId: null }, { recursionLimit: 20 });
const say = (t) => () => new AIMessage(t);

const SITE = { label: 'site_help', confidence: 0.97, fallback: false, reason: 'routed', tools: ['site_help'], model: 'gpt-4o-mini' };

const cases = [
  ['off: luon du 12 cong cu + gpt-4o, khong goi router', async () => {
    config.routerMode = 'off';
    const r = fakeRouter(SITE);
    const m = scripted([say('Go to Profile > Wallet.')]);
    setRouterForTest(r); setModelFactoryForTest(m.factory);
    await ask([new HumanMessage('how to add money to my wallet')]);
    assert.strictEqual(r.seen.length, 0);
    assert.deepStrictEqual(m.calls[0], { model: config.chatModel, tools: ALL });
  }],

  ['tools: chi bind cong cu cua nhom, van gpt-4o', async () => {
    config.routerMode = 'tools';
    const m = scripted([say('Go to Profile > Wallet.')]);
    setRouterForTest(fakeRouter(SITE)); setModelFactoryForTest(m.factory);
    await ask([new HumanMessage('how to add money to my wallet')]);
    assert.deepStrictEqual(m.calls[0], { model: config.chatModel, tools: ['site_help'] });
  }],

  ['full: model lay theo nhom', async () => {
    config.routerMode = 'full';
    const m = scripted([say('Go to Profile > Wallet.')]);
    setRouterForTest(fakeRouter(SITE)); setModelFactoryForTest(m.factory);
    const state = await ask([new HumanMessage('how to add money to my wallet')]);
    assert.deepStrictEqual(m.calls[0], { model: 'gpt-4o-mini', tools: ['site_help'] });
    assert.strictEqual(state.route.label, 'site_help');
  }],

  ['verify retry escalates: lan viet lai co du 12 cong cu + gpt-4o', async () => {
    config.routerMode = 'full';
    const chit = { label: 'chitchat', confidence: 0.9, fallback: false, reason: 'routed', tools: ['site_help'], model: 'gpt-4o-mini' };
    const m = scripted([say('Sure, it costs $1,234.'), say('Let me check the exact price for you.')]);
    setRouterForTest(fakeRouter(chit)); setModelFactoryForTest(m.factory);
    const state = await ask([new HumanMessage('is it expensive')]);
    assert.strictEqual(m.calls.length, 2);
    assert.deepStrictEqual(m.calls[0], { model: 'gpt-4o-mini', tools: ['site_help'] });
    assert.deepStrictEqual(m.calls[1], { model: config.chatModel, tools: ALL });
    assert.strictEqual(state.routeEscalated, true);
  }],

  ['missing model -> off: router fallback hoac nem loi -> 12 cong cu + gpt-4o', async () => {
    config.routerMode = 'full';
    const m1 = scripted([say('Hello!')]);
    setRouterForTest(fakeRouter({ label: null, confidence: 0, fallback: true, reason: 'model unavailable', tools: null, model: null }));
    setModelFactoryForTest(m1.factory);
    await ask([new HumanMessage('hi')]);
    assert.deepStrictEqual(m1.calls[0], { model: config.chatModel, tools: ALL });

    const m2 = scripted([say('Hello!')]);
    setRouterForTest({ route: () => { throw new Error('boom'); } });
    setModelFactoryForTest(m2.factory);
    const state = await ask([new HumanMessage('hi')]);
    assert.deepStrictEqual(m2.calls[0], { model: config.chatModel, tools: ALL });
    assert.strictEqual(state.route, null);
  }],

  ['hasHistory: cau thu 2 cua cuoc chat duoc bao la co lich su', async () => {
    config.routerMode = 'tools';
    const r = fakeRouter(SITE);
    setRouterForTest(r); setModelFactoryForTest(scripted([say('ok')]).factory);
    await ask([new HumanMessage('hi')]);
    await ask([new HumanMessage('hi'), new AIMessage('Hello!'), new HumanMessage('adjust for me pls')]);
    assert.deepStrictEqual(r.seen.map(s => s.hasHistory), [false, true]);
    assert.strictEqual(r.seen[1].text, 'adjust for me pls');
  }],

  ['het luot cong cu: model khong bind cong cu (nhu cu)', async () => {
    config.routerMode = 'tools';
    const call = () => new AIMessage({ content: '', tool_calls: [{ id: `c${Math.random()}`, name: 'site_help', args: { topic: 'wallet' } }] });
    const m = scripted([call, call, call, call, call, say('Here is how.')]);
    setRouterForTest(fakeRouter(SITE)); setModelFactoryForTest(m.factory);
    await ask([new HumanMessage('how to add money to my wallet')]);
    assert.strictEqual(m.calls[m.calls.length - 1].tools, null);
  }]
];

(async () => {
  // Khong de override cu (setModelsForTest) che mat factory
  setModelsForTest(null);
  const saved = config.routerMode;
  let pass = 0;
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`); }
  }
  config.routerMode = saved;
  console.log(`\nrouter-graph: ${pass === cases.length ? 'all passed' : `${pass}/${cases.length} passed`}`);
  process.exit(pass === cases.length ? 0 : 1);
})();

/**
 * Chon nha cung cap LLM (CHAT_PROVIDER=openai|gemini). Khong goi API, khong can DB.
 *
 *   node tests/chat/provider.test.js      (hoac: npm run test:chat)
 */
const assert = require('assert');

/**
 * Chay fn(config) voi bien moi truong cho truoc. Giu nguyen env trong luc kiem tra
 * vi hasApiKey()/llmOptions() doc env luc goi (khong phu thuoc thu tu nap .env).
 */
function withEnv(env, fn) {
  const keys = ['CHAT_PROVIDER', 'CHAT_MODEL', 'CHAT_MINI_MODEL', 'CHAT_MEMORY_MODEL', 'OPENAI_API_KEY', 'GEMINI_API_KEY'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  keys.forEach(k => delete process.env[k]);
  Object.assign(process.env, env);
  const p = require.resolve('../../chat/shared/configuration');
  delete require.cache[p];
  try {
    return fn(require(p));
  } finally {
    keys.forEach(k => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
    delete require.cache[p];
  }
}

const cases = [
  ['mac dinh openai: gpt-4o, embedding bat khi co key, khong doi baseURL', () => {
    withEnv({ OPENAI_API_KEY: 'sk-test' }, (c) => {
    assert.strictEqual(c.provider, 'openai');
    assert.strictEqual(c.chatModel, 'gpt-4o');
    assert.strictEqual(c.hasApiKey(), true);
    assert.strictEqual(c.embeddingsEnabled(), true);
    assert.deepStrictEqual(c.llmOptions(), { apiKey: 'sk-test' });
    assert.strictEqual(c.resolveModel('gpt-4o-mini'), 'gpt-4o-mini');
  })}],

  ['gemini: key rieng, baseURL Gemini, model flash-lite, tat embedding', () => {
    withEnv({ CHAT_PROVIDER: 'gemini', GEMINI_API_KEY: 'g-test', OPENAI_API_KEY: 'sk-test' }, (c) => {
    assert.strictEqual(c.provider, 'gemini');
    assert.strictEqual(c.chatModel, 'gemini-flash-lite-latest');
    assert.strictEqual(c.hasApiKey(), true);
    assert.strictEqual(c.embeddingsEnabled(), false);
    const o = c.llmOptions();
    assert.strictEqual(o.apiKey, 'g-test');
    assert.match(o.configuration.baseURL, /generativelanguage\.googleapis\.com\/v1beta\/openai\/$/);
  })}],

  ['gemini: ten model OpenAI trong labels.json duoc anh xa sang Gemini', () => {
    withEnv({ CHAT_PROVIDER: 'gemini', GEMINI_API_KEY: 'g', CHAT_MINI_MODEL: 'gemini-mini-x' }, (c) => {
    assert.strictEqual(c.resolveModel('gpt-4o'), 'gemini-flash-lite-latest');
    assert.strictEqual(c.resolveModel('gpt-4o-mini'), 'gemini-mini-x');
    assert.strictEqual(c.resolveModel(c.chatModel), 'gemini-flash-lite-latest');
  })}],

  ['gemini khong co GEMINI_API_KEY -> chua cau hinh (du co OPENAI_API_KEY)', () => {
    withEnv({ CHAT_PROVIDER: 'gemini', OPENAI_API_KEY: 'sk-test' }, (c) => {
    assert.strictEqual(c.hasApiKey(), false);
  })}],

  ['gemini: fetch tu chen thought_signature cho tool_calls trong lich su (Gemini 3 bat buoc)', async () => {
    const sent = [];
    const realFetch = global.fetch;
    global.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true }; };
    try {
      await withEnv({ CHAT_PROVIDER: 'gemini', GEMINI_API_KEY: 'g' }, async (c) => {
        const body = { messages: [
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
          { role: 'assistant', content: null, tool_calls: [{ id: '2', type: 'function', function: { name: 'y', arguments: '{}' }, extra_content: { google: { thought_signature: 'real' } } }] }
        ] };
        await c.llmOptions().configuration.fetch('https://x/v1beta/openai/chat/completions', { method: 'POST', body: JSON.stringify(body) });
      });
      const tcs = sent[0].messages.flatMap(m => m.tool_calls || []);
      assert.strictEqual(tcs[0].extra_content.google.thought_signature, 'skip_thought_signature_validator');
      assert.strictEqual(tcs[1].extra_content.google.thought_signature, 'real'); // chu ky that giu nguyen
    } finally { global.fetch = realFetch; }
  }],

  ['gia tri CHAT_PROVIDER la -> openai', () => {
    withEnv({ CHAT_PROVIDER: 'claude' }, (c) => assert.strictEqual(c.provider, 'openai'));
  }]
];

(async () => {
  let pass = 0;
  for (const [name, fn] of cases) {
    try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n    ${e.message.split('\n')[0]}`); }
  }
  console.log(`\nprovider: ${pass === cases.length ? 'all passed' : `${pass}/${cases.length} passed`}`);
  process.exitCode = pass === cases.length ? 0 : 1;
})();

// Cau hinh chatbot (tuong ung src/shared/configuration.ts cua repo mau
// ai-pdf-chatbot-langchain). Doi model chi can doi bien moi truong.

// Nha cung cap LLM (CHAT_PROVIDER):
//   openai = mac dinh, dung luc demo / do so lieu (OPENAI_API_KEY)
//   gemini = Google AI Studio mien phi qua endpoint tuong thich OpenAI
//            (GEMINI_API_KEY) - chi de thu nghiem hang ngay. Khong tao embedding
//            vi kho vector hien la 1536 chieu cua OpenAI -> RAG tim theo tu khoa.
const PROVIDERS = {
  openai: { keyEnv: 'OPENAI_API_KEY', baseURL: null, chat: 'gpt-4o', mini: 'gpt-4o-mini', embeddings: true },
  gemini: {
    keyEnv: 'GEMINI_API_KEY',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    // flash-lite: goi cong cu dung va nhanh (~1s); flash thuong hay qua tai (503) o goi mien phi
    chat: 'gemini-flash-lite-latest',
    mini: 'gemini-flash-lite-latest',
    embeddings: false
  }
};
// Gemini 3 bat buoc gui lai thought_signature kem moi tool_call trong lich su, ma
// LangChain (endpoint kieu OpenAI) lam mat truong extra_content nay -> loi 400.
// Gia tri dac biet duoi day duoc Gemini chap nhan de bo qua kiem tra (da thu:
// 200 OK). Danh doi: model khong nho chuoi suy nghi cua luot truoc - chap nhan
// duoc vi Gemini chi dung de thu nghiem; demo / do so lieu dung OpenAI.
const SKIP_THOUGHT_SIGNATURE = 'skip_thought_signature_validator';
function geminiFetch(url, init) {
  if (init && typeof init.body === 'string' && /chat\/completions/.test(String(url))) {
    try {
      const body = JSON.parse(init.body);
      let changed = false;
      for (const m of body.messages || []) {
        if (m.role !== 'assistant' || !Array.isArray(m.tool_calls)) continue;
        for (const tc of m.tool_calls) {
          if (tc.extra_content?.google?.thought_signature) continue; // chu ky that: giu nguyen
          tc.extra_content = { ...tc.extra_content, google: { ...tc.extra_content?.google, thought_signature: SKIP_THOUGHT_SIGNATURE } };
          changed = true;
        }
      }
      if (changed) init = { ...init, body: JSON.stringify(body) };
    } catch { /* khong phai JSON -> gui nguyen */ }
  }
  return fetch(url, init);
}
PROVIDERS.gemini.fetch = geminiFetch;

const provider = PROVIDERS[process.env.CHAT_PROVIDER] ? process.env.CHAT_PROVIDER : 'openai';
const P = PROVIDERS[provider];
const chatModel = process.env.CHAT_MODEL || P.chat;
const miniModel = process.env.CHAT_MINI_MODEL || P.mini;

module.exports = {
  provider,
  // Model tra loi: gpt-4o goi cong cu va viet tieng Viet tot nhat; doi sang
  // gpt-4o-mini (CHAT_MODEL=gpt-4o-mini) neu muon re hon ~15 lan.
  chatModel,
  // Bo dinh tuyen ML (chat/shared/router.js, mo hinh o ml/router/model.json):
  //   off   = nhu truoc (12 cong cu + chatModel)
  //   tools = chi gui cong cu cua nhom cau hoi, van chatModel
  //   full  = them chon model theo nhom (ml/router/labels.json "models")
  // Mac dinh tools: van chatModel, chi bot cong cu khi router du tu tin (do tin
  // cay thap -> tu quay ve du 12 cong cu). Dat CHAT_ROUTER=off de tat han.
  routerMode: ['off', 'tools', 'full'].includes(process.env.CHAT_ROUTER) ? process.env.CHAT_ROUTER : 'tools',
  embeddingModel: process.env.CHAT_EMBEDDING_MODEL || 'text-embedding-3-small',
  // Model re cho viec phu (trich so thich dai han - chat/shared/memory.js)
  memoryModel: process.env.CHAT_MEMORY_MODEL || miniModel,
  // Do ben (retryPolicy / TimeoutPolicy cua LangGraph - retrieval_graph/graph.js)
  // (doc tu env de bo test chay nhanh: tests/chat/reliability.test.js)
  llmIdleTimeoutMs: Number(process.env.CHAT_LLM_IDLE_TIMEOUT_MS) || 20000, // model im lang qua 20s -> huy, thu lai
  llmRunTimeoutMs: Number(process.env.CHAT_LLM_RUN_TIMEOUT_MS) || 60000,   // tran cung moi lan goi model
  llmMaxAttempts: Number(process.env.CHAT_LLM_MAX_ATTEMPTS) || 3,         // 1 lan + 2 lan thu lai (chi loi tam thoi)
  toolsTimeoutMs: 30000,     // ca buoc chay cong cu
  requestDeadlineMs: Number(process.env.CHAT_REQUEST_DEADLINE_MS) || 90000, // ca cau tra loi (route)
  embeddingDims: 1536,
  // Atlas Vector Search index tren collection chat_chunks (xem scripts/build-chat-index.js)
  vectorIndex: process.env.CHAT_VECTOR_INDEX || 'chat_chunks_vector',
  maxToolRounds: 5,        // so vong agent <-> cong cu toi da cho 1 cau hoi
  historyTurns: 10,        // so tin nhan gan nhat gui kem
  maxMessageChars: 1000,
  chunkChars: 900,
  hasApiKey: () => !!process.env[P.keyEnv],
  /** Co tao embedding (RAG vector) khong: chi OpenAI, va phai co key. */
  embeddingsEnabled: () => P.embeddings && !!process.env[P.keyEnv],
  /** Tham so ket noi cho ChatOpenAI / OpenAIEmbeddings cua nha cung cap dang chon. */
  llmOptions: () => ({
    apiKey: process.env[P.keyEnv],
    ...(P.baseURL ? { configuration: { baseURL: P.baseURL, ...(P.fetch ? { fetch: P.fetch } : {}) } } : {})
  }),
  /** Ten model OpenAI (labels.json "models", eval) -> model tuong ung cua nha cung cap. */
  resolveModel: (name) => (provider === 'openai' ? name : name === 'gpt-4o-mini' ? miniModel : chatModel)
};

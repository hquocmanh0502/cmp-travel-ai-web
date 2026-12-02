// backend/ml/router/dump_prompt.js
//
// In JSON: prompt he thong + spec OpenAI cua tung cong cu (dung nhu graph gui
// cho model), va quyet dinh cua router that cho cac cau doc tu stdin.
// Dung boi count_tokens.py de dem token ma khong goi OpenAI.
//
//   echo '[{"text":"...","hasHistory":false}]' | node backend/ml/router/dump_prompt.js

const { tool } = require('@langchain/core/tools');
const { convertToOpenAITool } = require('@langchain/core/utils/function_calling');
const { TOOLS } = require('../../chat/shared/tools');
const { systemPrompt } = require('../../chat/retrieval_graph/prompts');
const router = require('../../chat/shared/router');

let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const rows = input.trim() ? JSON.parse(input) : [];
  const out = {
    // Luot cua khach chua dang nhap, hoi tieng Viet, khong bo nho, khong trang
    systemPrompt: systemPrompt({ today: '2026-12-02', signedIn: false, language: 'Vietnamese', memories: [], page: null, pageTour: null }),
    tools: TOOLS.map(t => ({
      name: t.name,
      spec: convertToOpenAITool(tool(async () => '', { name: t.name, description: t.description, schema: t.schema }))
    })),
    routes: rows.map(r => router.route(r.text, { hasHistory: !!r.hasHistory }))
  };
  process.stdout.write(JSON.stringify(out));
});

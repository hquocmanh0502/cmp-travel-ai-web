# Bộ định tuyến ML cho chatbot — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mô hình phân loại ý định tự huấn luyện, chạy trong Node, chọn bộ công cụ (và sau này model) cho mỗi câu hỏi của chatbot, có đường lui an toàn và báo cáo đánh giá.

**Architecture:** Dữ liệu jsonl → `train.py` (scikit-learn, 3 mô hình, chọn tốt nhất) → `model.json` → `router.js` suy luận bằng JS thuần → `graph.js` dùng kết quả để bind tập con công cụ / chọn model, theo công tắc `CHAT_ROUTER`.

**Tech Stack:** Python 3.12 + scikit-learn 1.7 + tiktoken (huấn luyện, đếm token), Node/Express + LangGraph.js (chạy), không thêm package npm.

**Spec:** `docs/superpowers/specs/2026-12-02-chat-router-design.md`

**Người làm:** Claude (trưởng nhóm) và Codex (gọi qua `d:/Projects/cmp-codex/codex-task.sh`, worktree + nhánh `codex/<tên>`). Mỗi task có **người làm** và **người duyệt chéo**; task chỉ được gộp vào `master` sau khi người duyệt chạy test và đồng ý.

## Global Constraints

- DB Atlas dùng chung: **chỉ đọc**. Không bao giờ dùng cổng 3000; thử nghiệm dùng `PORT=3001`.
- Không thêm package npm, không chạy `npm install`. Python chỉ dùng scikit-learn, numpy, tiktoken (đã cài).
- 12 nhãn, đúng tên: `search_tours, tour_info, departures, price, plan_trip, refund, my_bookings, travel_knowledge, hotel_guide, site_help, blog, chitchat`. Nhãn thêm chỉ cho tập kiểm tra thật: `context` (câu tiếp nối).
- Công tắc `CHAT_ROUTER=off|tools|full`, **mặc định `off`**.
- Trước khi có số liệu đầu cuối, mọi nhóm dùng `gpt-4o`.
- Báo cáo ghi rõ tập huấn luyện do LLM sinh; tách số liệu trên tập sinh / tập thật / tập viết tay.
- Comment trong `.js`: tiếng Việt không dấu (như code hiện có). Báo cáo `.md`: tiếng Việt có dấu.

## Review Focus

1. Tiếng Việt không dấu / viết tắt ("gia tour kyoto bn", "huy tour dc hoan ko") phải ra cùng nhãn với bản có dấu → test ở Task 3 (`no-diacritics parity`).
2. Câu tiếp nối trong hội thoại ("vậy 3 người thì sao?", "adjust for me pls") → luôn đi đường lui, kể cả khi mô hình tự tin → test ở Task 3 (`follow-up -> fallback`).
3. Câu hai ý ("giá tour Kyoto và nên ăn gì ở đó") không được chỉ nhận bộ công cụ của một ý → test ở Task 3 (`multi-intent -> union or fallback`).
4. Đầu vào lạ: rỗng, chỉ "?", chỉ emoji, chỉ tên tour ("Maldives"), 1.000 ký tự → không ném lỗi, trả `fallback: true` hoặc nhãn hợp lệ → test ở Task 3 (`odd inputs`).
5. Router đoán `chitchat` nhưng câu thực ra cần giá → GPT trả số không nguồn → `verify` bắt → lần viết lại phải có đủ 12 công cụ + gpt-4o → test ở Task 4 (`verify retry escalates`). Kèm: `model.json` thiếu hoặc hỏng thì router tự tắt, chatbot chạy như cũ → test ở Task 4 (`missing model -> off`).

---

### Task 1: Nhãn, cấu hình, dữ liệu huấn luyện và kiểm tra

**Người làm:** Claude · **Duyệt chéo:** Codex (kiểm tra nhãn, xem Task 5)

**Files:**
- Create: `backend/ml/router/labels.json`
- Create: `backend/ml/router/data/train.jsonl`, `test_real.jsonl`, `test_handwritten.jsonl`
- Create: `backend/ml/router/data/README.md` (nguồn từng tập, cách gán nhãn)

**Interfaces:**
- Produces `labels.json`:
  `{ "labels": [12 nhãn], "tools": { "<label>": ["tool", ...] }, "models": { "<label>": "gpt-4o" } }`, bảng công cụ đúng mục 5.1 của spec.
- Produces mỗi dòng jsonl: `{"text": string, "label": string, "lang": "vi"|"en", "source": "llm"|"real"|"eval-live"|"eval-verify"}`.

- [ ] **Step 1:** Viết `labels.json` và 5 câu mẫu mỗi nhãn vào `train.jsonl`. Commit lên `master` (để Codex bắt đầu Task 2 song song).
- [ ] **Step 2:** Viết đủ `train.jsonl`: 60 câu mỗi nhãn (720 câu), 50% `vi` (trong đó khoảng một nửa không dấu hoặc viết tắt), 50% `en`. Có câu sai chính tả, câu ghép, tên tour thật và tên không có trong DB.
- [ ] **Step 3:** `test_real.jsonl`: 32 câu từ collection `chatconversations` (chỉ đọc), gán nhãn tay; câu tiếp nối gán `context`.
- [ ] **Step 4:** `test_handwritten.jsonl`: câu hỏi trong `tests/chat/eval-live.test.js` và `scripts/eval-chat-verify.js` (bỏ câu cần ngữ cảnh trang). Nhãn suy từ công cụ mà bộ eval yêu cầu.
- [ ] **Step 5:** Chạy kiểm tra: mọi nhãn thuộc danh sách, không câu kiểm tra nào trùng (sau khi bỏ dấu, viết thường) với câu huấn luyện. Lệnh: `python backend/ml/router/check_data.py` (script nhỏ, viết trong task này). Kỳ vọng: `OK`.
- [ ] **Step 6:** Commit.

### Task 2: `train.py` — huấn luyện, so sánh, xuất mô hình

**Người làm:** Codex (nhánh `codex/router-train`) · **Duyệt chéo:** Claude

**Files:**
- Create: `backend/ml/router/train.py`, `backend/ml/router/rules.json` (từ khoá cho baseline)
- Create (sinh ra): `backend/ml/router/model.json`, `backend/ml/router/predictions.json`, `backend/reports/chat-router-eval.md` (phần 1: phân loại)
- Test: `backend/ml/router/test_train.py` (unittest)

**Interfaces:**
- Consumes: `labels.json`, ba file jsonl (Task 1).
- Produces `model.json`:
  ```
  { "version": 1, "trainedAt": ISO, "kind": "softmax" | "ovr_sigmoid",
    "labels": [...], "preprocess": { "lowercase": true, "stripAccents": "unicode" },
    "features": [ { "analyzer": "char_wb" | "word", "ngram": [min, max],
                    "vocab": { term: index }, "idf": [..], "sublinearTf": bool } ],
    "coef": [[...]], "intercept": [...], "sigmoid": [[a, b], ...] | null,
    "threshold": number, "secondThreshold": number,
    "metrics": { ... } }
  ```
  Đặc trưng của các khối `features` được nối theo thứ tự, mỗi khối chuẩn hoá L2 riêng như `TfidfVectorizer(norm="l2")`.
- Produces `predictions.json`: `[{ "text", "probs": { label: p } }]` cho mọi câu của 2 tập kiểm tra (dùng cho test khớp JS ở Task 3).

- [ ] **Step 1:** Viết test `test_train.py`: (a) `load_data()` từ chối nhãn lạ; (b) mô hình xuất ra, khi đọc lại bằng hàm suy luận numpy thuần trong test, cho xác suất khớp `predict_proba` của sklearn trong sai số 1e-6 trên 20 câu; (c) `threshold` nằm trong (0, 1).
- [ ] **Step 2:** Chạy `python -m unittest backend/ml/router/test_train.py`, kỳ vọng FAIL.
- [ ] **Step 3:** Viết `train.py`: baseline luật (đọc `rules.json`), `TfidfVectorizer(analyzer="char_wb", ngram_range=(2,5), sublinear_tf=True, strip_accents="unicode")` + `LogisticRegression(multinomial)`, và word + char + `LinearSVC` có hiệu chỉnh sigmoid. Chọn tham số bằng 5-fold stratified CV **chỉ trên `train.jsonl`**. Chọn `threshold` trên dự đoán out-of-fold sao cho độ chính xác của phần được định tuyến ≥ 0.95; `secondThreshold` = 0.25.
- [ ] **Step 4:** Báo cáo cho từng mô hình trên 3 tập (out-of-fold / thật trừ nhãn `context` / viết tay): accuracy, macro-F1, ma trận nhầm lẫn của mô hình tốt nhất, đường độ phủ theo ngưỡng 0.3–0.9. Ghi `backend/reports/chat-router-eval.md` theo kiểu `backend/reports/smart-tour-eval.md`.
- [ ] **Step 5:** Chạy test, kỳ vọng PASS. Chạy `python backend/ml/router/train.py`, dán bảng kết quả vào tin nhắn cuối.
- [ ] **Step 6:** Commit trên nhánh.

### Task 3: `router.js` — suy luận trong Node

**Người làm:** Codex (cùng nhánh `codex/router-train`, sau Task 2) · **Duyệt chéo:** Claude

**Files:**
- Create: `backend/chat/shared/router.js`
- Test: `backend/tests/chat/router.test.js` (kiểu `tests/chat/page.test.js`: assert + in ✓/✗)

**Interfaces:**
- Consumes: `model.json`, `labels.json`, `predictions.json`.
- Produces:
  - `classify(text: string) -> { label: string, confidence: number, probs: Record<string, number> } | null`. Trả `null` khi model không nạp được.
  - `route(text: string, { hasHistory: boolean }) -> { label, confidence, fallback: boolean, reason: string, tools: string[] | null, model: string | null }`. `fallback: true` ⇒ `tools: null, model: null` (nghĩa là đủ 12 công cụ + model mặc định).
  - `isFollowUp(text: string, hasHistory: boolean) -> boolean`.
  - `loadModel(path?: string)` (cho test nạp file hỏng).

- [ ] **Step 1:** Viết test:
  - `JS matches Python`: mọi câu trong `predictions.json`, mỗi xác suất lệch ≤ 1e-6.
  - `no-diacritics parity`: "giá tour kyoto bao nhiêu" và "gia tour kyoto bao nhieu" cùng nhãn; "huỷ tour được hoàn bao nhiêu" và "huy tour dc hoan bn" cùng nhãn.
  - `follow-up -> fallback`: `route("vậy 3 người thì sao?", {hasHistory:true}).fallback === true`; `route("adjust for me pls", {hasHistory:true}).fallback === true`; câu "adjust for me pls" với `hasHistory:false` không bị coi là tiếp nối.
  - `multi-intent -> union or fallback`: `route("giá tour Kyoto 2 người và nên ăn gì ở đó", {hasHistory:false})` có `fallback === true`, hoặc `tools` chứa cả `quote_price` lẫn `search_knowledge`.
  - `odd inputs`: `""`, `"?"`, `"🙂🙂"`, `"Maldives"`, chuỗi 1.000 ký tự → không ném lỗi; kết quả hoặc `fallback: true`, hoặc `label` thuộc 12 nhãn.
  - `missing model`: `loadModel("không-tồn-tại.json")` rồi `classify("hi") === null`, `route(...).fallback === true` với `reason === "model unavailable"`.
- [ ] **Step 2:** Chạy `node tests/chat/router.test.js`, kỳ vọng FAIL.
- [ ] **Step 3:** Viết `router.js`. Tiền xử lý giống sklearn: viết thường, `strip_accents="unicode"` = NFKD rồi bỏ ký tự kết hợp (lưu ý: `đ` không bị đổi, giống sklearn), tách token cho `word` theo `(?u)\b\w\w+\b`, `char_wb` đệm mỗi từ bằng khoảng trắng hai đầu. Luật quyết định: tiếp nối → fallback; `confidence < threshold` → fallback; nhãn thứ hai có xác suất ≥ `secondThreshold` → hợp hai bộ công cụ; còn lại → bộ công cụ của nhãn.
- [ ] **Step 4:** Chạy test, kỳ vọng PASS; chạy thêm `npm run test:chat` (không được hỏng gì).
- [ ] **Step 5:** Commit trên nhánh.

### Task 4: Gắn router vào chatbot

**Người làm:** Claude (trên `master`, sau khi gộp Task 2–3) · **Duyệt chéo:** Codex (`codex exec review`, xem Task 5)

**Files:**
- Modify: `backend/chat/retrieval_graph/graph.js` (`getModels`, `agent`, `verify`, exports)
- Modify: `backend/chat/retrieval_graph/state.js` (thêm `route`, `routeEscalated`; reset mỗi lượt trong `TURN_RESET`)
- Modify: `backend/chat/shared/configuration.js` (`routerMode: process.env.CHAT_ROUTER || 'off'`, `miniModel: 'gpt-4o-mini'`)
- Modify: `backend/routes/chatbot.js` (lưu `route` vào tin nhắn bot trong log)
- Test: `backend/tests/chat/router-graph.test.js`; giữ `tests/chat/reliability.test.js` xanh

**Interfaces:**
- Consumes: `route()` (Task 3), `labels.json`.
- Produces: `setModelFactoryForTest(fn: (modelName: string) => BaseChatModel)`. Giữ `setModelsForTest({withTools, plain})` cũ cho test và script hiện có. State `route: {label, confidence, fallback, reason, tools, model} | null`.

- [ ] **Step 1:** Viết test với model kịch bản ghi lại tên công cụ được `bindTools` và tên model được tạo:
  - `off`: luôn đủ 12 công cụ, model `gpt-4o`.
  - `tools`: câu "how to add money to my wallet" → chỉ `site_help`, model `gpt-4o`.
  - `full`: model lấy từ `labels.json.models[label]`.
  - `verify retry escalates`: model kịch bản lần 1 trả "$1,234" không có công cụ → lần viết lại phải được bind đủ 12 công cụ và dùng `gpt-4o`.
  - `missing model -> off`: router không nạp được → hành vi y hệt `off`.
- [ ] **Step 2:** Chạy, kỳ vọng FAIL.
- [ ] **Step 3:** Cài đặt. Node `loadContext` tính `route` từ tin nhắn mới nhất của khách (`hasHistory` = đã có lượt trước). `agent` bind `TOOL_SPECS` lọc theo `route.tools` khi `routerMode !== 'off'` và `!route.fallback && !routeEscalated`. `verify` khi yêu cầu viết lại thì đặt `routeEscalated: true`. Hết `maxToolRounds` vẫn dùng model không công cụ như cũ.
- [ ] **Step 4:** Chạy `node tests/chat/router-graph.test.js` và `npm run test:chat`, kỳ vọng PASS.
- [ ] **Step 5:** Commit.

### Task 5: Duyệt chéo phần của Claude + ước tính token

**Người làm:** Codex (nhánh `codex/router-review`) · **Duyệt chéo:** Claude

**Files:**
- Create: `backend/ml/router/dump_prompt.js` (in JSON: prompt hệ thống + spec từng công cụ, dùng `convertToOpenAITool` của `@langchain/core/utils/function_calling`)
- Create: `backend/ml/router/count_tokens.py` (`tiktoken.get_encoding("o200k_base")`)
- Create: `backend/ml/router/data/label-audit.md`
- Modify: `backend/reports/chat-router-eval.md` (thêm phần 2: token ước tính)

- [ ] **Step 1:** Kiểm tra nhãn: đọc toàn bộ 3 file jsonl, liệt kê câu Codex cho là gán nhãn sai hoặc mơ hồ (câu, nhãn hiện tại, nhãn đề xuất, lý do) vào `label-audit.md`. **Không sửa** file jsonl; Claude quyết định.
- [ ] **Step 2:** Review code Task 4: chạy `codex exec review` trên các commit của Task 4, ghi các phát hiện (mức độ, file:dòng, kịch bản lỗi) vào cuối `label-audit.md`, mục "Review Task 4".
- [ ] **Step 3:** Đếm token: với mỗi câu của 2 tập kiểm tra, token đầu vào của 1 lần gọi model = prompt hệ thống + spec công cụ (12 công cụ khi fallback, hoặc tập con của router). In tổng, trung bình, % tiết kiệm. Kỳ vọng: script chạy, in bảng.
- [ ] **Step 4:** Commit trên nhánh.

### Task 6: Bài đo đầu cuối 3 chế độ (cần credit OpenAI)

**Người làm:** Codex viết (nhánh `codex/router-e2e`), Claude chạy sau khi nạp credit · **Duyệt chéo:** Claude

**Files:**
- Create: `backend/scripts/eval-chat-router.js`
- Modify: `backend/reports/chat-router-eval.md` (phần 3: đầu cuối)

- [ ] **Step 1:** Script chạy bộ câu của `tests/chat/eval-live.test.js` và của `scripts/eval-chat-verify.js` (dùng lại `buildCases`, `judge` đã export) ở 3 chế độ `off`/`tools`/`full`, mỗi câu 2 lần. Đo: tỉ lệ đạt, tỉ lệ sai số tiền (trọng tài của `eval-chat-verify.js`), token thật (`usage_metadata`), chi phí, thời gian, tỉ lệ fallback. Có bước kiểm tra credit trước như `eval-chat-verify.js`.
- [ ] **Step 2:** Chạy thử `--only=1,2 --repeat=1`: khi hết credit, phải dừng ở bước kiểm tra trước với thông báo rõ ràng.
- [ ] **Step 3:** Commit trên nhánh.

### Task 7: Tài liệu bảo vệ

**Người làm:** Claude · **Duyệt chéo:** Codex (đọc đối chiếu với báo cáo)

**Files:**
- Modify: `HOI-DAP-BAO-VE.md` mục 7.1 (thay "257 review thật" bằng mô tả đúng; thêm mục ML: router, số liệu từ `chat-router-eval.md`), mục 5 (thêm câu hỏi "router hoạt động thế nào")
- Modify: `README_STARTUP.md` (lệnh huấn luyện, test, eval)

- [ ] **Step 1:** Viết, mọi con số lấy từ báo cáo đã sinh.
- [ ] **Step 2:** Commit.

## Thứ tự và song song

```
Claude: T1.step1 ─► T1 (đủ dữ liệu) ─────────► gộp T2+T3 ─► T4 ─────────────► T7
Codex:              T2 ─► T3 (nhánh codex/router-train) │      T5 (kiểm nhãn + review T4 + token)
                                                       └─ Codex: T6 (viết script e2e, chạy khi có credit)
```
Codex chạy Task 2 trên dữ liệu mẫu ngay sau T1.step1; khi Claude xong T1, chạy lại `train.py` trên dữ liệu đầy đủ trước khi gộp.

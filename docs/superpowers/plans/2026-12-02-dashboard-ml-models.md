# Hai mô hình ML cho dashboard: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- Mô hình cảm xúc theo khía cạnh cho đánh giá tour.
- Mô hình phân nhóm khách RFM + K-Means.
- API admin và hai trang dashboard cho hai mô hình trên.

**Architecture:**
- Python (scikit-learn) huấn luyện và xuất JSON. Node suy luận bằng mã TF-IDF dùng chung, có test đối chiếu kết quả Python/JS.
- Dashboard gọi các route `/api/admin/ml/*`.

**Tech Stack:** Python 3.12 + scikit-learn (đã có, dùng cho `ml/router`), Node/Express/Mongoose, React + Recharts + xlsx.

**Spec:** `docs/superpowers/specs/2026-12-02-dashboard-ml-models-design.md`

## Global Constraints

- **Không cài thêm gói npm hay pip. Không chạy trên cổng 3000; khi cần kiểm tra thì dùng 3001.**
- **Atlas:** route và script chỉ đọc. Ngoại lệ duy nhất là hook ghi `aiAnalysis` khi khách gửi đánh giá mới.
- **Ghi chú trong code:** tiếng Việt không dấu. Báo cáo: tiếng Việt có dấu. Giao diện dashboard: tiếng Anh.
- **Chuẩn hoá văn bản giống `chat/shared/router.js`:** lowercase, NFKD, bỏ dấu.
- **Khía cạnh:** `['guide', 'accommodation', 'transportation', 'food', 'activities', 'valueForMoney']`. Lấy từ `backend/scripts/seed-ml/reviews.js` `ASPECTS`.
- **Tập viết tay** không được dùng để chọn C hay chọn ngưỡng.

## Review Focus

1. **Đánh giá rỗng, chỉ có emoji, hoặc dài 1.000 ký tự:** `analyze` trả kết quả rỗng, không ném lỗi. Test nằm ở Task 2.
2. **`model.json` thiếu hoặc hỏng:** `analyze` và `assign` trả `null`. API trả 503 kèm thông báo "chưa huấn luyện". Hook gửi đánh giá không lỗi. Test nằm ở Task 2 và Task 3.
3. **Khách chỉ có booking hủy hoặc pending:** khách đó thuộc nhóm "Chưa đặt tour", không có giá trị NaN trong đặc trưng. Test nằm ở Task 3.
4. **Tour chưa có đánh giá nào:** không xuất hiện trong bảng nhiệt, và không chia cho 0. Test nằm ở Task 4 (hàm thuần tổng hợp).
5. **Dashboard khi API lỗi:** trang hiện thông báo lỗi, không trắng màn hình. Kiểm tra bằng build và gọi thử ở Task 5.

---

### Task 1: Huấn luyện mô hình A (Python)

**Files:**
- Create: `backend/ml/reviews/train.py`, `backend/ml/reviews/lexicon.json`, `backend/ml/reviews/test_train.py`
- Output: `backend/ml/reviews/model.json`, `backend/ml/reviews/predictions.json`, `backend/reports/review-aspects-eval.md`
- Modify: `backend/package.json` (thêm script `"train:reviews": "python ml/reviews/train.py"`)

**Interfaces:**
- Produces `model.json`:

  ```json
  { "version": 1, "trainedAt": "...", "aspects": [...],
    "preprocess": { "lowercase": true, "stripAccents": "unicode" },
    "features": [ { "analyzer", "ngram", "sublinearTf", "vocab", "idf" } ],
    "mention": { "<aspect>": { "coef": [...], "intercept": n, "threshold": n } },
    "polarity": { "<aspect>": { "labels": ["negative", "neutral", "positive"], "coef": [[...] x3], "intercept": [x3] } },
    "metrics": {...} }
  ```

  Khối `features` dùng đúng định dạng của `ml/router/model.json`.
- Produces `predictions.json`: `[{ text, mention: {aspect: prob}, polarity: {aspect: {label: prob}} }]` cho 81 câu viết tay và 40 câu huấn luyện.

- [ ] **Step 1: Viết test thất bại** `test_train.py` (unittest), kiểm tra:
  - `lexicon_predict("hdv nhiet tinh", lex)` trả `{"guide": "positive"}`;
  - `pair_f1([{"guide": "positive"}], [{"guide": "negative"}])` bằng 0;
  - `pair_f1` giữa một tập và chính nó bằng 1;
  - CV chia theo tour: không có tour nào xuất hiện ở cả train lẫn test trong cùng một fold (`tour_of(key)` = phần trước dấu `#`).
- [ ] **Step 2:** `python -m unittest backend/ml/reviews/test_train.py` → kết quả mong đợi: lỗi import.
- [ ] **Step 3: Cài đặt `train.py`.**
  - Đặc trưng: FeatureUnion gồm word (1, 2) và char_wb (2, 5), `strip_accents='unicode'`, `sublinear_tf=True`, `min_df=2`.
  - Chọn C trong {0.3, 1, 3, 10} theo F1 cặp trên 5-fold GroupKFold theo tour.
  - Ngưỡng nhắc tới của từng khía cạnh: chọn theo F1 trên dự đoán OOF.
  - Báo cáo có bảng so sánh baseline từ điển với mô hình trên CV và trên tập viết tay. Các chỉ số theo spec, kèm số mẫu, kèm mục "Giới hạn".
- [ ] **Step 4:** chạy test Python, rồi `cd backend && python ml/router/../reviews/train.py`. Kết quả mong đợi: test `OK`; báo cáo được ghi; mô hình hơn baseline ở F1 cặp trên tập viết tay (nếu không hơn thì vẫn ghi đúng sự thật trong báo cáo).
- [ ] **Step 5: Commit.**

### Task 2: Suy luận mô hình A trong Node (có test đối chiếu)

**Files:**
- Create: `backend/ml/shared/tfidf.js` (gồm `normalize`, `terms`, `vectorize(text, features) -> Map<globalIndex, weight>`, chuyển từ router.js; router.js giữ nguyên)
- Create: `backend/services/reviewAspects.js`
- Test: `backend/tests/ml-models.test.js` (thêm vào `test:chat`)

**Interfaces:**
- Produces:
  - `analyze(text) -> { aspects: { [aspect]: { polarity, confidence, mentionProb } } } | null` (`null` khi không có mô hình);
  - `loadModel(file?)`;
  - `toAspectScores(result) -> { [aspect]: 1 | 0 | -1 }` (ghi vào `aiAnalysis.aspectSentiments`).

- [ ] **Step 1: Viết test thất bại.**
  - Với từng câu trong `predictions.json`: `mentionProb` và xác suất cực khớp Python, sai số dưới 1e-6.
  - `analyze('')`, `analyze('😀😀')` và một câu 1.000 ký tự đều trả `{ aspects: {} }` hoặc chỉ gồm khía cạnh hợp lệ, không ném lỗi.
  - `loadModel('không-tồn-tại.json')` xong thì `analyze('x')` trả `null`.
  - `toAspectScores` ánh xạ positive → 1, neutral → 0, negative → −1.
- [ ] **Step 2:** chạy test, xác nhận thất bại vì thiếu module.
- [ ] **Step 3: Cài đặt.** Chỉ báo khía cạnh có `mentionProb ≥ threshold`. `confidence` = xác suất của nhãn cực được chọn.
- [ ] **Step 4:** chạy `node tests/ml-models.test.js` và `node tests/chat/router.test.js`. Kết quả mong đợi: cả hai đạt.
- [ ] **Step 5: Commit.**

### Task 3: Mô hình B (đặc trưng ở Node, huấn luyện bằng Python, gán nhóm ở Node)

**Files:**
- Create: `backend/services/customerSegments.js`, `backend/scripts/export-segment-features.js`, `backend/ml/segments/train.py`, `backend/ml/segments/test_train.py`
- Output: `backend/ml/segments/data/features.json`, `backend/ml/segments/model.json`, `backend/reports/customer-segments-eval.md`
- Modify: `backend/package.json` (thêm `"train:segments": "node scripts/export-segment-features.js && python ml/segments/train.py"`)
- Test: `backend/tests/ml-models.test.js`

**Interfaces:**
- `customerFeatures(bookings, now) -> { recencyDays, frequency, monetary, avgSpend, cancelRate } | null`.
  - `bookings` là booking của một khách: `{ bookingDate, totalAmount, paymentStatus, status }`.
  - Trả `null` khi khách không có booking `paid`.
- `assign(features) -> { cluster, name, action } | null`: dựa vào `model.json` (`scaler.mean`, `scaler.scale`, `centroids`, `names`, `actions`, `transform: 'log1p'` cho 4 đặc trưng đầu).
- `NO_BOOKING = { name: 'Chưa đặt tour', action: '...' }`.

- [ ] **Step 1: Viết test thất bại.**
  - `customerFeatures([])` và `customerFeatures([{ paymentStatus: 'refunded', ... }])` đều trả `null`.
  - Với 3 booking đã trả 1.000 / 2.000 / 3.000, cái gần nhất cách 10 ngày, thêm 1 booking bị hủy: kết quả `{ recencyDays: 10, frequency: 3, monetary: 6000, avgSpend: 2000, cancelRate: 0.25 }`.
  - Với mô hình giả 2 tâm cụm, `assign` chọn tâm gần nhất sau khi biến đổi log1p và chuẩn hoá.
  - Khi thiếu `model.json`, `assign` trả `null`.
- [ ] **Step 2:** chạy test, xác nhận thất bại.
- [ ] **Step 3: Cài đặt `customerSegments.js` và `export-segment-features.js`.** Script đọc mọi user có booking, ghi `[{ userId, ...features }]`; `now` = lúc chạy.
- [ ] **Step 4: Viết `test_train.py` trước, rồi cài `train.py`.**
  - Test `name_clusters` với các tâm cụm giả: tâm có M cao nhất và R thấp được tên "VIP trung thành"; tên không trùng nhau.
  - Test `rfm_rule_segments` trả nhãn cho mọi dòng.
  - `train.py` chạy k = 2..8 (`n_init=20`, `random_state=0`); chọn k có silhouette lớn nhất trong 4..7.
  - Báo cáo gồm: bảng silhouette theo k; với k đã chọn, so sánh K-Means với luật RFM (silhouette trong cùng không gian chuẩn hoá, ARI so với personas); bảng tâm cụm (đơn vị gốc) kèm tên và gợi ý hành động; mục "Giới hạn".
- [ ] **Step 5: Chạy kiểm tra.** Lệnh `cd backend && npm run train:segments`, rồi chạy test Python và `node tests/ml-models.test.js`. Kết quả mong đợi: tất cả đạt; báo cáo được ghi; `model.json` có từ 4 đến 7 tâm cụm.
- [ ] **Step 6: Commit.**

### Task 4: API admin

**Files:**
- Create: `backend/routes/admin-ml.js`, `backend/services/mlInsights.js` (hàm thuần tổng hợp)
- Modify: `backend/server.js` (thêm `app.use('/api/admin/ml', require('./routes/admin-ml'))` ngay sau dòng revenue; `requireAdmin` đã bao toàn bộ `/api/admin`), và `backend/routes/comments.js` (sau khi tạo comment, ghi `aiAnalysis.aspectSentiments` trong try/catch)
- Test: `backend/tests/ml-models.test.js`

**Interfaces:**
- `reviewInsights(comments, analyzeFn) -> { heatmap: [{ tourId, tourName, total, aspects: { [a]: { positive, neutral, negative, negativeShare } } }], topComplaints: [{ aspect, negative, share }], contradictions: [{ commentId, tourName, rating, aspect, polarity, confidence, text }] }`.
  - `comments` có dạng `{ _id, tourId, tourName, rating, text }`.
- `segmentSummary(users) -> { segments: [{ name, action, count, revenueShare, avg: { recencyDays, frequency, monetary } }], points: [{ userId, name, segment, recencyDays, monetary }], members: { [segment]: [...] } }`.
  - `users` có dạng `{ _id, fullName, email, features, assigned }`.

- [ ] **Step 1: Viết test thất bại** cho hai hàm thuần, dùng `analyzeFn` giả:
  - tour không có đánh giá thì không có trong `heatmap`;
  - `negativeShare` = negative / (positive + neutral + negative);
  - đánh giá 5 sao có khía cạnh negative với confidence 0,7 thì vào `contradictions`; với confidence 0,5 thì không;
  - `revenueShare` của các nhóm cộng lại bằng 1 (sai số dưới 1e-9);
  - nhóm "Chưa đặt tour" có `revenueShare` bằng 0.
- [ ] **Step 2:** chạy test, xác nhận thất bại.
- [ ] **Step 3: Cài đặt `mlInsights.js` và `admin-ml.js`.**
  - Khi mô hình không có, route trả 503 `{ error: 'Model not trained yet' }`.
  - `POST /reviews/analyze`: text phải là chuỗi dài 1–1.000 ký tự, nếu không thì trả 400.
- [ ] **Step 4:** chạy `node tests/ml-models.test.js`. Sau đó gọi thật trên cổng 3001 bằng token admin (như `scratchpad/dash.js`), ba endpoint đều trả 200 và có số liệu hợp lý. Xong thì tắt server.
- [ ] **Step 5: Commit.**

### Task 5: Hai trang dashboard

**Files:**
- Create: `travelie_dashboard/src/pages/ML/ReviewInsights.jsx`, `travelie_dashboard/src/pages/ML/CustomerSegments.jsx`
- Modify: `travelie_dashboard/src/utils/api.js` (thêm `mlAPI = { reviewInsights, analyzeReview, segments }` theo kiểu `apiCall` sẵn có), `src/App.jsx` (thêm `active === 'review-insights'` và `'customer-segments'`), `src/components/Sidebar.jsx` (2 mục, biểu tượng `MdInsights` và `MdGroups` từ `react-icons/md`)

- [ ] **Step 1: Cài đặt hai trang theo spec.** Mỗi trang có trạng thái đang tải, lỗi (hiện thông báo) và dữ liệu.
- [ ] **Step 2:** chạy `cd travelie_dashboard && npx vite build --outDir D:/claude-tmp/dash-build --emptyOutDir`. Kết quả mong đợi: build thành công, không lỗi.
- [ ] **Step 3: Commit.**

### Task 6: Tài liệu

- Modify:
  - `README_STARTUP.md`: thêm lệnh `npm run train:reviews`, `npm run train:segments`, và nói rằng phải chạy lại `train:segments` sau khi nạp lại dữ liệu.
  - `HUONG-DAN-DEMO.md`: thêm vào Phần C hai trang mới, mỗi trang có 2–3 câu thoại và số liệu lấy từ báo cáo.
- [ ] **Step 1: Sửa hai file trên, commit.**

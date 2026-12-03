# Dashboard ML chỉ hiển thị kết quả: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Mục tiêu:** Hai trang ML của dashboard chỉ hiển thị kết quả kinh doanh. Việc demo mô hình chuyển sang các script chạy trong terminal để dùng khi thuyết trình.

**Cách làm:**
- Sửa nội dung hiển thị trong hai component React.
- Thêm hai script Node theo mẫu `backend/ml/router/demo.js`. Script đọc trực tiếp `services/reviewAspects` và `services/customerSegments`, không cần DB hay OpenAI.
- Báo cáo sửa bằng thêm một bước trong chuỗi python-docx hiện có, rồi chụp lại hai ảnh.

**Công nghệ:** React, Vite, Recharts, Node.js (CommonJS), python-docx, puppeteer-core.

**Thiết kế:** `docs/superpowers/specs/2026-12-03-dashboard-ml-results-only-design.md`

## Ràng buộc chung
- Giao diện dashboard giữ tiếng Anh như hiện tại. Script demo in tiếng Việt không dấu, giống `ml/router/demo.js`.
- Không xóa API backend `POST /api/admin/ml/reviews/analyze`.
- Không chạy server ở cổng 3000. Khi chụp ảnh dùng backend ở cổng 3001 với `BOOKING_EXPIRY=off`, dashboard ở cổng 5174, và tài khoản admin tạm, xóa ngay sau khi chụp.
- Commit message kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Không push.

## Điểm cần chú ý khi duyệt
- Trang Review Insights khi `data.metrics` không có: không còn chỗ nào đọc trường này nên không vỡ.
- Script reviews demo khi chưa có `model.json`: phải in "khong nap duoc model" và thoát bình thường, không crash. Có test.
- Script segments demo khi chỉ truyền một phần tham số: các trường thiếu lấy mặc định, không ra NaN. Có test.
- Câu đánh giá rỗng hoặc chỉ có emoji: in "khong nhan ra khia canh nao". Có test.

---

### Task 1: Bỏ thuật toán khỏi hai trang dashboard

**Files:**
- Modify: `travelie_dashboard/src/pages/ML/ReviewInsights.jsx`, `travelie_dashboard/src/pages/ML/CustomerSegments.jsx`, `travelie_dashboard/src/utils/api.js:284`
- Test: `backend/tests/dashboard-ml-copy.test.js`

- [ ] **Step 1: Viết test.** Test đọc hai file `.jsx`, kiểm tra không còn các mẫu `/TF-IDF|logistic|K-Means|silhouette|Pair F1|Try the model|confidence|analyzeReview/i`, rồi in `dashboard-ml-copy: all passed`.
- [ ] **Step 2: Chạy `node tests/dashboard-ml-copy.test.js`.** Kết quả mong đợi: FAIL, liệt kê các dòng vi phạm.
- [ ] **Step 3: Sửa ReviewInsights.**
  - Xóa `TryModel`.
  - Thẻ Top complaints dùng toàn bộ bề rộng.
  - Dòng mô tả: `Customer sentiment in {totalReviews} reviews across 6 aspects: guide, hotel, transport, food, activities and value.`
  - Đánh giá mâu thuẫn: `4–5★ reviews that complain, or 1–2★ reviews that praise. Worth reading first.`
  - Nhãn chỉ còn icon và khía cạnh.
  - Xóa `analyzeReview` khỏi `api.js`.
- [ ] **Step 4: Sửa CustomerSegments.** Dòng mô tả: `Customers are grouped into {k} groups by booking behaviour (how recently, how often, how much they spend, how often they cancel). Segments are recomputed from the latest bookings on every load.` Nếu `k` không có thì ghi `groups`, không ghi số.
- [ ] **Step 5: Chạy test.** Kết quả mong đợi: PASS. Chạy thêm `npm run build` trong `travelie_dashboard`, mong đợi build thành công.
- [ ] **Step 6: Commit.**

### Task 2: Script demo cho thuyết trình

**Files:**
- Create: `backend/ml/reviews/demo.js`, `backend/ml/segments/demo.js`
- Modify: `backend/package.json` (scripts `demo:router`, `demo:reviews`, `demo:segments`)
- Test: `backend/tests/ml-demo.test.js`

**Interfaces:**
- Dùng `reviewAspects.analyze(text) -> { aspects: { [aspect]: { polarity, confidence, mentionProb } } } | null`, `reviewAspects.loadModel(file)`.
- Dùng `customerSegments.assign({ recencyDays, frequency, monetary, avgSpend, cancelRate }) -> { cluster, name, action } | null`, `customerSegments.getModel()`.
- Đọc `model.json` qua `metrics`.

- [ ] **Step 1: Viết test.** Test chạy script con bằng `execFileSync`.
  - `ml/reviews/demo.js "Huong dan vien nhiet tinh nhung khach san hoi ban"`: exit 0, output chứa `guide` và `accommodation`.
  - `ml/reviews/demo.js "😀"`: output chứa `khong nhan ra khia canh nao`.
  - `ml/segments/demo.js`: output chứa `silhouette` và đủ 5 tên nhóm trong `model.json`.
  - `ml/segments/demo.js --recency 30 --frequency 3`: exit 0, output chứa `=> Nhom:` và không chứa `NaN`.
  - Reviews demo có biến môi trường `REVIEWS_MODEL` trỏ tới file không tồn tại: output chứa `khong nap duoc model`.
- [ ] **Step 2: Chạy `node tests/ml-demo.test.js`.** Kết quả mong đợi: FAIL, vì chưa có file script.
- [ ] **Step 3: Viết `ml/reviews/demo.js`.**
  - Với mỗi câu, in từng khía cạnh kèm thanh và % của `mentionProb`, cực và `confidence`.
  - Cuối mỗi lần chạy, in bảng độ đo từ `model.metrics`: mô hình và từ điển, ngoài fold và viết tay, F1 cặp, độ chính xác cực.
  - Không có tham số thì vào chế độ readline.
  - Đọc `REVIEWS_MODEL` (nếu có) qua `loadModel`.
- [ ] **Step 4: Viết `ml/segments/demo.js`.**
  - In k, silhouette theo từng k dạng thanh, có đánh dấu k được chọn.
  - In so sánh silhouette và ARI với luật RFM, số khách huấn luyện, và bảng tâm cụm gốc (`centersOriginal`) kèm tên nhóm và số khách.
  - Các tham số `--recency/--frequency/--monetary/--cancel` mặc định là 30, 1, 3000, 0. `avgSpend = monetary/frequency`. In `=> Nhom: <name>` và gợi ý hành động.
- [ ] **Step 5: Chạy lại test.** Kết quả mong đợi: PASS. Thêm script vào `package.json`.
- [ ] **Step 6: Commit.**

### Task 3: Báo cáo và ảnh

**Files:**
- Create: `D:/claude-tmp/hqmwork/round4.py`
- Ảnh: `D:/claude-tmp/shot/final/4.11.png`, `4.12.png`

- [ ] **Step 1: Chụp lại hai trang.** Chạy backend ở cổng 3001 và dashboard ở cổng 5174, đăng nhập bằng admin tạm, dùng `s-dash.js "Review Insights"` và `"Customer Segments"` ở chế độ full. Cắt ảnh như lần trước. Xem lại ảnh: không còn chữ thuật toán.
- [ ] **Step 2: Viết round4.py.**
  - 4.6.6: bỏ câu "Trang cũng có ô nhập thử một câu đánh giá…". Thêm câu: dashboard chỉ hiển thị kết quả; việc chạy thử mô hình trực tiếp dùng các script `npm run demo:reviews`, `demo:segments`, `demo:router`.
  - Tìm thêm các câu khác nhắc "nhập thử" hoặc "Try the model" và sửa.
- [ ] **Step 3: Dựng lại báo cáo.** Chạy chuỗi ins_img → nobugs → round1 → round2 → round3 → round4 → tables, rồi validate. Mong đợi: PASS.
- [ ] **Step 4: Cập nhật trong Word.** Cập nhật trường, xuất PDF, kiểm tra không có chú thích bị lạc trang.
- [ ] **Step 5: Dọn dẹp.** Xóa admin tạm, tắt hai server.

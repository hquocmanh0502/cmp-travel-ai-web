# Dữ liệu cho ML trên dashboard: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sinh và nạp vào Atlas khoảng 300 khách, khoảng 1.200 booking trong 18 tháng và khoảng 750 đánh giá có văn bản đa dạng, đủ cho hai mô hình ML trên dashboard, đồng thời làm các biểu đồ dashboard trông thật.

**Architecture:**
- Phần lõi là các hàm thuần, kiểm thử được mà không cần DB, đặt trong `backend/scripts/seed-ml/`. Các hàm này lập kế hoạch khách, booking, giá và ví.
- Hai script chạy (`seed-ml-data.js`, `seed-ml-reviews.js`) chỉ làm việc ghi: sao lưu, dọn dữ liệu cũ, rồi ghi qua collection gốc để giữ ngày tháng trong quá khứ.
- Văn bản đánh giá do Gemini viết và được đệm trong JSONL, nên chạy lại vẫn cho cùng kết quả mà không tốn lượt gọi.

**Tech Stack:** Node.js, Mongoose 8 (models có sẵn), `services/pricingService.js`, `services/vipService.js`, `@langchain/openai` ChatOpenAI kết hợp `config.llmOptions()` (Gemini), kiểm thử bằng `assert` giống `tests/chat/*.test.js`.

**Spec:** `docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md`

## Global Constraints

- **Nhãn nhận biết dữ liệu sinh ra:**
  - Booking: `customerInfo.specialRequests = 'SEED-ML'`.
  - Comment: `verified.bookingId` bắt đầu bằng `'SEED-ML:'`.
  - Khách mới: email có đuôi `@seed.cmptravel.test`.
- **Dọn dữ liệu cũ:** dữ liệu `SEED-REVIEW` cũ (booking + comment) bị xoá và thay thế. Người dùng không có nhãn giữ nguyên tài khoản. Họ được gán một kiểu hành vi và có booking mới.
- **Sao lưu trước mọi lần ghi:** `users`, `bookings`, `comments` và `tours` (chỉ `_id` + `availability`) ra `backend/backups/<YYYYMMDD-HHmmss>/*.json`.
- **Chế độ chạy:** mỗi script có `--dry-run` (không ghi, chỉ in tóm tắt). `seed-ml-data.js` có thêm `--clean` để xoá dữ liệu SEED-ML và trả lại số ghế theo `backend/backups/slots-ledger.json`.
- **Mốc thời gian:** `now` = lúc chạy script, có thể ghi đè bằng `--now=YYYY-MM-DD`. Khoảng thời gian dữ liệu: `now − 18 tháng` đến `now + 120 ngày`. Ngày khởi hành tương lai chỉ lấy từ `tour.availability`.
- **Ngẫu nhiên:** dùng một hàm ngẫu nhiên có hạt giống cố định (`--seed=`, mặc định `20261202`). Cùng tham số thì ra cùng dữ liệu.
- **Không sửa:** nội dung tour, khách sạn, hướng dẫn viên, POI. Với `tours`, chỉ được đổi `availability[].availableSlots`.
- **Ghi chú trong code:** tiếng Việt không dấu. Thông báo in ra màn hình: tiếng Việt có dấu.
- **Không cài thêm gói npm hay pip. Không chạy trên cổng 3000.**

## Review Focus

1. **Tour không còn chuyến tương lai nào đủ ghế:** không được tạo booking confirmed/pending cho tour đó, và không được để `availableSlots` âm. Test nằm ở Task 1.
2. **Chạy script hai lần liên tiếp:** lần hai phải dọn dữ liệu lần một trước khi ghi. Số booking SEED-ML không được tăng gấp đôi và số ghế không bị trừ hai lần. Kiểm tra ở Task 3, bước chạy thật.
3. **Gemini trả JSON hỏng, thiếu câu, sai ngôn ngữ hoặc lỗi 429/503:** câu hỏng bị loại và sinh lại. Lỗi tạm thời thì chờ rồi thử lại, không ghi câu rỗng vào DB. Test nằm ở Task 4.
4. **Khách bị hạ hạng VIP sau khi dọn booking cũ:** `totalSpent` và `membershipLevel` phải tính lại từ booking đã trả và chưa hoàn tiền, không cộng dồn vào giá trị cũ. Test nằm ở Task 2.
5. **Admin xem dashboard vài tuần sau ngày nạp:** cửa sổ "30 ngày gần nhất" có thể trống. Cần có lệnh chạy lại ghi trong `README_STARTUP.md` (Task 6).

---

### Task 1: Lập kế hoạch khách và booking (hàm thuần)

**Files:**
- Create: `backend/scripts/seed-ml/random.js`, `backend/scripts/seed-ml/plan.js`
- Test: `backend/tests/seed-ml.test.js` (thêm vào cuối chuỗi `test:chat` trong `backend/package.json`, ngay sau `provider.test.js`)

**Interfaces:**
- Produces:
  - `rng(seed: number) -> () => number` trả số trong [0,1). Kèm `intBetween(rnd, a, b)` và `pick(rnd, arr)`.
  - `PERSONAS`: bảng `{ loyal_high: 0.10, regular: 0.25, bargain: 0.20, one_time: 0.25, lapsed: 0.10, new: 0.10 }`.
  - `monthlyWeight(date) -> number` = xu hướng × mùa vụ. Xu hướng tăng tuyến tính từ 1,0 lên 2,2 trong 18 tháng. Hệ số mùa: tháng 6–8 là 1,4; tháng 1–2 (Tết) là 1,3; tháng 9–11 là 0,85; các tháng khác 1,0.
  - `planCustomers({ existingUsers, total: 300, now, rnd }) -> [{ userId|null, persona, createdAt, name, email }]`. Người dùng cũ được gán kiểu hành vi trước, phần còn lại là khách mới.
  - `planBookings({ customers, tours, now, rnd }) -> [{ customerIdx, tourId, departureDate, departureId|null, bookingDate, adults, children, status, paymentStatus }]`. `tours` là các document có `_id`, `pricing`, `estimatedCost`, `durationDays`, `availability`.

- [ ] **Step 1: Viết test thất bại** trong `backend/tests/seed-ml.test.js` với 6 tour giả (2 tour không có chuyến tương lai, 1 tour chỉ còn 1 ghế) và `now = 2026-12-02`:

```js
const plan = planBookings({ customers: planCustomers({ existingUsers: [], total: 300, now, rnd: rng(1) }), tours, now, rnd: rng(1) });
const months = countBy(plan.filter(b => b.paymentStatus === 'paid'), b => ym(b.bookingDate));
assert.ok(last12Months(now).every(m => months[m] > 0));              // khong thang trong
const g = sum30(plan, now, 0) / sum30(plan, now, 30);                 // so booking, theo bookingDate
assert.ok(g >= 1.10 && g <= 1.20, `tang truong ${g}`);
const cancelled = plan.filter(b => b.status === 'cancelled').length / plan.length;
assert.ok(cancelled >= 0.05 && cancelled <= 0.08);
const future = plan.filter(b => b.status === 'confirmed');
assert.ok(future.length >= 40 && future.length <= 60);
assert.ok(future.every(b => b.departureId && b.departureDate > now));
assert.ok(plan.filter(b => b.status === 'pending').every(b => now - b.bookingDate <= 5 * DAY && b.paymentStatus === 'unpaid'));
assert.ok(plan.filter(b => b.departureDate < now && b.status !== 'cancelled').every(b => b.status === 'completed' && b.paymentStatus === 'paid'));
// ghe: tong khach dat vao moi chuyen <= availableSlots ban dau
assert.ok(Object.entries(guestsByDeparture(plan)).every(([id, n]) => n <= slotsOf(tours, id)));
// lapsed: lan dat gan nhat cach now >= 9 thang; new: createdAt trong 60 ngay va dung 1 booking
```

  Thêm các hàm hỗ trợ (`countBy`, `ym`, `sum30`, `guestsByDeparture`, `slotsOf`) ngay trong file test.

- [ ] **Step 2: Chạy test, xác nhận thất bại.** Lệnh `node tests/chat/../seed-ml.test.js` (chạy từ `backend/`). Kết quả mong đợi: `Cannot find module '../scripts/seed-ml/plan'`.

- [ ] **Step 3: Cài đặt `random.js` và `plan.js`.**
  - Số booking của mỗi khách theo bảng kiểu hành vi trong spec.
  - `bookingDate` được rút theo `monthlyWeight` trong khoảng từ `createdAt` của khách đến `now`. Ngày khởi hành = `bookingDate` + 7–90 ngày.
  - Khởi hành trong quá khứ: `departureId = null`. Khởi hành trong tương lai: chọn chuyến trong `availability` còn đủ ghế (trừ dần ngay trong bộ nhớ). Nếu không còn chuyến nào đủ ghế thì dời `bookingDate` về quá khứ.
  - Kiểu `bargain` chọn trong 40% tour rẻ nhất (`pricing.adult`). Kiểu `loyal_high` chọn trong 40% tour đắt nhất.
  - Điều chỉnh để đạt tăng trưởng 10–20% trong 30 ngày gần nhất: sau khi rút xong, nếu tỷ lệ nằm ngoài khoảng thì chuyển vài booking giữa hai cửa sổ 30 ngày.

- [ ] **Step 4: Chạy test, xác nhận đạt.** Lệnh như bước 2. Kết quả mong đợi: `seed-ml: all passed`.

- [ ] **Step 5: Commit** `backend/scripts/seed-ml/random.js backend/scripts/seed-ml/plan.js backend/tests/seed-ml.test.js backend/package.json` với nội dung `seed-ml: lap ke hoach khach va booking (ham thuan, co test)`.

### Task 2: Giá, ví và hạng VIP (hàm thuần)

**Files:**
- Create: `backend/scripts/seed-ml/money.js`
- Test: `backend/tests/seed-ml.test.js` (thêm case)

**Interfaces:**
- Consumes: kết quả `planBookings` (Task 1), `calculateBookingPrice(tour, input)` (`services/pricingService.js`), `calculateVIPLevel(totalSpent)` và `applyVIPDiscount(price, level)` (`services/vipService.js`).
- Produces:
  - `priceBookings(plan, toursById) -> plan[]`. Mỗi phần tử có thêm `rooms`, `tourBaseCost`, `totalAmount`, `vipLevelAtBooking`, `vipDiscount`. Hạng VIP tính từ chi tiêu tích luỹ **trước** booking đó, theo thứ tự `bookingDate`.
  - `walletFor(customerBookings) -> { transactions, totalSpent, membershipLevel, vipSince }`.
    - Giao dịch dùng các loại `'topup' | 'payment' | 'refund'`, `status: 'completed'`.
    - Mỗi booking đã trả có một `topup` (bằng hoặc lớn hơn số tiền booking, làm tròn lên bậc 500) ngay trước `payment`.
    - Booking bị hủy có thêm `refund` vào ngày hủy (sau `bookingDate`, trước ngày khởi hành).

- [ ] **Step 1: Viết test thất bại:**

```js
const priced = priceBookings(plan, toursById);
assert.ok(priced.every(b => b.totalAmount > 0 && Number.isInteger(b.totalAmount)));
assert.ok(priced.every(b => (b.rooms.deluxe || 0) * 3 + (b.rooms.family || 0) * 4 >= b.adults + b.children));
const w = walletFor(priced.filter(b => b.customerIdx === loyalIdx));
assert.strictEqual(w.totalSpent, sumOf(priced, loyalIdx, b => b.paymentStatus === 'paid'));   // khong tinh booking refunded
assert.strictEqual(w.membershipLevel, calculateVIPLevel(w.totalSpent));
assert.ok(w.transactions.every(t => ['topup', 'payment', 'refund'].includes(t.type)));
// hang VIP luc dat khong vuot hang cuoi cung va tang dan theo thoi gian
```

- [ ] **Step 2: Chạy test, xác nhận thất bại** (`priceBookings is not a function`).
- [ ] **Step 3: Cài đặt `money.js`.**
  - Số phòng tính theo quy tắc trong `seed-reviews.js`: tối đa 3 khách thì 1 phòng `deluxe`; 4 khách thì 1 phòng `family`; nhiều hơn thì `family` + `deluxe`.
  - Gọi `calculateBookingPrice(tour, { adults, children, departureDate })`, rồi áp `applyVIPDiscount(subtotal, vipLevelAtBooking)`.
- [ ] **Step 4: Chạy test, xác nhận đạt.**
- [ ] **Step 5: Commit** với nội dung `seed-ml: gia that tu pricingService, vi va hang VIP theo thoi gian`.

### Task 3: Script ghi khách và booking vào Atlas

**Files:**
- Create: `backend/scripts/seed-ml-data.js`, `backend/scripts/seed-ml/db.js` (gồm `backup(db, dir)`, `insertRaw(Model, docs)`, `cleanSeedMl(db, ledger)`)
- Modify: `.gitignore` (đã có `backend/backups/`)

**Interfaces:**
- Consumes: Task 1, Task 2, `config/db.js`, các model `User`, `Booking`, `Tour`, `Comment`.
- Produces:
  - Trong DB: các booking SEED-ML, khách mới, ví đã cập nhật.
  - File `backend/ml/segments/data/personas.json`, dạng `[{ userId, persona }]`.
  - File `backend/backups/slots-ledger.json`, dạng `[{ tourId, departureId, taken }]`.

- [ ] **Step 1: Cài đặt `insertRaw(Model, docs)`.** Với mỗi doc: `new Model(doc)`, rồi `await m.validate()`, rồi `m.toObject()`. Sau đó gọi `Model.collection.insertMany` để giữ nguyên `createdAt` và `bookingDate` đã đặt.
- [ ] **Step 2: Cài đặt `seed-ml-data.js` theo thứ tự:**
  1. Kết nối DB.
  2. Sao lưu.
  3. `cleanSeedMl` (xoá booking và comment có nhãn `SEED-REVIEW` hoặc `SEED-ML`; xoá khách `@seed.cmptravel.test`; trả ghế theo ledger cũ).
  4. Lập kế hoạch (Task 1) và tính giá (Task 2).
  5. Ghi khách mới, ghi booking, trừ `availableSlots` bằng `$inc` theo `departureId`, ghi ledger.
  6. Cập nhật ví và VIP cho **mọi** khách có booking SEED-ML, bằng `$set` (không `$push` cộng dồn).
  7. Ghi `personas.json`.
  8. Gọi `seed-user-behavior.js` qua `child_process.execFileSync`.
  9. In tóm tắt: số khách, booking theo trạng thái, doanh thu 12 tháng theo từng tháng, tỷ lệ 30 ngày gần nhất so với 30 ngày trước, phân bố VIP.

  Với `--dry-run`: chỉ chạy bước 4 và in tóm tắt.
- [ ] **Step 3: Chạy thử không ghi.** Lệnh `cd backend && node scripts/seed-ml-data.js --dry-run`. Kết quả mong đợi:
  - khoảng 300 khách;
  - booking trong khoảng 1.100–1.300;
  - 12 tháng đều lớn hơn 0;
  - tỷ lệ 30 ngày nằm trong 1,10–1,20;
  - confirmed trong 40–60;
  - cancelled trong 5–8%.
- [ ] **Step 4: Chạy thật hai lần liên tiếp.** Lệnh `node scripts/seed-ml-data.js`, rồi chạy lại đúng lệnh đó. Lần hai phải in ra cùng số lượng booking. Sau đó tự kiểm tra bằng truy vấn:
  - đếm `bookings` có `customerInfo.specialRequests = 'SEED-ML'` phải bằng số đã in;
  - không còn booking `SEED-REVIEW`;
  - không có `availableSlots < 0`.
- [ ] **Step 5: Chạy `node scripts/seed-ml-data.js --clean`, rồi chạy lại lệnh ghi.** Xác nhận `--clean` trả `availableSlots` về đúng giá trị trong file sao lưu.
- [ ] **Step 6: Commit** `backend/scripts/seed-ml-data.js backend/scripts/seed-ml/db.js backend/ml/segments/data/personas.json` với nội dung `seed-ml: nap khach + booking 18 thang vao Atlas (sao luu, don, chay lai duoc)`.

### Task 4: Sinh văn bản đánh giá bằng Gemini (có đệm, có kiểm tra)

**Files:**
- Create: `backend/scripts/seed-ml/reviews.js`
- Test: `backend/tests/seed-ml.test.js` (thêm case, dùng LLM giả)

**Interfaces:**
- Consumes: `config.llmOptions()`, `config.resolveModel('gpt-4o-mini')` (`chat/shared/configuration.js`, cần `CHAT_PROVIDER=gemini`).
- Produces:
  - `ASPECTS = ['guide', 'accommodation', 'transportation', 'food', 'activities', 'valueForMoney']`.
  - `planReviews(completedBookings, rnd) -> [{ bookingId, rating, detailedRating, lang, length, voice, pois }]`.
    - Khoảng 70% booking completed có đánh giá.
    - Phân bố sao `{5: .36, 4: .30, 3: .13, 2: .11, 1: .10}`.
    - Khoảng 15% có một khía cạnh lệch điểm tổng từ 2 bậc trở lên.
    - `lang` gồm 70% `en`, 30% `vi`.
  - `polarity(score) -> 'positive' | 'neutral' | 'negative'`: 4–5 là positive, 3 là neutral, 1–2 là negative.
  - `generateTexts(specs, { llm, cacheFile, batch: 10, delayMs: 4500 }) -> [{ ...spec, text, mentioned: string[], labels: {aspect: polarity} }]`.
    - Đọc kết quả từ đệm theo `bookingId` trước, chỉ gọi LLM cho phần còn thiếu, ghi thêm vào JSONL sau mỗi lô.
    - Câu lệnh gửi Gemini yêu cầu trả JSON `[{ id, text, mentioned }]`.
  - `validateText(item) -> string | null`, trả lý do loại hoặc `null` nếu hợp lệ. Các lý do loại:
    - rỗng hoặc dưới 40 ký tự;
    - sai ngôn ngữ (với `vi`, phải có chữ cái có dấu tiếng Việt);
    - có số sao dạng chữ (khớp `/\b[1-5]\s*(stars?|sao)\b/i`);
    - `mentioned` chứa tên ngoài `ASPECTS`;
    - gần trùng một câu đã nhận (Jaccard 3-gram ký tự ≥ 0,6).

- [ ] **Step 1: Viết test thất bại với LLM giả**, mỗi lượt gọi trả một chuỗi định sẵn:
  - Lượt 1 trả JSON hỏng.
  - Lượt 2 trả 10 câu, trong đó 1 câu `vi` không có dấu và 1 câu ghi "5 stars".
  - Lượt 3 trả phần còn thiếu.

  Kiểm tra:
  - Kết quả có đủ `specs.length` câu và không câu nào `text` rỗng.
  - Hai câu sai bị sinh lại.
  - Lỗi 503 giả lập được thử lại sau `delayMs`.
  - Chạy lần hai với cùng `cacheFile` thì gọi LLM 0 lần.
  - `labels` chỉ có các khía cạnh nằm trong `mentioned`, và đúng bằng `polarity(detailedRating[a])`.
- [ ] **Step 2: Chạy test, xác nhận thất bại.**
- [ ] **Step 3: Cài đặt `reviews.js`.**
  - Câu lệnh gửi Gemini gồm: tên tour, các POI, điểm 6 khía cạnh, độ dài (short: 1–2 câu; medium: 3–5 câu; long: 6–9 câu) và giọng văn, chọn trong 8 kiểu: gia đình có trẻ nhỏ, cặp đôi, người đi một mình, người lớn tuổi, dân phượt kỹ tính, người ít chữ, người hay so sánh với chuyến trước, người viết tiếng Việt không dấu (chỉ dùng khi `lang = vi` và với khoảng 20% số câu `vi`; khi đó bỏ yêu cầu phải có dấu).
  - Yêu cầu Gemini: không nhắc số sao, không nhắc tên khía cạnh như một danh sách, chỉ nhắc khía cạnh nào thật sự có trong câu.
- [ ] **Step 4: Chạy test, xác nhận đạt.**
- [ ] **Step 5: Commit** với nội dung `seed-ml: sinh danh gia bang Gemini (dem JSONL, loai cau hong, sinh lai)`.

### Task 5: Ghi đánh giá vào Atlas

**Files:**
- Create: `backend/scripts/seed-ml-reviews.js`
- Output: `backend/ml/reviews/data/generated.jsonl` (commit, vì đây là tập huấn luyện)

**Interfaces:**
- Consumes: Task 4; các booking SEED-ML `completed` trong DB; `insertRaw` (Task 3).

- [ ] **Step 1: Cài đặt script.**
  - Lấy booking completed SEED-ML, chạy `planReviews` với hạt giống cố định, rồi `generateTexts`.
  - Với mỗi đánh giá, ghi comment:
    - `content: { text, rating, detailedRating }`;
    - `verified: { isVerified: true, bookingId: 'SEED-ML:' + bookingId, verifiedAt }`;
    - `createdAt` = `checkoutDate` + 1–14 ngày, và phải nhỏ hơn `now`;
    - `tripDetails`;
    - `moderation: { status: 'approved' }`;
    - **không có `aiAnalysis`**.
  - Đặt `hasReviewed: true` cho booking tương ứng.
  - Có `--dry-run` (không gọi LLM, chỉ in số câu dự kiến theo sao và ngôn ngữ) và `--generate-only` (chỉ gọi LLM để làm đầy đệm).
- [ ] **Step 2: Chạy `CHAT_PROVIDER=gemini node scripts/seed-ml-reviews.js --generate-only`.** Kết quả mong đợi: khoảng 750 dòng trong `generated.jsonl`, số câu bị loại được in ra. Đọc ngẫu nhiên 15 câu và kiểm tra văn bản khớp với điểm khía cạnh.
- [ ] **Step 3: Chạy `node scripts/seed-ml-reviews.js` để ghi vào DB, rồi kiểm tra bằng truy vấn:**
  - số comment `SEED-ML:` bằng số dòng trong JSONL;
  - mỗi mức 1, 2, 3 sao có ít nhất 60 comment;
  - không còn comment `SEED-REVIEW`.
- [ ] **Step 4: Commit** script và `generated.jsonl` với nội dung `seed-ml: ~750 danh gia da dang (Gemini) thay cho 257 binh luan theo mau`.

### Task 6: Tập kiểm tra viết tay và hướng dẫn chạy lại

**Files:**
- Create: `backend/ml/reviews/data/test_handwritten.jsonl`, khoảng 80 dòng `{ id, lang, text, labels: {aspect: polarity} }`, do Claude viết tay.
- Modify: `README_STARTUP.md`, thêm mục "Dữ liệu mô phỏng cho ML dashboard". Gồm lệnh chạy lại trước buổi bảo vệ (`seed-ml-data.js`, rồi `seed-ml-reviews.js`, dùng lại đệm và không gọi Gemini), lệnh `--clean`, và ghi rõ đây là dữ liệu mô phỏng.

- [ ] **Step 1: Viết `test_handwritten.jsonl`.**
  - Mỗi cặp khía cạnh × cực có ít nhất 3 câu.
  - Khoảng 30% tiếng Việt, trong đó có câu không dấu và viết tắt ("hdv", "ks").
  - Có 10 câu nhắc 2 khía cạnh trái chiều nhau.
- [ ] **Step 2: Kiểm tra file bằng một đoạn node ngắn:**
  - đủ phủ (mỗi cặp ≥ 3);
  - nhãn đều thuộc `ASPECTS` và ba cực;
  - không câu nào gần trùng với `generated.jsonl` (Jaccard ≥ 0,6, dùng hàm trong `reviews.js`).

  Kết quả mong đợi: `OK handwritten=80`.
- [ ] **Step 3: Kiểm tra dashboard thật** bằng server ở cổng 3001: `PORT=3001 node server.js`. Gọi `/api/admin/analytics/overview` và `/api/revenue/stats?groupBy=month` bằng token admin. Kết quả mong đợi:
  - doanh thu 12 tháng không có tháng nào bằng 0;
  - tăng trưởng 30 ngày dương;
  - `/api/admin/bookings/stats` có đủ 4 trạng thái.

  Xong thì dừng server.
- [ ] **Step 4: Commit** với nội dung `seed-ml: tap kiem tra viet tay + huong dan chay lai truoc bao ve`.

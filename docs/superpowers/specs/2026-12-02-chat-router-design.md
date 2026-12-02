# Bộ định tuyến ML cho chatbot (Hướng 4)

Ngày: 2026-12-02 · Trạng thái: chờ duyệt

## 1. Mục đích

Hội đồng bảo vệ sẽ hỏi "đồ án có dùng Machine Learning không?". Hiện câu trả lời thật là: Smart Tour là tối ưu tổ hợp, chatbot chỉ dùng LLM có sẵn. Cần một thành phần ML **tự huấn luyện, có số đo, chạy thật trong web**.

Chọn bài toán có lợi ích thực tế: một **mô hình phân loại câu hỏi** nhỏ, chạy cục bộ trong vài mili-giây, đứng trước GPT để quyết định:
- gửi **những công cụ nào** (hiện luôn gửi đủ 12), và
- dùng **model nào** (hiện luôn dùng gpt-4o; gpt-4o-mini rẻ hơn khoảng 16 lần).

Câu trả lời ở buổi bảo vệ: *"Có. Mô hình phân loại ý định huấn luyện trên N câu, đạt macro-F1 X trên 32 câu hỏi thật của người dùng, giúp chatbot giảm Y% chi phí, còn chất lượng trả lời đo bằng bộ eval không giảm."*

## 2. Mục tiêu, ngoài phạm vi, điều không được xảy ra

**Mục tiêu**
- Huấn luyện và đánh giá mô hình phân loại câu hỏi (12 nhóm, tiếng Việt và tiếng Anh).
- So sánh ít nhất 2 mô hình ML với 1 baseline bằng luật từ khoá.
- Gắn vào chatbot, có công tắc bật/tắt, có đường lui an toàn.
- Đo được lợi ích: token, chi phí, thời gian; và chất lượng khi bật so với khi tắt.

**Ngoài phạm vi**
- Không thay GPT trả lời trực tiếp (mô hình nhỏ chỉ định tuyến, không viết câu trả lời).
- Không đụng Smart Tour, `recommendationService`.
- Không thu thập thêm dữ liệu người dùng.

**Không được xảy ra (anti-goals)**
- Chất lượng chatbot giảm mà không ai biết: router phân loại sai thì GPT thiếu công cụ và trả lời sai. Bắt buộc có đường lui và đo trước khi bật mặc định.
- Báo cáo con số ML "đẹp" trên dữ liệu tự sinh mà giấu điều đó: báo cáo phải tách rõ tập sinh và tập thật.
- Sinh thêm dữ liệu hành vi giả vào MongoDB.

## 3. Ràng buộc

- Tài khoản OpenAI đang **hết credit**. Phần huấn luyện và đánh giá phân loại không cần OpenAI. Phần đo chất lượng và chi phí đầu cuối cần credit, nên làm sau khi nạp.
- Chạy trên Node/Express hiện có. Huấn luyện bằng Python 3.12 + scikit-learn (đã có trên máy). Suy luận trong Node, không thêm dịch vụ Python chạy song song.
- DB Atlas dùng chung: chỉ đọc. Server của chủ dự án chạy ở cổng 3000, mọi thử nghiệm dùng cổng 3001.
- Ngôn ngữ: khách viết tiếng Việt (có dấu, không dấu), tiếng Anh, viết tắt, sai chính tả ("acc", "k", "pls").

## 4. Các hướng đã cân nhắc

| Hướng | Đánh đổi | Kết luận |
|---|---|---|
| 1. Phân loại chủ đề điểm tham quan (nhãn người gán, Zaragoza) | Nhãn sạch, nhưng lệch miền và có thể không thắng luật | Không chọn |
| 2. Gợi ý theo mô tả tự do bằng embedding | Chỉ dùng mô hình có sẵn, không huấn luyện | Không chọn |
| 3. Dự đoán điểm đến tiếp theo (Booking.com) | ML mạnh nhưng không đưa vào web được (dữ liệu ẩn danh) | Không chọn |
| **4. Bộ định tuyến chatbot** | Lợi ích đo được và chạy thật; tập huấn luyện do LLM viết | **Chủ dự án chọn** |

Lọc cộng tác hay matrix factorization trên booking/review bị loại vì toàn bộ dữ liệu hành vi đều do script sinh ra.

## 5. Thiết kế

### 5.1 Nhãn: 12 nhóm ý định, mỗi nhóm một bộ công cụ

| Nhóm | Ví dụ | Công cụ gửi cho GPT |
|---|---|---|
| `search_tours` | "có tour biển nào dưới 5 ngày" | search_tours, get_tour |
| `tour_info` | "tour Venice gồm những gì", "lịch trình Lauterbrunnen" | get_tour, search_knowledge |
| `departures` | "tháng sau Santorini còn chỗ cho 3 người không" | get_departures, get_tour |
| `price` | "tour Kyoto 2 người lớn giá bao nhiêu" | quote_price, get_departures, get_tour |
| `plan_trip` | "10 ngày, $9.000, thích biển, đi đâu" | plan_trip, search_tours, get_tour |
| `refund` | "huỷ trước 20 ngày được hoàn bao nhiêu" | refund_policy, my_bookings |
| `my_bookings` | "đơn của tôi đâu" | my_bookings |
| `travel_knowledge` | "ăn gì ở Bangkok", "khi nào nên đi Maldives" | search_knowledge, get_tour |
| `hotel_guide` | "tour này nên chọn khách sạn nào" | get_hotel_options, get_guide_options, get_tour |
| `site_help` | "làm sao nạp tiền", "liên hệ CMP" | site_help |
| `blog` | "có bài blog nào về Tokyo không" | search_blog |
| `chitchat` | "xin chào", "bạn là ai", "viết code Python" | site_help (để trả lời "bạn là ai / liên hệ") |

Bảng nhóm → công cụ và nhóm → model nằm trong một file cấu hình, sửa không cần huấn luyện lại.

### 5.2 Dữ liệu

- **Tập huấn luyện (do LLM viết):** khoảng 600–900 câu, 50–75 câu mỗi nhóm, khoảng 50% tiếng Việt (có dấu và không dấu), 50% tiếng Anh. Có câu viết tắt, sai chính tả, câu ghép, tên tour thật và cả tên không có trong DB. Claude viết trực tiếp (không cần credit OpenAI), lưu thành `backend/ml/router/data/train.jsonl`. Báo cáo ghi rõ đây là dữ liệu do LLM sinh.
- **Tập kiểm tra 1 (thật):** 32 câu hỏi thật trong `chatconversations`, gán nhãn bằng tay. Các câu tiếp nối phụ thuộc ngữ cảnh ("adjust for me pls", "maldives") được gán nhãn `context` và dùng để đo đường lui (mục 5.4), không tính vào F1.
- **Tập kiểm tra 2 (viết tay độc lập):** khoảng 60 câu từ 2 bộ eval chatbot đã có (`tests/chat/eval-live.test.js`, `scripts/eval-chat-verify.js`). Nhãn suy ra từ công cụ mà bộ eval yêu cầu.
- Không câu nào của tập kiểm tra xuất hiện trong tập huấn luyện (script kiểm tra trùng lặp, kể cả gần giống).

### 5.3 Mô hình

So sánh 3 cách trên cùng các tập kiểm tra:

1. **Baseline luật:** từ khoá cho từng nhóm (giá/price/bao nhiêu → `price`...).
2. **TF-IDF n-gram ký tự (2–5) + hồi quy logistic:** chịu được tiếng Việt không dấu và sai chính tả, nhỏ (vài trăm KB), suy luận dưới 1 ms.
3. **TF-IDF từ + n-gram ký tự + Linear SVM (đã hiệu chỉnh xác suất).**

Huấn luyện bằng Python (`backend/ml/router/train.py`): chia stratified 80/20 cho tập sinh, kiểm định chéo 5-fold để chọn tham số, báo cáo trên cả 3 tập. Mô hình tốt nhất được **xuất ra JSON** (từ điển n-gram, trọng số IDF, ma trận hệ số). Node đọc JSON và suy luận bằng code JS khoảng 60 dòng (`backend/chat/shared/router.js`), không cần thư viện mới. Có test bảo đảm JS và Python cho cùng kết quả trên toàn bộ tập kiểm tra.

### 5.4 Gắn vào chatbot và đường lui

```
câu của khách ─► router.js ─► { nhóm, độ tin cậy }
                     │
                     ├─ tin cậy ≥ ngưỡng và không phải câu tiếp nối ─► bộ công cụ của nhóm + model của nhóm
                     └─ còn lại ──────────────────────────────────────► 12 công cụ + gpt-4o (y như hiện tại)
```

- **Câu tiếp nối:** câu ngắn (≤ 4 từ), hoặc có từ chỉ ngữ cảnh ("vậy", "còn", "adjust", "that", "nó"), khi hội thoại đã có lượt trước → luôn đi đường lui.
- **Ngưỡng tin cậy** chọn từ đường cong độ phủ/độ chính xác trên tập kiểm tra (ví dụ: chỉ định tuyến khi độ chính xác ≥ 95%).
- **Nếu GPT cần công cụ không được gửi:** khi `verify` phải yêu cầu viết lại (câu trả lời có số tiền không nguồn), lần viết lại mở đủ 12 công cụ và gpt-4o. (Không thêm vòng gọi lại khi GPT trả lời không dùng công cụ: dễ lặp, và trường hợp nguy hiểm là bịa số tiền đã do `verify` bắt.)
- **Công tắc:** `CHAT_ROUTER=off|tools|full`. `tools` = chỉ cắt công cụ, vẫn gpt-4o. `full` = cắt công cụ và chọn model. **Mặc định `off`** cho đến khi bài đo đầu cuối (mục 6.2) đạt; sau đó bật mức đạt yêu cầu.
- Quyết định của router (nhóm, tin cậy, có đi đường lui không) được ghi vào log hội thoại để phân tích sau.

Model cho từng nhóm (`gpt-4o` hay `gpt-4o-mini`) **không đoán trước**: lấy từ kết quả bài đo verify (4o so với 4o-mini, theo nhóm). Nhóm nào mini đạt ngang 4o thì dùng mini. Trước khi có số liệu, mọi nhóm dùng gpt-4o.

### 5.5 Đánh giá

**Không cần OpenAI (làm ngay):**
- Accuracy, macro-F1, ma trận nhầm lẫn của 3 mô hình trên tập sinh (20%), tập thật (32 câu), tập viết tay (khoảng 60 câu).
- Đường cong độ phủ theo ngưỡng: bao nhiêu % câu được định tuyến và độ chính xác của phần đó.
- Tỉ lệ câu tiếp nối được đưa về đường lui.
- Token tiết kiệm **ước tính**: đếm token thật của prompt hệ thống và mô tả công cụ bằng tokenizer của OpenAI (thư viện `tiktoken` đã có trên máy, gọi `tiktoken.get_encoding("o200k_base")` vì bản cài sẵn không nhận tên model `gpt-4o`; chạy cục bộ), so khi gửi 12 công cụ với khi gửi bộ công cụ của nhóm, trên các tập kiểm tra.
- Thời gian suy luận của router trong Node.

**Cần OpenAI (sau khi nạp credit):**
- Chạy `tests/chat/eval-live.test.js` và bộ câu của `scripts/eval-chat-verify.js` ở 3 chế độ `off`/`tools`/`full`: tỉ lệ đạt, tỉ lệ sai số tiền, token thật (`usage_metadata`), chi phí, thời gian.
- Ngưỡng chấp nhận để bật mặc định: tỉ lệ đạt không giảm quá 1 câu so với `off`, tỉ lệ sai số tiền không tăng.

Kết quả ghi vào `backend/reports/chat-router-eval.md`, theo cùng kiểu với các báo cáo hiện có.

### 5.6 Dữ liệu MongoDB

Hướng 4 **không cần sửa hay thêm dữ liệu** trong MongoDB (router học từ câu hỏi, không học từ booking/review). Những chỗ cần sửa đã tìm thấy:
- `HOI-DAP-BAO-VE.md` mục 7.1 ghi "257 review thật". Thực tế review do `scripts/seed-reviews.js` sinh ra → sửa câu chữ, đồng thời cập nhật mục 7.1 bằng phần ML mới.
- Trường `aiAnalysis` trong review là giá trị viết sẵn lúc sinh dữ liệu, không do mô hình nào tính → ghi rõ trong tài liệu, không trình bày như kết quả AI.
- Các collection trống không dùng (`recommendations`, `feedbacks`...): giữ nguyên, không ảnh hưởng.

## 6. Phân công (Claude là trưởng nhóm, Codex chạy song song)

| Phần | Ai | Lý do |
|---|---|---|
| Viết tập huấn luyện, gán nhãn 32 câu thật và khoảng 60 câu viết tay, bảng nhóm → công cụ | Claude | Cần hiểu sâu các công cụ chatbot và giữ nhãn nhất quán |
| `train.py`: 3 mô hình, kiểm định chéo, báo cáo, xuất JSON; script đếm token bằng tiktoken | Codex | Độc lập, đầu vào/đầu ra rõ (định dạng jsonl + JSON) |
| `router.js` + test khớp với Python, gắn vào `graph.js`, đường lui, công tắc | Claude | Đụng phần lõi chatbot |
| Bài đo đầu cuối 3 chế độ (sau khi nạp credit) | Claude | Dựa trên script đo verify sẵn có |

## 7. Để lại cho người làm

Chọn chi tiết tham số (khoảng n-gram, C, class_weight), định dạng JSON xuất ra, tên file phụ, cách hiển thị bảng báo cáo.

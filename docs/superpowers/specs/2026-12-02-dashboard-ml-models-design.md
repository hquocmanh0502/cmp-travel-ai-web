# Hai mô hình ML cho dashboard admin

Ngày: 2026-12-02 · Trạng thái: đã duyệt ("đồng ý, làm cả A và B")
Dữ liệu: `docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md` (nhánh `ml-dashboard-data`)

## Mục đích

Đồ án cần một phần ML **tự xây dựng, có đánh giá bài bản** để trình bày trước hội đồng, và phần đó phải có ích cho admin:

- **A.** Phân tích cảm xúc theo khía cạnh của đánh giá. Admin biết tour nào bị chê ở khía cạnh nào, và thấy các đánh giá có lời lẽ mâu thuẫn với số sao.
- **B.** Phân nhóm khách hàng (RFM + K-Means). Admin chăm sóc khách theo từng nhóm, mỗi nhóm có gợi ý hành động.

## Không làm

- Không dùng mô hình học sâu hay dịch vụ ngoài khi suy luận.
- Không sửa bộ định tuyến chatbot.
- Không tự gửi khuyến mãi; dashboard chỉ đưa gợi ý.

## Phương án (đã chọn)

- **Mô hình:**
  - Chọn: TF-IDF (word + char n-gram, bỏ dấu) và hồi quy logistic, huấn luyện bằng scikit-learn, xuất JSON, Node suy luận.
  - Lý do: cùng quy trình đã kiểm chứng của bộ định tuyến (có test đối chiếu Python/JS), nhanh, chạy offline.
  - Đã loại: PhoBERT/BERT, vì nặng, cần GPU hoặc dịch vụ ngoài, khó chạy trong Node.
  - Đã loại: gọi LLM để chấm, vì không phải mô hình tự huấn luyện và tốn tiền.
- **Phân nhóm:**
  - Chọn: K-Means trên RFM đã chuẩn hoá.
  - Đã loại: GMM và DBSCAN, vì khó giải thích trước hội đồng và khó đặt tên nhóm.

## Thiết kế

### A. Cảm xúc theo khía cạnh (`backend/ml/reviews/`)

- **Khía cạnh:** `guide`, `accommodation`, `transportation`, `food`, `activities`, `valueForMoney`.
- **Mỗi khía cạnh có hai bộ phân loại logistic dùng chung đặc trưng:**
  1. **Nhắc tới:** có hoặc không, với ngưỡng riêng của khía cạnh đó, chọn theo F1 trên CV.
  2. **Cực:** `positive`, `neutral` hoặc `negative`. Chỉ huấn luyện trên các câu có nhắc tới khía cạnh.
- **Dữ liệu:**
  - Huấn luyện: `data/generated.jsonl` (777 câu Gemini).
  - Kiểm tra chính: `data/test_handwritten.jsonl` (81 câu Claude viết tay), không dùng để chọn tham số.
- **Baseline:** từ điển từ khoá khía cạnh + từ khen/chê (en/vi, bỏ dấu), lưu trong `lexicon.json`.
- **Chỉ số báo cáo, trên cả CV (chia theo tour) và tập viết tay:**
  - F1 phát hiện khía cạnh (micro và theo từng khía cạnh);
  - accuracy và macro-F1 của cực, trên các khía cạnh đúng;
  - F1 cặp (khía cạnh, cực) từ đầu đến cuối.
- **Đầu ra:**
  - `model.json`, `predictions.json` (dùng cho test đối chiếu);
  - `backend/reports/review-aspects-eval.md`, có mục giới hạn: dữ liệu mô phỏng, nhãn suy từ điểm số, tập viết tay chỉ 81 câu.
- **Suy luận trong Node** (`backend/services/reviewAspects.js`): `analyze(text) -> { aspects: { [aspect]: { polarity, confidence } } }`.
- **Đánh giá mới:** sau khi khách gửi, ghi vào `aiAnalysis.aspectSentiments` (+1 / 0 / −1). Nếu bước này lỗi thì không chặn việc gửi đánh giá.

### B. Phân nhóm khách hàng (`backend/ml/segments/`)

- **Đặc trưng mỗi khách có booking đã thanh toán:**
  - R = số ngày từ lần đặt gần nhất;
  - F = số booking đã trả;
  - M = tổng chi;
  - chi trung bình mỗi chuyến;
  - tỷ lệ hủy.

  R, F, M và chi trung bình được biến đổi `log1p`, rồi chuẩn hoá z-score. Khách chưa có booking nào được xếp vào nhóm riêng "Chưa đặt tour".
- **Một hàm tính đặc trưng duy nhất ở Node** (`services/customerSegments.js`). Script `scripts/export-segment-features.js` xuất đặc trưng ra `data/features.json` cho Python dùng.
- **Huấn luyện bằng Python** (`train.py`):
  - chạy K-Means với k từ 2 đến 8 và báo cáo silhouette cho mọi k;
  - **chọn k tốt nhất trong khoảng 4–7**, vì admin cần ít nhất 4 nhóm hành động được; lý do này ghi rõ trong báo cáo;
  - **baseline:** phân nhóm RFM theo luật ngũ phân vị;
  - **so với kiểu hành vi đã sinh** (`personas.json`) bằng chỉ số ARI, ghi rõ là "đáp án do chính mình sinh ra".
- **Đặt tên nhóm tự động theo tâm cụm (đơn vị gốc), không trùng tên:**

  | Tên nhóm | Đặc điểm tâm cụm |
  |---|---|
  | VIP trung thành | M cao nhất, R thấp |
  | Sắp rời bỏ | R lớn |
  | Khách mới | F ≈ 1, R nhỏ |
  | Mua một lần | F ≈ 1, R lớn |
  | Săn giá rẻ | chi trung bình thấp |
  | Khách thường xuyên | còn lại |

  Mỗi tên đi kèm một gợi ý hành động.
- **Đầu ra:** `model.json` (scaler, tâm cụm, tên, chỉ số) và `backend/reports/customer-segments-eval.md`.
- **Gán nhóm trong Node:** chọn tâm cụm gần nhất, luôn tính trên dữ liệu mới nhất.

### API (`backend/routes/admin-ml.js`, gắn vào `/api/admin/ml`, chỉ admin)

- `GET /reviews/insights`:
  - bảng tour × khía cạnh (số khen / trung tính / chê, % chê);
  - top khía cạnh bị chê;
  - danh sách mâu thuẫn: 4–5 sao nhưng có khía cạnh bị chê với độ tin cậy ≥ 0,6, hoặc 1–2 sao nhưng có khía cạnh được khen;
  - chỉ số mô hình.
- `POST /reviews/analyze { text }`: kết quả `analyze`, để demo trực tiếp.
- `GET /segments`:
  - các nhóm: tên, số khách, % doanh thu, R/F/M trung bình, gợi ý hành động;
  - điểm cho biểu đồ phân tán;
  - thành viên mỗi nhóm;
  - chỉ số mô hình.

### Dashboard (`travelie_dashboard`)

- **Hai mục mới ở Sidebar:** "Review Insights" và "Customer Segments" (giao diện tiếng Anh như các trang khác).
- **Trang Review Insights:**
  - bảng nhiệt tour × khía cạnh, màu theo % chê;
  - top phàn nàn;
  - danh sách đánh giá mâu thuẫn;
  - ô "Try the model" để gõ thử một câu.
- **Trang Customer Segments:**
  - thẻ cho từng nhóm (số khách, % doanh thu, gợi ý hành động);
  - biểu đồ phân tán Recharts (R theo trục ngang, M theo trục dọc, màu theo nhóm);
  - bảng thành viên, xuất Excel bằng `xlsx`.

## Để người làm tự quyết

- Giá trị C, ngưỡng, `min_df`; màu sắc và bố cục chi tiết; nội dung câu gợi ý hành động.

## Cách nói khi bảo vệ

- **Dữ liệu là mô phỏng.** Số liệu chính của A lấy từ tập viết tay. ARI của B chỉ cho thấy K-Means tìm lại được cấu trúc đã sinh.

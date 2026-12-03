# Dashboard ML: chỉ hiển thị kết quả (thiết kế ngắn)

## Mục đích
Người dùng dashboard là quản trị viên. Họ cần thấy kết quả kinh doanh: khách phàn nàn gì, ở tour nào, khách thuộc nhóm nào và nên chăm sóc ra sao. Họ không cần biết thuật toán. Phần thuật toán, độ đo và việc cho mô hình chạy thử được tác giả trình bày trước hội đồng, bằng script chạy trong terminal.

Làm ngay, trước khi nộp báo cáo, để ảnh trong báo cáo khớp với dashboard lúc demo. Tác giả đã duyệt hướng này.

## Phạm vi
**Review Insights** (`travelie_dashboard/src/pages/ML/ReviewInsights.jsx`)
- Bỏ ô "Try the model": bỏ component `TryModel` và hàm `mlAPI.analyzeReview` ở frontend.
- Dòng mô tả: bỏ "TF-IDF + logistic regression" và "Pair F1 …". Thay bằng câu kết quả: số đánh giá, 6 khía cạnh.
- Thẻ "Top complaints" rộng hết hàng.
- Danh sách đánh giá mâu thuẫn:
  - bỏ "(model confidence ≥ 60%)" và "N aspect flags";
  - bỏ % độ tin cậy trên nhãn;
  - giữ khía cạnh và khen/chê.

**Customer Segments** (`.../CustomerSegments.jsx`)
- Dòng mô tả: bỏ "RFM + K-Means (k, silhouette …)". Thay bằng "Customers are grouped into N groups by booking behaviour…". Giữ câu "recomputed … on every load".
- Các thẻ, biểu đồ phân tán, bảng và nút xuất Excel giữ nguyên.

**Script demo cho thuyết trình** (không cần DB, không cần OpenAI)
- `backend/ml/reviews/demo.js "<câu đánh giá>"`: in khía cạnh, khen/chê, xác suất nhắc tới và độ tin cậy dưới dạng thanh, kèm độ đo đã lưu trong model.json (mô hình so với từ điển, ngoài fold và viết tay). Không truyền tham số thì vào chế độ gõ từng câu, giống `ml/router/demo.js`.
- `backend/ml/segments/demo.js [--recency N --frequency N --monetary N --cancel R]`:
  - in k, silhouette theo từng k (dạng thanh), so sánh với luật RFM, ARI, và tâm cụm kèm tên nhóm;
  - nếu có tham số thì gán nhóm cho khách giả định.
- Thêm `npm run demo:router`, `demo:reviews`, `demo:segments` trong `backend/package.json`.

**Báo cáo** (`HQM-sua.docx`)
- 4.6.6:
  - bỏ câu "Trang cũng có ô nhập thử một câu đánh giá…";
  - thêm câu: việc chạy thử mô hình được thực hiện bằng script demo, dashboard chỉ hiển thị kết quả.
- Chụp lại Hình 4.11 và 4.12. Kiểm tra mục 4.7.2 và 5.x có câu nào nhắc ô nhập thử.

## Không làm
- Giữ API backend `POST /api/admin/ml/reviews/analyze` (không xóa tính năng backend), chỉ bỏ phía dashboard.
- Không đổi mô hình, dữ liệu hay cách tính.

## Kiểm chứng
- `npm run build` của dashboard thành công.
- `npm run test:chat` (gồm ml-models) vẫn đạt.
- Chạy hai script demo ra kết quả.
- Chụp lại hai trang để xem.
- Cập nhật báo cáo, cập nhật PDF, gửi Codex xác nhận khi có hạn mức.

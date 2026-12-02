# 🚀 HƯỚNG DẪN CHẠY HỆ THỐNG CMP TRAVEL

## 📋 Tổng quan
Hệ thống có 2 tiến trình:
1. **Backend** (port 3000): API, website (thư mục `frontend`), **Smart Tour** (`/api/smart-tour`) và **AI Chatbot** (`/api/chatbot`, LangGraph agent chạy ngay trong Express).
2. **React Dashboard** (port 5173): trang quản trị.

> Không mở website bằng server riêng (ví dụ `python -m http.server 8080`). Nhiều trang gọi
> API bằng đường dẫn tương đối `/api/...`, nên phải chạy chung port với backend.

---

## 🔧 Chuẩn bị
- Node.js >= 18
- MongoDB Atlas đang hoạt động, `MONGODB_URI` trong `backend/.env`
- `OPENAI_API_KEY` trong `backend/.env` (thiếu key thì chatbot chạy chế độ tìm theo từ khoá)
- Python + `detoxify` (không bắt buộc): chỉ dùng cho kiểm duyệt bình luận, thiếu thì tự chuyển sang luật

---

## 🚀 Cách chạy

### Nhanh
Double-click `start_all.bat` ở thư mục gốc. Tắt: `stop_all.bat`.

### Thủ công
```powershell
# Terminal 1: backend + website + chatbot + Smart Tour
cd backend
npm install   # lần đầu
npm start

# Terminal 2: dashboard
cd travelie_dashboard
npm install   # lần đầu
npm run dev
```

**Dữ liệu mô phỏng cho ML dashboard** (khoảng 300 khách, 1.100+ booking trong 18 tháng, khoảng 730 đánh giá do Gemini viết; thiết kế tại `docs/superpowers/specs/2026-12-02-dashboard-ml-data-design.md`). Đây là **dữ liệu mô phỏng**, phải nói rõ khi trình bày.

- **Chạy lại 1–2 ngày trước buổi bảo vệ.** Dashboard tính "30 ngày gần nhất" theo ngày xem, nên cần dịch dữ liệu về hôm nay. Đánh giá được lấy lại từ đệm, không gọi Gemini:
  ```
  cd backend
  node scripts/seed-ml-data.js
  node scripts/seed-ml-reviews.js
  ```
- **Xem trước, không ghi gì:** thêm `--dry-run`.
- **Gỡ toàn bộ dữ liệu mô phỏng:** `node scripts/seed-ml-data.js --clean`. Lệnh này trả lại số ghế, và có sao lưu trong `backend/backups/`.
- Nếu `seed-ml-reviews.js` báo đệm còn thiếu (ít gặp), cần `CHAT_PROVIDER=gemini` để sinh phần thiếu.

**Hai mô hình ML của dashboard** (trang *Review Insights* và *Customer Segments*; thiết kế tại `docs/superpowers/specs/2026-12-02-dashboard-ml-models-design.md`). Cần Python 3 + scikit-learn.

- **Huấn luyện lại** (ghi `model.json` và báo cáo trong `backend/reports/`):
  ```
  cd backend
  npm run train:reviews     # mô hình A: cảm xúc theo khía cạnh (vài phút, chỉ đọc file, không cần DB)
  npm run train:segments    # mô hình B: phân nhóm khách (đọc booking từ DB)
  ```
- **Sau mỗi lần nạp lại dữ liệu mô phỏng** (`seed-ml-data.js`), chạy lại `npm run train:segments`: tâm cụm và tên nhóm phụ thuộc dữ liệu. Mô hình A không cần chạy lại.
- Thiếu `model.json` thì hai trang báo "Model not trained yet" (API trả 503), các trang khác vẫn chạy bình thường.

**Nhà cung cấp LLM (`CHAT_PROVIDER` trong `backend/.env`):** `gemini` dùng key Google AI Studio miễn phí (`GEMINI_API_KEY`) để thử nghiệm hằng ngày (model `gemini-flash-lite-latest`, RAG tìm theo từ khoá). **Trước buổi bảo vệ đổi thành `openai`** (`OPENAI_API_KEY` có credit): demo và mọi bài đo (`eval-chat-verify`, `eval-chat-router`) phải chạy trên gpt-4o / gpt-4o-mini.

**Bộ định tuyến ML của chatbot:** đặt `CHAT_ROUTER=tools` (chỉ gửi công cụ cần thiết) hoặc `CHAT_ROUTER=full` (thêm chọn model theo nhóm) trong `backend/.env`. Mặc định `tools` (độ tin cậy thấp thì tự dùng đủ công cụ); đặt `CHAT_ROUTER=off` để tắt.

## 🌐 Địa chỉ
- **Website:** http://localhost:3000
- **Smart Tour:** http://localhost:3000/smart-tour.html
- **Admin Dashboard:** http://localhost:5173
- **Chatbot:** widget góc phải dưới trên mọi trang

---

## 🧪 Kiểm tra
```powershell
cd backend
npm run test:chat          # chatbot: độ bền, bộ nhớ, công cụ (không tốn tiền)
npm run test:chat:live     # chatbot với OpenAI thật (tốn tiền)
npm run eval:smart-tour    # Smart Tour: đúng đắn, baseline, độ nhạy trọng số (chỉ đọc DB)
npm run eval:chat-verify   # chatbot: ablation node verify, gpt-4o vs gpt-4o-mini (tốn ~$3 OpenAI)
npm run train:router       # huấn luyện lại bộ định tuyến ML (Python + scikit-learn), ghi reports/chat-router-eval.md
python ml/router/count_tokens.py   # ước tính token tiết kiệm (không gọi OpenAI)
node scripts/eval-chat-router.js  # đo đầu cuối off/tools/full (cần credit OpenAI)
node scripts/verify-data-quality.js
```

---

## ❌ Lỗi thường gặp

**Port đang bận**
```powershell
netstat -ano | findstr :3000
taskkill /PID [PID] /F
```

**MongoDB connection failed**: kiểm tra mạng và `MONGODB_URI`.

**OpenAI quota exceeded**: xem https://platform.openai.com/usage. Chatbot vẫn trả lời bằng chế độ dự phòng.

**Chatbot không tìm được bài blog/hướng dẫn**: dựng lại chỉ mục
```powershell
cd backend
node scripts/build-chat-index.js
```

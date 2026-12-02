# Dữ liệu của bộ định tuyến chatbot

| File | Số câu | Nguồn | Dùng để |
|---|---|---|---|
| `train.jsonl` | 720 (60 × 12 nhãn) | **Do LLM (Claude) viết**, có kiểm duyệt nhãn | Huấn luyện, kiểm định chéo |
| `test_real.jsonl` | 32 | **Câu hỏi thật** của người dùng trong collection `chatconversations` | Kiểm tra trên dữ liệu thật |
| `test_handwritten.jsonl` | 56 | Câu hỏi của 2 bộ eval chatbot (`tests/chat/eval-live.test.js`, `scripts/eval-chat-verify.js`) | Kiểm tra trên câu viết tay độc lập |

Mỗi dòng: `{"text", "label", "lang": "vi"|"en", "source": "llm"|"real"|"eval-live"|"eval-verify"}`.

**Cách gán nhãn**
- 12 nhãn và công cụ tương ứng: `../labels.json`.
- `test_real.jsonl` có thêm nhãn `context` cho câu tiếp nối chỉ hiểu được nhờ lượt trước ("adjust for me pls", "maldives"). Các câu này không tính vào F1; dùng để đo đường lui.
- `test_handwritten.jsonl`: nhãn suy từ công cụ mà bộ eval bắt buộc gọi (`quote_price` → `price`...). Đã bỏ 7 câu trùng với tập thật.
- `train.jsonl`: khoảng một nửa tiếng Việt (có dấu và không dấu/viết tắt), một nửa tiếng Anh; có lỗi chính tả, câu ghép, tên tour có trong DB và tên không có (Hà Nội, Bali, Dubai...).

**Chống rò dữ liệu:** `python backend/ml/router/check_data.py` báo lỗi nếu câu kiểm tra nào trùng (sau khi bỏ dấu, viết thường) hoặc gần trùng (Jaccard 3-gram ký tự ≥ 0,6) với câu huấn luyện. Khi viết mẫu ban đầu đã thay 12 câu trùng. Sau đó Codex duyệt chéo tìm thêm 8 câu gần chép (ngưỡng cũ 0,9 bỏ lọt), nên đã hạ ngưỡng xuống 0,6, thay các câu đó và huấn luyện lại; kết quả trên tập kiểm tra không đổi. Danh sách nhãn mơ hồ Codex nêu nằm trong `label-audit.md`.

**Giới hạn cần nói rõ:** tập huấn luyện do LLM sinh nên có thể "sạch" hơn câu thật, và người viết tập huấn luyện đã nhìn thấy các câu kiểm tra (chỉ chặn được câu trùng/gần trùng, không chặn được việc diễn đạt cùng ý). Vì vậy kết quả trên `test_real.jsonl` là con số quan trọng nhất, và nên được đo lại khi có log người dùng mới.

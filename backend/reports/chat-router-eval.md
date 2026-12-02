# Đánh giá bộ định tuyến chatbot

## 1. Phân loại ý định

> Sinh bởi `python backend/ml/router/train.py` lúc 2026-12-02T05:41:01.531278+00:00.
> Tập huấn luyện gồm 720 câu do LLM sinh. Mỗi câu được dự đoán một lần ngoài fold trong 5 fold phân tầng. Hai tập kiểm tra không tham gia huấn luyện, chọn C hay chọn ngưỡng.
> Chấm 27 câu thật và 56 câu viết tay. Loại 5 câu thật mang nhãn `context` khỏi cả hai chỉ số.

**Giới hạn phương pháp (cần nêu khi trình bày):**
- Người viết tập huấn luyện đã nhìn thấy các câu kiểm tra. `check_data.py` chỉ chặn câu trùng hoặc gần trùng (Jaccard 3-gram ký tự ≥ 0,6), không chặn được việc diễn đạt cùng ý.
- Bảng nhãn → công cụ (`labels.json`) đã được mở rộng **sau khi xem lỗi trên chính các tập kiểm tra này**. Vì vậy chỉ số "câu được định tuyến có đủ công cụ" trên các tập này là kết quả sau chỉnh, không phải ước lượng độc lập cho khách mới.
- Tập thật nhỏ (27 câu được chấm) và không có câu nào mang nhãn chính `price`, `refund`, `my_bookings`, `travel_knowledge`.
- Cần một tập hội thoại mới, gán nhãn sau khi đã đóng băng mô hình và cấu hình, để có ước lượng độc lập.

Macro-F1 lấy trung bình trên 12 nhãn, tính 0 cho nhãn thiếu.

| Mô hình | Tập sinh (accuracy / macro-F1) | Tập thật | Tập viết tay |
|---|---:|---:|---:|
| Luật từ khoá | 0.4194 / 0.4544 | 0.4815 / 0.2243 | 0.6607 / 0.5879 |
| Logistic | 0.7611 / 0.7625 | 0.6667 / 0.4429 | 0.9286 / 0.8366 |
| SVM | 0.7944 / 0.7939 | 0.7778 / 0.5135 | 0.9464 / 0.8500 |

Chọn SVM theo macro-F1 ngoài fold, C = 2. Ngưỡng chính 0.7148865932357289, ngưỡng nhãn thứ hai 0,25.

### Độ phủ theo ngưỡng của mô hình đã chọn

Mỗi ô ghi số câu đạt ngưỡng / tổng số câu và accuracy trên số câu đạt ngưỡng. Dấu — biểu thị tập rỗng.

| Ngưỡng | Ngoài fold | Thật | Viết tay |
|---|---:|---:|---:|
| 0.3 | 704/720 (80.82%) | 27/27 (77.78%) | 56/56 (94.64%) |
| 0.4 | 665/720 (83.46%) | 27/27 (77.78%) | 55/56 (96.36%) |
| 0.5 | 578/720 (86.51%) | 25/27 (80.00%) | 55/56 (96.36%) |
| 0.6 | 490/720 (90.61%) | 24/27 (79.17%) | 53/56 (96.23%) |
| 0.7 | 397/720 (94.46%) | 22/27 (81.82%) | 50/56 (96.00%) |
| 0.8 | 251/720 (97.21%) | 16/27 (93.75%) | 41/56 (97.56%) |
| 0.9 | 48/720 (97.92%) | 3/27 (100.00%) | 11/56 (100.00%) |
| Đã chọn | 374/720 (95.19%) | 22/27 (81.82%) | 50/56 (96.00%) |

### Ma trận nhầm lẫn của mô hình đã chọn

Hàng là nhãn thật. Các cột là nhãn dự đoán theo thứ tự blog, chitchat, departures, hotel_guide, my_bookings, plan_trip, price, refund, search_tours, site_help, tour_info, travel_knowledge.

#### Ngoài fold

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 57 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 1 |
| 2. chitchat | 1 | 46 | 1 | 0 | 0 | 1 | 1 | 0 | 3 | 6 | 1 | 0 |
| 3. departures | 0 | 0 | 44 | 0 | 5 | 0 | 3 | 0 | 0 | 0 | 7 | 1 |
| 4. hotel_guide | 0 | 0 | 1 | 54 | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 1 |
| 5. my_bookings | 0 | 1 | 3 | 2 | 46 | 0 | 0 | 3 | 3 | 1 | 1 | 0 |
| 6. plan_trip | 0 | 2 | 1 | 0 | 0 | 49 | 0 | 0 | 6 | 0 | 0 | 2 |
| 7. price | 0 | 2 | 4 | 0 | 0 | 1 | 46 | 0 | 0 | 0 | 5 | 2 |
| 8. refund | 0 | 1 | 2 | 0 | 0 | 0 | 0 | 56 | 0 | 1 | 0 | 0 |
| 9. search_tours | 3 | 2 | 0 | 0 | 0 | 8 | 2 | 0 | 42 | 0 | 2 | 1 |
| 10. site_help | 1 | 5 | 0 | 1 | 3 | 1 | 0 | 2 | 1 | 44 | 1 | 1 |
| 11. tour_info | 0 | 0 | 7 | 2 | 0 | 2 | 5 | 0 | 2 | 0 | 39 | 3 |
| 12. travel_knowledge | 1 | 2 | 1 | 1 | 0 | 2 | 0 | 0 | 0 | 2 | 2 | 49 |

#### Thật

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2. chitchat | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| 3. departures | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 4. hotel_guide | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5. my_bookings | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 6. plan_trip | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 2 | 0 | 0 | 0 |
| 7. price | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 8. refund | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 9. search_tours | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| 10. site_help | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 2 | 0 |
| 11. tour_info | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| 12. travel_knowledge | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

#### Viết tay

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2. chitchat | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 |
| 3. departures | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 4. hotel_guide | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5. my_bookings | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 6. plan_trip | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| 7. price | 0 | 0 | 0 | 0 | 0 | 0 | 29 | 0 | 0 | 0 | 0 | 0 |
| 8. refund | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 0 | 0 | 0 | 0 |
| 9. search_tours | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 3 | 0 | 0 | 0 |
| 10. site_help | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 |
| 11. tour_info | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| 12. travel_knowledge | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |

## 2. Token ước tính (không gọi OpenAI)

> Sinh bởi `python backend/ml/router/count_tokens.py`. Đếm bằng `tiktoken` `cl100k_base` (bộ mã GPT-4; bản tiktoken trên máy chưa có `o200k_base` của gpt-4o, nên số token tuyệt đối lệch một ít, tỉ lệ tiết kiệm gần như không đổi).
> Quyết định định tuyến lấy từ `router.js` thật (ngưỡng, câu tiếp nối, câu ghép, nhiều câu hỏi). Tập kiểm tra không ghi vị trí lượt thật, nên báo **2 kịch bản biên**: mọi câu là lượt đầu, và mọi câu đều đã có lượt trước (bộ lọc câu tiếp nối chặt nhất). Lưu lượng thật nằm giữa hai mức này.
> **Phạm vi:** chỉ prompt hệ thống mẫu + mô tả công cụ của **lần gọi model đầu tiên**, trung bình theo câu hỏi. Không tính lịch sử, kết quả công cụ, các lần gọi sau (có thể mở đủ công cụ sau verify, hoặc không gửi công cụ khi hết vòng), và việc đổi công cụ có thể đổi số vòng gọi. Vì vậy đây **không phải** % tiết kiệm trên tổng token hay chi phí mỗi câu trả lời; con số đó chỉ có khi chạy `scripts/eval-chat-router.js` với OpenAI.

Prompt hệ thống: **1236** token. Mô tả 12 công cụ: **2323** token. Gửi đủ (như hiện tại): **3559** token mỗi lần gọi.

| Kịch bản | Tập | Số câu | Được định tuyến | Lý do đi đường lui | Token TB/lần gọi (hiện tại → có router) | Tiết kiệm phần công cụ | Tiết kiệm cả prompt | Cận trên (mọi câu được định tuyến) |
|---|---|---|---|---|---|---|---|---|
| lượt đầu | test_real.jsonl | 32 | 22 (69%) | compound request: 2, low confidence: 8 | 3559 → 2220 | 57.6% | 37.6% | 52.6% |
| lượt đầu | test_handwritten.jsonl | 56 | 39 (70%) | compound request: 11, low confidence: 6 | 3559 → 2365 | 51.4% | 33.5% | 47.5% |
| đã có lượt trước | test_real.jsonl | 32 | 13 (41%) | compound request: 2, follow-up: 12, low confidence: 5 | 3559 → 2768 | 34.0% | 22.2% | 52.6% |
| đã có lượt trước | test_handwritten.jsonl | 56 | 35 (62%) | compound request: 11, follow-up: 4, low confidence: 6 | 3559 → 2497 | 45.7% | 29.8% | 47.5% |

Mô tả công cụ lớn nhất: `plan_trip` 516, `quote_price` 240, `get_guide_options` 220 token.

# Đánh giá bộ định tuyến chatbot

## 1. Phân loại ý định

> Sinh bởi `python backend/ml/router/train.py` lúc 2026-12-02T04:22:34.614239+00:00.
> Tập huấn luyện gồm 60 câu do LLM sinh. Mỗi câu được dự đoán một lần ngoài fold trong 5 fold phân tầng. Hai tập kiểm tra được giữ riêng.
> Chấm 27 câu thật và 56 câu viết tay. Loại 5 câu thật mang nhãn `context` khỏi cả hai chỉ số.

Macro-F1 lấy trung bình trên 12 nhãn, tính 0 cho nhãn thiếu.

| Mô hình | Tập sinh (accuracy / macro-F1) | Tập thật | Tập viết tay |
|---|---:|---:|---:|
| Luật từ khoá | 0.5667 / 0.6088 | 0.4815 / 0.2243 | 0.6607 / 0.5879 |
| Logistic | 0.3667 / 0.3556 | 0.5185 / 0.2913 | 0.7321 / 0.5883 |
| SVM | 0.3333 / 0.2987 | 0.5185 / 0.2867 | 0.6964 / 0.4812 |

Chọn Logistic theo macro-F1 ngoài fold, C = 2. Ngưỡng chính 0.9999999999999999, ngưỡng nhãn thứ hai 0,25.

### Độ phủ theo ngưỡng của mô hình đã chọn

Mỗi ô ghi số câu đạt ngưỡng / tổng số câu và accuracy trên số câu đạt ngưỡng. Dấu — biểu thị tập rỗng.

| Ngưỡng | Ngoài fold | Thật | Viết tay |
|---|---:|---:|---:|
| 0.3 | 0/60 (—) | 1/27 (100.00%) | 0/56 (—) |
| 0.4 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| 0.5 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| 0.6 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| 0.7 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| 0.8 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| 0.9 | 0/60 (—) | 0/27 (—) | 0/56 (—) |
| Đã chọn | 0/60 (—) | 0/27 (—) | 0/56 (—) |

### Ma trận nhầm lẫn của mô hình đã chọn

Hàng là nhãn thật. Các cột là nhãn dự đoán theo thứ tự blog, chitchat, departures, hotel_guide, my_bookings, plan_trip, price, refund, search_tours, site_help, tour_info, travel_knowledge.

#### Ngoài fold

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| 2. chitchat | 1 | 1 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| 3. departures | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 2 |
| 4. hotel_guide | 0 | 0 | 1 | 2 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 |
| 5. my_bookings | 0 | 0 | 1 | 0 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 6. plan_trip | 0 | 2 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| 7. price | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 1 | 1 | 0 | 1 | 0 |
| 8. refund | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 3 | 0 | 0 | 0 | 0 |
| 9. search_tours | 1 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 1 | 0 | 1 | 0 |
| 10. site_help | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 3 | 0 | 0 |
| 11. tour_info | 0 | 1 | 2 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 1 |
| 12. travel_knowledge | 1 | 0 | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |

#### Thật

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2. chitchat | 0 | 3 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 0 |
| 3. departures | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 4. hotel_guide | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5. my_bookings | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 6. plan_trip | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 2 |
| 7. price | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 8. refund | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 9. search_tours | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 10. site_help | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 0 | 0 |
| 11. tour_info | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 12. travel_knowledge | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

#### Viết tay

| Nhãn | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. blog | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2. chitchat | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 3. departures | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| 4. hotel_guide | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 5. my_bookings | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 6. plan_trip | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| 7. price | 0 | 0 | 5 | 1 | 0 | 0 | 22 | 0 | 0 | 0 | 1 | 0 |
| 8. refund | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 2 | 0 | 0 |
| 9. search_tours | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 4 | 0 | 0 | 0 |
| 10. site_help | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 11. tour_info | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 |
| 12. travel_knowledge | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 1 |

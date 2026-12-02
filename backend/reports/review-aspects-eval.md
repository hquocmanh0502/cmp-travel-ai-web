# Đánh giá mô hình cảm xúc theo khía cạnh (đánh giá tour)

> Sinh bởi `python backend/ml/reviews/train.py` lúc 2026-12-02T16:06:56.479239+00:00.
> Tập huấn luyện: 1118 đánh giá do Gemini viết (819 đánh giá đầy đủ `data/generated.jsonl` + 299 đánh giá ngắn `data/generated_short.jsonl`), 36 tour. Kiểm tra chéo 5 fold **chia theo tour** (tour ở tập kiểm tra không có trong tập huấn luyện).
> Tập kiểm tra chính: 81 câu viết tay (`data/test_handwritten.jsonl`), 35 câu tiếng Việt (có câu không dấu, viết tắt); soạn riêng với sự hỗ trợ của trợ lý AI Claude (không do Gemini sinh), không dùng để chọn tham số.
> Mô hình: TF-IDF word (1,2) + char (2,5), mỗi khía cạnh 2 hồi quy logistic (nhắc tới / cực). C = 3.0 chọn theo F1 cặp ngoài fold.

## 1. Kết quả chính

| Phương pháp | Tập | Phát hiện khía cạnh (micro-F1) | Cực: accuracy | Cực: macro-F1 | F1 cặp (khía cạnh, cực) |
|---|---|---:|---:|---:|---:|
| Từ điển từ khoá (baseline) | Ngoài fold (Gemini) | 87.9% | 56.9% | 52.5% | 48.4% |
| Từ điển từ khoá (baseline) | Viết tay | 95.0% | 64.0% | 64.4% | 61.0% |
| **Mô hình** | Ngoài fold (Gemini) | 88.8% | 89.8% | 76.7% | 79.9% |
| **Mô hình** | Viết tay | 79.2% | 65.0% | 56.4% | 49.7% |

Cực được chấm trên các khía cạnh **có thật** trong nhãn (tách khỏi lỗi phát hiện). F1 cặp tính đúng khi cả khía cạnh lẫn cực đều đúng.

## 2. Phát hiện khía cạnh theo từng khía cạnh (F1)

| Khía cạnh | Ngưỡng | Từ điển, viết tay | Mô hình, ngoài fold | Mô hình, viết tay |
|---|---:|---:|---:|---:|
| Hướng dẫn viên | 0.55 | 97.0% | 93.5% | 88.2% |
| Khách sạn | 0.55 | 100.0% | 92.4% | 78.8% |
| Di chuyển | 0.55 | 90.9% | 86.6% | 66.7% |
| Ăn uống | 0.55 | 94.7% | 90.4% | 88.2% |
| Hoạt động | 0.45 | 89.7% | 79.3% | 63.4% |
| Giá cả | 0.50 | 97.0% | 88.2% | 90.3% |

## 3. Trước và sau khi bổ sung đánh giá ngắn (tập viết tay)

| Phiên bản | Phát hiện (micro-F1) | Cực: accuracy | Cực: macro-F1 | F1 cặp |
|---|---:|---:|---:|---:|
| v1: chỉ đánh giá đầy đủ | 78.3% | 65.0% | 60.2% | 50.2% |
| **v2: + đánh giá ngắn (dùng trên dashboard)** | 79.2% | 65.0% | 56.4% | 49.7% |

v1 thua baseline từ điển trên tập viết tay: đánh giá Gemini dài trung bình ~320 ký tự, câu viết tay ~64 ký tự, nhiều câu viết tắt / không dấu. Đánh giá ngắn được bổ sung **sau khi** thấy kết quả này, nên v2 trên tập viết tay là kết quả sau chỉnh, không phải ước lượng độc lập. Tập viết tay vẫn không dùng để chọn C hay ngưỡng.

### Cực theo cả câu hay theo mệnh đề

Câu trộn khen và chê ("HDV tuyệt vời nhưng đồ ăn quá tệ") làm mô hình gán cực của cả câu cho mọi khía cạnh. Cách theo mệnh đề: vẫn phát hiện khía cạnh trên cả câu, nhưng cực của mỗi khía cạnh lấy từ mệnh đề (tách theo dấu câu và từ tương phản but / however / nhưng / tuy nhiên) có xác suất nhắc tới khía cạnh đó cao nhất.

| Cách tính cực | F1 cặp ngoài fold (Gemini) | F1 cặp viết tay | Cực accuracy viết tay |
|---|---:|---:|---:|
| Cả câu | 79.6% | 48.7% | 64.0% |
| Theo mệnh đề | 79.8% | 49.7% | 65.0% |

Chọn **theo mệnh đề** theo F1 cặp ngoài fold (không dùng tập viết tay). Cách theo mệnh đề cũng được thêm sau khi xem lỗi trên tập viết tay.

## 4. Giới hạn (cần nêu khi trình bày)

- **Baseline từ điển được viết sau tập kiểm tra, bởi cùng một người** (có sẵn "hdv", "ks", "dua don"...), nên điểm của baseline trên tập viết tay bị thổi phồng; trên dữ liệu ngoài fold baseline thấp hơn hẳn.
- Dữ liệu huấn luyện là **đánh giá mô phỏng** do Gemini viết theo điểm 6 khía cạnh cho trước; nhãn cực suy từ điểm (4–5 khen, 3 trung tính, 1–2 chê), khía cạnh được nhắc do chính Gemini khai báo.
- Số liệu ngoài fold có thể cao hơn thực tế vì cùng một "người viết" (Gemini). Con số chính là **tập viết tay** (Claude viết, khác tác giả), nhưng chỉ có 81 câu nên khoảng tin cậy rộng.
- Ngưỡng phát hiện chọn trên dự đoán ngoài fold của chính tập huấn luyện nên F1 ngoài fold hơi lạc quan.
- Mô hình dựa trên từ ngữ (n-gram): khó với mỉa mai, phủ định xa, hoặc câu so sánh.

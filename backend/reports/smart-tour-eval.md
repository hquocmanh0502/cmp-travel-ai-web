# Đánh giá Smart Tour

> Sinh bởi `node scripts/eval-smart-tour.js --n=50 --brute=12 --seed=2026` lúc 2026-12-02 03:37 UTC.
> Dữ liệu: 36 tour, 606 chuyến khởi hành. Script chỉ đọc DB.
> 50 kịch bản sinh ngẫu nhiên có seed (5–14 ngày, ngân sách $400–1.300/ngày/người, 1–4 người lớn, 25% có trẻ em, 1–3 sở thích).

## 1. Đúng đắn: DFS cắt nhánh so với vét cạn

Vét cạn liệt kê **mọi hoán vị 1–3 tour × mọi tổ hợp ngày khởi hành**, chỉ kiểm tra ràng buộc ở cuối. Hai bên dùng chung mô hình chặng nối (`planConnection`) và cùng hàm chấm điểm, nhưng vét cạn không dùng code tìm kiếm của Smart Tour.

| Chỉ số | Kết quả |
|---|---|
| Số kịch bản | 12 |
| Kế hoạch DFS vi phạm ràng buộc (sai) | **0** |
| Chuỗi tour hợp lệ mà DFS bỏ sót | **0** |
| Kịch bản DFS tìm đúng điểm cao nhất | **12/12** |
| Kịch bản top-6 hiển thị giống hệt | 12/12 |
| Phương án vét cạn phải kiểm tra (trung bình) | 163,644 |
| Phương án DFS sinh ra (trung bình) | 334 |
| Thời gian vét cạn / DFS (trung vị) | 2314 ms / 248 ms |

Tập kế hoạch hợp lệ của DFS **trùng khớp hoàn toàn** với vét cạn (4,004 kế hoạch), trong khi DFS chỉ phải sinh khoảng 624 lần ít phương án hơn nhờ cắt nhánh sớm.

<details><summary>Chi tiết từng kịch bản</summary>

| # | Kịch bản | DFS | Vét cạn (hợp lệ / đã kiểm) | Sai | Sót | Điểm max DFS / vét cạn | ms DFS / vét cạn |
|---|---|---|---|---|---|---|---|
| 1 | 7d, 2026-12-30..2027-01-13, $4200/ng, 2NL, [food,photography,nightlife], balanced | 137 | 137 / 116,969 | 0 | 0 | 77.6 / 77.6 | 160 / 2267 |
| 2 | 10d, 2027-01-30..2027-02-13, $13000/ng, 2NL, [architecture], relaxed | 413 | 413 / 204,836 | 0 | 0 | 87.2 / 87.2 | 248 / 2501 |
| 3 | 9d, 2027-01-30..2027-03-01, $3600/ng, 4NL+1TE, [nature,museum,nightlife] | 470 | 470 / 171,143 | 0 | 0 | - / - | 370 / 2314 |
| 4 | 9d, 2027-01-09..2027-01-23, $11700/ng, 2NL+1TE, [beach,shopping] | 91 | 91 / 88,891 | 0 | 0 | 73.7 / 73.7 | 87 / 1120 |
| 5 | 14d, 2027-01-12..2027-02-11, $14000/ng, 2NL, [photography] | 824 | 824 / 404,858 | 0 | 0 | 83.9 / 83.9 | 489 / 3042 |
| 6 | 10d, 2027-01-12..2027-02-23, $13000/ng, 2NL+1TE, [photography,mountain,nightlife] | 425 | 425 / 96,988 | 0 | 0 | 78.2 / 78.2 | 277 / 1212 |
| 7 | 9d, 2027-01-01..2027-01-22, $7200/ng, 2NL, [museum] | 319 | 319 / 186,703 | 0 | 0 | 82.7 / 82.7 | 278 / 2454 |
| 8 | 7d, 2026-12-13..2027-01-24, $9100/ng, 4NL, [architecture,museum,culture], balanced | 305 | 305 / 116,969 | 0 | 0 | 86.5 / 86.5 | 341 / 2329 |
| 9 | 14d, 2027-01-23..2027-02-22, $8400/ng, 4NL+1TE, [nightlife], balanced | 386 | 386 / 188,134 | 0 | 0 | 66.8 / 66.8 | 237 / 1428 |
| 10 | 5d, 2027-01-18..2027-02-01, $2000/ng, 2NL, [shopping,museum] | 40 | 40 / 63,156 | 0 | 0 | 53.9 / 53.9 | 56 / 2059 |
| 11 | 12d, 2026-12-28..2027-01-11, $15600/ng, 4NL, [nightlife,photography,beach] | 531 | 531 / 294,489 | 0 | 0 | 76.8 / 76.8 | 238 / 2692 |
| 12 | 5d, 2026-12-24..2027-01-23, $6500/ng, 1NL+1TE, [architecture], balanced | 63 | 63 / 30,595 | 0 | 0 | 88.8 / 88.8 | 65 / 973 |

</details>

## 2. So với bộ lọc thông thường

Baseline: chỉ 1 tour, khởi hành trong khoảng ngày, đủ chỗ, không dài hơn số ngày khách có, giá ≤ ngân sách; sắp theo **giá rẻ nhất** hoặc **rating cao nhất**. So sánh top-3 (và top-1) bằng các chỉ số **độc lập với hàm điểm của Smart Tour**:

- *Sở thích có điểm tham quan*: tỉ lệ sở thích khách chọn mà chuyến đi có ít nhất 1 điểm tham quan thật (Wikidata/OSM) phù hợp.
- *Đáp ứng đủ mọi sở thích*: tỉ lệ kế hoạch có điểm tham quan cho **tất cả** sở thích.
- *Số ngày được dùng*: tổng ngày của chuyến / số ngày khách có.

| Hệ thống | Có kết quả | Sở thích có điểm TQ (top-3) | Đủ mọi sở thích (top-3) | Số ngày được dùng (top-3) | Thời tiết (top-3) | % ngân sách (top-3) | Sở thích có điểm TQ (top-1) | Số ngày được dùng (top-1) | Điểm Smart Tour của top-1* |
|---|---|---|---|---|---|---|---|---|---|
| Smart Tour | 90.0% | 97.8% | 95.2% | 82.3% | 0.30 | 86.3% | 100.0% | 80.7% | 74.5 |
| Lọc + rẻ nhất | 100.0% | 85.3% | 67.3% | 25.1% | 0.16 | 31.4% | 83.3% | 24.2% | 61.5 |
| Lọc + rating cao nhất | 100.0% | 83.1% | 64.0% | 31.8% | 0.17 | 35.1% | 83.3% | 24.2% | 61.5 |

\* Cột cuối chỉ để tham khảo: Smart Tour tối ưu chính điểm này nên đương nhiên cao hơn. Các cột còn lại là thước đo công bằng.

"Có kết quả" của Smart Tour thấp hơn là do **luật cố ý**: không đề xuất chuyến ngắn hơn số ngày khách có quá 3 ngày, và không đề xuất tour 2 ngày đứng một mình. Baseline thì sẵn sàng đưa tour 3 ngày cho khách có 14 ngày (xem cột "Số ngày được dùng"). Khi không có kết quả, Smart Tour trả về gợi ý nới ràng buộc nào.

## 3. Độ nhạy trọng số

Tăng/giảm từng trọng số 20% (chuẩn hoá lại tổng = 1), xếp hạng lại, so với kết quả gốc. Xét 38 kịch bản có ít nhất 3 kết quả.

- *Top-1 giữ nguyên*: kế hoạch đứng đầu không đổi.
- *Top-1 mới gần hoà điểm*: kế hoạch đứng đầu mới kém kế hoạch cũ không quá 1 điểm (thang 100) theo trọng số gốc, tức là chỉ đổi chỗ giữa hai phương án gần như ngang nhau.

| Thay đổi | Top-1 giữ nguyên | Top-1 mới gần hoà điểm | Top-3 trùng (trung bình) |
|---|---|---|---|
| interests ×0.8 | 89.5% | 100.0% | 93.9% |
| interests ×1.2 | 92.1% | 100.0% | 87.7% |
| weather ×0.8 | 92.1% | 100.0% | 88.6% |
| weather ×1.2 | 92.1% | 100.0% | 92.1% |
| duration ×0.8 | 92.1% | 100.0% | 86.8% |
| duration ×1.2 | 94.7% | 100.0% | 95.6% |
| budget ×0.8 | 100.0% | 100.0% | 99.1% |
| budget ×1.2 | 97.4% | 100.0% | 99.1% |
| pace ×0.8 | 100.0% | 100.0% | 97.4% |
| pace ×1.2 | 97.4% | 100.0% | 98.2% |
| group ×0.8 | 97.4% | 100.0% | 92.1% |
| group ×1.2 | 94.7% | 100.0% | 91.2% |
| connections ×0.8 | 92.1% | 100.0% | 95.6% |
| connections ×1.2 | 94.7% | 100.0% | 91.2% |
| distance ×0.8 | 92.1% | 100.0% | 95.6% |
| distance ×1.2 | 97.4% | 100.0% | 93.0% |
| Tất cả bằng nhau (1/8) | 57.9% | 73.7% | 65.8% |
| Bỏ sở thích (interests = 0) | 34.2% | 47.4% | 54.4% |

Với thay đổi ±20%: top-1 giữ nguyên trung bình **94.7%** (thấp nhất 89.5% ở *interests ×0.8*), top-1 mới gần hoà điểm trung bình **100.0%**, top-3 trùng trung bình **93.6%**. Đối chứng (đổi hẳn cấu trúc trọng số): top-3 trùng chỉ 65.8% (Tất cả bằng nhau (1/8)), 54.4% (Bỏ sở thích (interests = 0)).

## 4. Hiệu năng

| Chỉ số | Trung vị | p95 | Lớn nhất |
|---|---|---|---|
| Số phương án hợp lệ | 386 | 1039 | 1378 |
| Tìm kiếm DFS (ms) | 242 | 501 | 686 |
| Tính giá + chấm điểm + chọn (ms) | 8 | 25 | 29 |
| Tổng (ms, không tính nạp DB) | 254 | 523 | 711 |

Kịch bản không có kết quả nào: 5/50 (Smart Tour khi đó trả về gợi ý nới ràng buộc).

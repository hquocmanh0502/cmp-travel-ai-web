# Đánh giá mô hình phân nhóm khách hàng (RFM + K-Means)

> Sinh bởi `npm run train:segments` lúc 2026-12-02T16:05:19.256253+00:00.
> 287 khách có ít nhất một booking đã thanh toán. Đặc trưng: R (số ngày từ lần đặt gần nhất), F (số booking đã trả), M (tổng chi), chi trung bình mỗi chuyến, tỷ lệ hủy. R, F, M, chi trung bình biến đổi `log1p`, sau đó chuẩn hoá z-score. K-Means `n_init=20`, `random_state=0`.

## 1. Chọn số nhóm k

| k | Silhouette |
|---:|---:|
| 2 | 0.314 |
| 3 | 0.352 |
| 4 | 0.328 |
| 5 | 0.359 ← chọn |
| 6 | 0.356 |
| 7 | 0.336 |
| 8 | 0.333 |

Chọn k trong khoảng **4–7** (k = 5, silhouette cao nhất trong khoảng): admin cần ít nhất 4 nhóm để có hành động khác nhau; k = 2–3 có thể có silhouette cao hơn nhưng chỉ tách "mua nhiều / mua ít", không dùng được.

## 2. So với baseline luật RFM

| Phương pháp | Silhouette (cùng không gian chuẩn hoá) | ARI so với kiểu hành vi đã sinh |
|---|---:|---:|
| Luật RFM ngũ phân vị (baseline) | 0.194 | 0.434 |
| **K-Means (k = 5)** | 0.359 | 0.446 |

ARI tính trên 287 khách có kiểu hành vi trong `personas.json`. **Đây là đáp án do chính script sinh dữ liệu tạo ra**, chỉ cho biết mô hình tìm lại được cấu trúc đã cài vào, không phải độ chính xác trên khách thật.

## 3. Các nhóm (tâm cụm, đơn vị gốc)

| Nhóm | Số khách | % doanh thu | R (ngày) | F | M | Chi TB/chuyến | Tỷ lệ hủy | Gợi ý hành động |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Sắp rời bỏ | 89 | 26.2% | 99 | 4.1 | 23 440 | 5 797 | 0.0% | Gửi email "nhớ bạn" kèm mã giảm giá có hạn để kéo quay lại. |
| VIP trung thành | 60 | 51.5% | 33 | 6.7 | 68 324 | 10 369 | 2.7% | Chăm sóc riêng: ưu đãi hạng thành viên, mời trước tour mới và tour cao cấp. |
| Khách mới | 33 | 3.2% | 12 | 1.1 | 6 841 | 6 248 | 0.4% | Gửi gợi ý tour tiếp theo và ưu đãi cho lần đặt thứ hai. |
| Hay hủy tour | 44 | 14.1% | 94 | 3.4 | 24 222 | 7 187 | 24.7% | Gọi xác nhận trước ngày khởi hành, nhắc chính sách hủy và yêu cầu đặt cọc. |
| Mua một lần | 61 | 5.1% | 265 | 1.0 | 6 292 | 6 292 | 0.0% | Khảo sát lý do chưa quay lại, giới thiệu tour cùng khu vực đã đi. |

Tâm cụm đổi lại đơn vị gốc từ không gian log1p, nên R/F/M ở đây là trung bình nhân của nhóm, không phải trung bình cộng.

## 4. Đối chiếu với kiểu hành vi đã sinh

**K-Means**

| Nhóm \ kiểu đã sinh | loyal_high | regular | bargain | one_time | lapsed | new |
|---|---:|---:|---:|---:|---:|---:|
| Hay hủy tour | 0 | 22 | 14 | 0 | 8 | 0 |
| Khách mới | 0 | 1 | 1 | 7 | 0 | 24 |
| Mua một lần | 0 | 0 | 0 | 61 | 0 | 0 |
| Sắp rời bỏ | 0 | 24 | 45 | 0 | 20 | 0 |
| VIP trung thành | 30 | 28 | 0 | 0 | 2 | 0 |

**Luật RFM**

| Nhóm \ kiểu đã sinh | loyal_high | regular | bargain | one_time | lapsed | new |
|---|---:|---:|---:|---:|---:|---:|
| Khách mới | 0 | 0 | 0 | 16 | 0 | 24 |
| Khách thường xuyên | 0 | 38 | 32 | 0 | 0 | 0 |
| Mua một lần | 0 | 0 | 0 | 52 | 0 | 0 |
| Săn giá rẻ | 0 | 1 | 12 | 0 | 0 | 0 |
| Sắp rời bỏ | 0 | 19 | 14 | 0 | 30 | 0 |
| VIP trung thành | 30 | 17 | 2 | 0 | 0 | 0 |

## 5. Giới hạn (cần nêu khi trình bày)

- Dữ liệu là mô phỏng (`scripts/seed-ml-data.js`), sinh theo 6 kiểu hành vi; nhóm tìm được phản ánh cách sinh dữ liệu.
- Silhouette chỉ đo độ tách giữa các nhóm, không đo nhóm có hữu ích cho kinh doanh hay không.
- Tên nhóm đặt bằng luật trên tâm cụm; khi dữ liệu đổi, tên có thể đổi theo (chạy lại `npm run train:segments`).
- Khách chưa có booking đã thanh toán không vào mô hình, được xếp nhóm "Chưa đặt tour".

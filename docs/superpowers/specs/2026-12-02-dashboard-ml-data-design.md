# Dữ liệu cho ML trên dashboard (đánh giá tour + phân nhóm khách)

Ngày: 2026-12-02 · Trạng thái: đã duyệt (người dùng: "đồng ý, làm đi và dữ liệu làm sao cho đẹp dashboard")

## Mục đích

Đồ án cần một phần ML **cho dashboard admin** để trình bày trước hội đồng:

- **A.** Phân tích cảm xúc theo khía cạnh của đánh giá tour (6 khía cạnh có sẵn trong `content.detailedRating`).
- **B.** Phân nhóm khách hàng bằng RFM + K-Means.

Dữ liệu hiện tại không đủ cho cả hai:
- 257 bình luận đều sinh theo mẫu câu.
- 84 người dùng, 232 booking, tất cả nằm trong 7 tuần.
- Chỉ có 1 booking bị hủy.

Tài liệu này chỉ thiết kế **dữ liệu**. Mô hình và trang dashboard sẽ thiết kế sau.

## Mục tiêu

1. **Khách hàng:** khoảng 300 khách, sinh theo các kiểu hành vi rõ ràng (cho B).
2. **Booking:** khoảng 1.200 booking trải dài 18 tháng, nhất quán với giá, ghế, ví và hạng VIP (cho B và cho dashboard).
3. **Đánh giá:** khoảng 750 đánh giá có văn bản đa dạng, khớp với điểm 6 khía cạnh. Viết lại cả 257 câu cũ để chỉ còn một nguồn (cho A).
4. **Tập kiểm tra viết tay:** khoảng 80 đánh giá, không nạp vào DB.
5. **Dashboard trông thật và đẹp:**
   - Doanh thu 12 tháng có xu hướng tăng và có mùa vụ: cao điểm tháng 6–8 và Tết, không có tháng trống.
   - 30 ngày gần nhất tăng khoảng 10–20% so với 30 ngày trước đó, cả doanh thu, khách mới lẫn booking mới.
   - Đủ 4 trạng thái booking:
     - **completed:** đã đi xong;
     - **confirmed:** đã thanh toán, khởi hành trong tương lai;
     - **pending:** mới đặt, chưa thanh toán;
     - **cancelled:** đã hoàn tiền, chiếm 5–8%.
   - Doanh thu không dồn vào vài tour: top tour có chênh lệch nhưng không quá lệch.

## Không làm

- Không sửa nội dung tour, khách sạn, hướng dẫn viên, POI.
- Không làm mô hình hay giao diện ML trong bước này.

## Ràng buộc

- **Ghi thẳng vào Atlas** (người dùng chọn). Trước khi ghi phải sao lưu `users`, `bookings`, `comments` và trường `availability` của `tours` ra `backend/backups/<thời điểm>/` (thư mục này không commit).
- **Mọi bản ghi do script tạo đều có nhãn nhận biết**, để dọn được mà không đụng dữ liệu thật:
  - Booking: `customerInfo.specialRequests` = `SEED-ML`.
  - Comment: `verified.bookingId` bắt đầu bằng `SEED-ML`.
  - User: email có đuôi `@seed.cmptravel.test`.
- Mọi lệnh đều có `--dry-run`. Có lệnh `--clean` để xoá toàn bộ dữ liệu SEED-ML và khôi phục số ghế.
- **Chỉ một nguồn dữ liệu, cùng một cách sinh.** Dữ liệu `SEED-REVIEW` cũ (booking + bình luận) được thay bằng dữ liệu mới. Người dùng thật, không có nhãn, giữ nguyên.
- **Mốc thời gian tính theo ngày chạy script.** Chạy lại ngay trước buổi bảo vệ để "30 ngày gần nhất" vẫn có dữ liệu. Văn bản Gemini được lưu vào file đệm, nên chạy lại không tốn lượt gọi và cho ra cùng kết quả.

## Các phương án (đã chọn)

- **Hướng ML:** chọn cả A và B. A có nhãn thật nên đánh giá được bằng số liệu. B dùng kỹ thuật khác (học không giám sát), cho thấy phạm vi kiến thức rộng hơn.
- **Văn bản đánh giá:**
  - Chọn: Gemini miễn phí (`gemini-flash-lite-latest`, qua `config.llmOptions()` khi `CHAT_PROVIDER=gemini`).
  - Đã loại: tự viết bằng mẫu câu, vì mô hình sẽ học thuộc mẫu.
  - Đã loại: Claude viết toàn bộ, vì tốn token.
  - Tập kiểm tra do **Claude viết tay**, khác tác giả với tập huấn luyện. Đây là cách giảm rò rỉ phong cách viết giữa hai tập.
- **Nơi ghi:** thẳng vào Atlas, có sao lưu.

## Thiết kế

### Khách hàng (`scripts/seed-ml-data.js`, phần users)

- **Kiểu hành vi ẩn**, ghi ra `backend/ml/segments/data/personas.json` để chấm K-Means. Không lưu vào DB.

  | Kiểu | Tỷ lệ | Số booking | Chi tiêu / chuyến | Lần đặt gần nhất |
  |---|---|---|---|---|
  | `loyal_high` | 10% | 4–8 | cao | gần đây |
  | `regular` | 25% | 2–4 | trung bình | rải đều |
  | `bargain` | 20% | 2–3 | tour rẻ | — |
  | `one_time` | 25% | 1 | — | — |
  | `lapsed` | 10% | 2–4 | — | đều trước 9 tháng |
  | `new` | 10% | 1 | — | khách tạo trong 60 ngày gần nhất |

- **`createdAt`** rải trong 18 tháng, số khách mới tăng dần theo thời gian.
- **Tên khách** lấy từ kho họ + tên đa quốc gia, có cả tên Việt.
- **Mật khẩu ngẫu nhiên** đã băm, không đăng nhập được.

### Booking

- **Giá** tính bằng `pricingService` thật:
  - theo ngày khởi hành thuộc `tour.availability` (mùa cao hay thấp điểm);
  - có giảm giá nhóm;
  - có giảm giá VIP theo hạng của khách **tại thời điểm đặt**.
- **Phân bố trạng thái theo thời gian:**
  - khởi hành trong quá khứ: `completed` + `paid`;
  - khởi hành trong tương lai: `confirmed` + `paid`, khoảng 40–60 booking, **trừ `availableSlots`** của chuyến tương ứng (khôi phục khi `--clean`);
  - đặt trong 5 ngày gần nhất: `pending` + `unpaid`;
  - 5–8% bị `cancelled` + `refunded`.
- **Ngày đặt** (`bookingDate`) đi trước ngày khởi hành 7–90 ngày. Mật độ theo tháng = xu hướng tăng × hệ số mùa.
- **Ví của khách** (giao dịch nằm trong `User.wallet.transactions`):
  - nạp tiền (`deposit`) trước mỗi lần trả;
  - mỗi booking đã trả có một giao dịch `payment`;
  - booking bị hủy có thêm giao dịch `refund`.

  Sau đó tính `totalSpent`, `membershipLevel` (dùng `calculateVIPLevel`) và `vipSince`.
- **Chuyến khởi hành trong quá khứ không còn trong `availability`:** dùng ngày cùng thứ trong tuần và cùng mùa, áp giá mùa tương ứng của tour, để `departureId = null` (giống dữ liệu cũ).
- **Sau khi nạp:** chạy lại `scripts/seed-user-behavior.js`.

### Đánh giá (`scripts/seed-ml-reviews.js` + `backend/ml/reviews/`)

- Khoảng 62% booking `completed` có đánh giá, ra khoảng 750 đánh giá.
- **Phân bố sao:** giữ hình dạng thật (nhiều 4–5 sao), nhưng mỗi mức 1–3 sao có ít nhất khoảng 60 câu để mô hình học được cả ý chê.
- **Điểm 6 khía cạnh** quanh điểm tổng, có độ lệch. Khoảng 15% đánh giá có một khía cạnh lệch hẳn, ví dụ 5 sao nhưng chê đồ ăn.
- **Gemini viết văn bản:**
  - Mỗi lượt gọi viết 10 đánh giá. Đầu vào: tour, 2–3 POI có thật, điểm 6 khía cạnh, ngôn ngữ (70% `en`, 30% `vi`), độ dài (ngắn, vừa, dài), giọng văn (một trong 8 kiểu).
  - Đánh giá **không bắt buộc nhắc đủ 6 khía cạnh**. Khía cạnh nào không được nhắc thì có nhãn `not_mentioned`.
  - Kết quả lưu vào `backend/ml/reviews/data/generated.jsonl`, đóng vai trò file đệm.
  - Kiểm tra tự động: đúng ngôn ngữ, không trùng hoặc gần trùng (Jaccard 3-gram < 0,6, dùng lại `check_data.py`), không chứa số sao dạng chữ.
- **Nhãn cho mô hình A**, lưu cùng câu trong JSONL:
  - với mỗi khía cạnh được nhắc tới: tích cực (điểm 4–5), trung tính (3), tiêu cực (1–2);
  - khía cạnh không được nhắc thì không có nhãn.
- **Ghi vào `comments`:**
  - `content.text`, `content.rating`, `content.detailedRating`;
  - `verified.isVerified = true`;
  - `createdAt` = ngày kết thúc tour + 1–14 ngày;
  - **không ghi `aiAnalysis`**, vì mô hình sẽ điền sau.

### Tập kiểm tra viết tay

- File `backend/ml/reviews/data/test_handwritten.jsonl`: khoảng 80 câu, đủ 6 khía cạnh × 3 cực, có cả tiếng Việt không dấu và viết tắt.
- Không nạp vào DB.

## Để người làm tự quyết

- Hệ số mùa vụ cụ thể, hình dạng đường tăng trưởng.
- Bộ 8 kiểu giọng văn và câu lệnh gửi Gemini.
- Cách chọn tour cho từng kiểu khách. Ví dụ `bargain` chọn tour trong 40% rẻ nhất.

## Rủi ro và cách nói khi bảo vệ

- **Dữ liệu là dữ liệu mô phỏng.** Phải ghi rõ trong báo cáo, đồng thời nêu phương pháp sinh dữ liệu.
- **B:** K-Means tìm lại các kiểu do chính mình sinh ra thì chưa chứng minh được giá trị thực tế. Cần nói rõ, và trình bày thêm thước đo silhouette cùng cách diễn giải từng nhóm.
- **A:** con số chính là tập viết tay, không phải phần tách ra từ dữ liệu Gemini.

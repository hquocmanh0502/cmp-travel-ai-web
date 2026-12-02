# Danh mục script backend

Mỗi mục liên kết tới mã nguồn của một script. Các đường dẫn trong hướng dẫn chạy của script lấy `backend/` làm thư mục làm việc. Khởi động website không cần chạy các script này.

Các script seed, chuyển đổi và phục hồi có thể thay thế hoặc xóa dữ liệu. Chỉ thực hiện thao tác ghi trên cơ sở dữ liệu riêng dành cho phát triển hoặc kiểm thử. Các script chuyển đổi được giữ để tra cứu những thay đổi của bộ dữ liệu qua các phiên bản. Kho mã không ghi nhận trạng thái thực thi của từng script trên từng cơ sở dữ liệu.

## Quy trình xử lý dữ liệu

- [fetch-wikidata-pois.js](fetch-wikidata-pois.js) — Thu thập điểm tham quan từ Wikidata quanh tọa độ tour và lưu danh sách vào JSON.
- [fetch-osm-pois.js](fetch-osm-pois.js) — Tra Overpass để bổ sung điểm OpenStreetMap cho các chủ đề còn ít địa điểm minh họa.
- [import-pois.js](import-pois.js) — Nạp điểm Wikidata và OSM vào bộ sưu tập POI, đồng thời dọn các điểm cũ thuộc phạm vi nhập.
- [fetch-seasonality.js](fetch-seasonality.js) — Tổng hợp thời tiết lịch sử Open-Meteo theo tháng, lưu JSON và cập nhật dữ liệu mùa vụ của tour.
- [apply-city-logistics.js](apply-city-logistics.js) — Ghi múi giờ, ga, sân bay, khung giờ đón tiễn và giờ nhận trả phòng từ cấu hình thành phố.
- [build-transport-legs.js](build-transport-legs.js) — Dùng tọa độ để sinh các chặng di chuyển giữa các tour cho Smart Tour.
- [build-guide-schedule.js](build-guide-schedule.js) — Giãn lịch khởi hành, phân công hướng dẫn viên theo chuyến và ghi ngày bận. Khi lịch đã giãn, dùng chế độ `--no-stagger` để tránh dịch ngày lần nữa.
- [build-chat-index.js](build-chat-index.js) — Chia nội dung thành các đoạn và lập chỉ mục kiến thức cho chatbot, có tùy chọn bỏ qua embedding.
- [enrich-tour-content.js](enrich-tour-content.js) — Tạo nội dung dài theo tour để bộ truy xuất của chatbot có ngữ cảnh chi tiết hơn.
- [link-entities.js](link-entities.js) — Liên kết bài blog với tour liên quan và ghép đánh giá hướng dẫn viên với booking đã hoàn thành.

## Kiểm thử và đánh giá

- [eval-smart-tour.js](eval-smart-tour.js) — Đo độ đúng của bộ ghép tour, so sánh với các phương án cơ sở và khảo sát độ nhạy trọng số.
- [eval-chat-verify.js](eval-chat-verify.js) — So sánh câu trả lời khi bật và tắt nút verify trên mô hình OpenAI thật, tập trung vào số tiền thiếu căn cứ.
- [eval-chat-rag.js](eval-chat-rag.js) — Đánh giá truy xuất bằng các cặp câu hỏi Anh–Việt với nguồn và đoạn bằng chứng đã gán nhãn.
- [verify-data-quality.js](verify-data-quality.js) — Đọc dữ liệu và báo kết quả các tiêu chí nghiệm thu về chất lượng và liên kết giữa các thực thể.
- [test-auth.js](test-auth.js) — Kiểm thử xác thực qua HTTP, tạo tài khoản kiểm thử và dọn dữ liệu của bộ test.
- [test-departures.js](test-departures.js) — Kiểm thử đặt và hủy chuyến qua HTTP để kiểm tra giữ ghế, trả ghế và giới hạn sức chứa.
- [test-pricing.js](test-pricing.js) — Kiểm thử cách backend tính giá cơ bản và phụ phí hạng khách sạn khi đặt tour.

## Bảo trì, sao lưu và phục hồi

- [backup-db.js](backup-db.js) — Sao lưu các collection ra tệp EJSON để giữ nguyên kiểu BSON khi khôi phục.
- [restore-db.js](restore-db.js) — Kiểm tra bản sao lưu và mã băm hoặc khôi phục dữ liệu từ bản sao do backup-db tạo.
- [export-data.js](export-data.js) — In tên collection, số bản ghi và cấu trúc mẫu ra terminal để khảo sát cơ sở dữ liệu.
- [import-data.js](import-data.js) — Nạp lại bộ dữ liệu từ tệp vào MongoDB, có bước xóa các collection cũ.
- [restore-tours.js](restore-tours.js) — Xóa danh mục tour hiện tại rồi nạp lại tour từ data.json.
- [calculate-vip-levels.js](calculate-vip-levels.js) — Tính lại chi tiêu và hạng thành viên từ các booking đã thanh toán.
- [recompute-analytics.js](recompute-analytics.js) — Tính lại số liệu thống kê của tour từ các bản ghi trong cơ sở dữ liệu.
- [cleanup-test-accounts.js](cleanup-test-accounts.js) — Tìm và xóa tài khoản do các bộ kiểm thử tạo theo mẫu địa chỉ email.
- [reset-user-password.js](reset-user-password.js) — Đặt lại mật khẩu cho một tài khoản theo email hoặc mã người dùng.
- [set-admin-role.js](set-admin-role.js) — Cấp quyền quản trị hoặc thu hồi quyền bằng tùy chọn `--revoke`.
- [topup-wallet.js](topup-wallet.js) — Nạp thủ công vào ví để thử nghiệm và ghi nhận giao dịch tương ứng.
- [list-vi-strings.js](list-vi-strings.js) — Liệt kê chuỗi tiếng Việt còn trong mã backend có khả năng hiển thị trên giao diện.

## Các đợt chuyển đổi và sửa dữ liệu cũ

- [apply-duration-rule.js](apply-duration-rule.js) — Áp dụng quy tắc số ngày thống nhất để tạo các tour có độ dài khác nhau cho bộ ghép hành trình.
- [enrich-tour-core.js](enrich-tour-core.js) — Sửa tọa độ, thời lượng, độ khó và các thuộc tính lõi trước đây bị lặp giữa các tour.
- [fix-availability-seasonality.js](fix-availability-seasonality.js) — Điều chỉnh lịch khởi hành, giá theo mùa và số chỗ còn lại.
- [fix-budget-per-person.js](fix-budget-per-person.js) — Chuyển khoảng ngân sách trong hồ sơ sở thích từ tổng tiền cả đoàn sang USD mỗi người.
- [fix-dashboard-data.js](fix-dashboard-data.js) — Đối soát số tiền booking đã trả và tính điểm tour từ đánh giá đã duyệt. Chỉ ghi khi có `--apply`.
- [fix-guide-data.js](fix-guide-data.js) — Chuyển phần giới thiệu hướng dẫn viên sang tiếng Anh và gán lại danh sách hướng dẫn viên phù hợp mỗi tour.
- [fix-hotel-tiers.js](fix-hotel-tiers.js) — Sắp lại hạng khách sạn để phụ phí tăng đúng chiều so với hạng tiêu chuẩn.
- [fix-tour-taxonomy.js](fix-tour-taxonomy.js) — Sửa phân loại và chủ đề của tour để phân biệt các điểm đến.
- [migrate-booking-names.js](migrate-booking-names.js) — Điền tên tour và khách sạn cho các booking cũ được bộ lọc chuyển đổi chọn.
- [update-booking-names.js](update-booking-names.js) — Quét toàn bộ booking, tra thực thể liên quan để thay các tên thiếu hoặc tên mặc định.
- [migrate-passwords-to-bcrypt.js](migrate-passwords-to-bcrypt.js) — Băm lại bằng bcrypt các mật khẩu cũ còn lưu dạng văn bản.
- [migrate-user-fields.js](migrate-user-fields.js) — Bổ sung ngày sinh, giới tính và địa chỉ còn thiếu trong tài khoản cũ.
- [normalize-departure-dates.js](normalize-departure-dates.js) — Chuẩn hóa ngày chuyến đi và ngày trên booking về quy ước ngày địa phương lưu ở 00:00 UTC.
- [normalize-user-preferences.js](normalize-user-preferences.js) — Đưa sở thích của người dùng về bộ từ vựng chuẩn.
- [translate-vi-to-en.js](translate-vi-to-en.js) — Thay chuỗi tiếng Việt bằng tiếng Anh trực tiếp trong các tệp HTML.

## Tạo dữ liệu mẫu

- [add-additional-hotels.js](add-additional-hotels.js) — Bổ sung khách sạn mẫu cho các quốc gia còn thiếu trong danh mục.
- [add-all-missing-hotels.js](add-all-missing-hotels.js) — Nạp danh sách khách sạn bổ sung cho nhiều điểm đến và tổng hợp số lượng theo nước.
- [add-thailand-hotels.js](add-thailand-hotels.js) — Bổ sung khách sạn tại Thái Lan và đếm lại danh mục của nước này.
- [create-complete-hotels-database.js](create-complete-hotels-database.js) — Xóa danh mục khách sạn rồi tạo lại từ bộ mẫu theo quốc gia.
- [create-sample-hotels.js](create-sample-hotels.js) — Xóa danh mục khách sạn rồi nạp bộ mẫu cho các quốc gia được chọn.
- [seed-hotels.js](seed-hotels.js) — Nạp lại khách sạn từ hotels-complete.json và hotels-by-destination.json theo schema hiện hành.
- [add-gallery-images.js](add-gallery-images.js) — Bổ sung ảnh theo quốc gia và chủ đề cho các tour còn thiếu bộ ảnh.
- [add-gallery-and-comments.js](add-gallery-and-comments.js) — Tạo bộ ảnh và bình luận mẫu cho tour.
- [add-reviews-all-tours.js](add-reviews-all-tours.js) — Thêm đánh giá theo mẫu cho các tour trong danh mục.
- [populate-complete-data.js](populate-complete-data.js) — Xóa và tạo lại các tập dữ liệu minh họa, bao gồm tour, bộ ảnh, khách sạn và người dùng.
- [populate-dashboard-data.js](populate-dashboard-data.js) — Tạo lại dữ liệu mẫu cho dashboard, gồm tour, tài khoản và booking.
- [seed-blogs.js](seed-blogs.js) — Thay các bài blog hiện có bằng danh sách bài viết mẫu.
- [seed-matching-data.js](seed-matching-data.js) — Sinh chủ đề tour và bổ sung hồ sơ năng lực hướng dẫn viên phục vụ ghép theo sở thích.
- [seed-moderation-dataset.js](seed-moderation-dataset.js) — Sinh bình luận có nhãn để đánh giá việc phát hiện spam và nội dung độc hại.
- [seed-more-guides.js](seed-more-guides.js) — Bổ sung hướng dẫn viên mẫu để có thêm lựa chọn theo điểm đến.
- [seed-reviews.js](seed-reviews.js) — Sinh đánh giá mẫu cho tour để minh họa điểm số và nội dung nhận xét.
- [seed-tour-content.js](seed-tour-content.js) — Bổ sung lịch trình, khách sạn, hướng dẫn viên và lịch khởi hành còn thiếu của tour.
- [seed-tour-guides.js](seed-tour-guides.js) — Tạo lại dữ liệu hướng dẫn viên và đánh giá hướng dẫn viên mẫu.
- [seed-user-behavior.js](seed-user-behavior.js) — Sinh sở thích và lịch sử hành vi mẫu dùng cho chức năng gợi ý tour.

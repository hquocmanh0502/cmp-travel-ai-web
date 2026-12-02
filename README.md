# CMP Travel

CMP Travel là đồ án xây dựng website đặt tour. Khách có thể so sánh tour, ghép hành trình theo ngày khởi hành, hỏi trợ lý du lịch và thanh toán bằng ví CMP. Nhân viên quản trị theo dõi các booking và nội dung của website qua dashboard.

## Kiến trúc

| Thành phần | Vị trí | Vai trò |
| --- | --- | --- |
| Backend Node.js / Express | `backend/server.js` | Mở cổng 3000 theo mặc định, xử lý API dưới `/api` và phục vụ website khách hàng. |
| Website khách hàng | `frontend/` | Các trang HTML, CSS và JavaScript được Express phục vụ trực tiếp. |
| Dashboard React / Vite | `travelie_dashboard/` | Chạy ở cổng 5173 khi phát triển. Vite chuyển tiếp yêu cầu `/api` tới backend ở cổng 3000. |
| MongoDB Atlas | `backend/config/db.js` | Mongoose kết nối qua `MONGODB_URI`. Tour, chuyến khởi hành, người dùng, booking và dữ liệu chatbot được lưu trong MongoDB. |

Website và chatbot dùng chung tiến trình Express. Chatbot được viết bằng JavaScript với LangGraph. Khi chạy cục bộ, hai tiến trình cần mở là backend và dashboard.

## Khởi động

Xem hướng dẫn cấu hình môi trường và cách mở hai tiến trình trên Windows trong [README_STARTUP.md](README_STARTUP.md). Mẫu cấu hình backend nằm ở [backend/.env.example](backend/.env.example).

Khi đã có các thư viện và `backend/.env`, mở hai terminal từ thư mục gốc của dự án.

**Terminal 1 — API và website**

```powershell
cd backend
npm start
```

**Terminal 2 — dashboard**

```powershell
cd travelie_dashboard
npm run dev
```

| Địa chỉ mặc định | Nội dung |
| --- | --- |
| `http://localhost:3000/` | Trang chủ cho khách |
| `http://localhost:3000/smart-tour.html` | Biểu mẫu lập hành trình |
| `http://localhost:3000/api/tours` | Danh sách tour đang hoạt động, dạng JSON |
| `http://localhost:5173/` | Dashboard quản trị |

Backend đọc cổng từ biến `PORT`. Khi dùng cổng khác, mở website ở cổng đó. Đích proxy của dashboard được cấu hình riêng trong [vite.config.js](travelie_dashboard/vite.config.js).

## Từ tìm tour đến đặt chỗ

1. Khách xem danh sách tour, mở trang chi tiết hoặc chọn từ hai đến bốn tour để so sánh.
2. Khách có ngày đi, ngân sách và sở thích cụ thể có thể yêu cầu Smart Tour tìm các hành trình phù hợp.
3. Khi đặt chỗ, backend kiểm tra chuyến khởi hành và tính lại giá. Khách đăng nhập để tạo booking.
4. Khách theo dõi đơn tại `my-bookings.html`. Quản trị viên tra cứu các đơn trên dashboard.

### Smart Tour ghép hành trình như thế nào?

Biểu mẫu lấy sở thích, kiểu đoàn và danh sách tour từ `GET /api/smart-tour/options`, rồi gửi yêu cầu tới `POST /api/smart-tour/plan`.
Khách có thể lập kế hoạch trước khi đăng nhập.

- Một phương án có thể gồm một tour hoặc hai đến ba tour nguyên vẹn nối tiếp nhau.
- Bộ lập lịch xét ngày xuất phát, số ghế còn lại, số ngày của khách, giới hạn độ tuổi và thể lực của tour.
- Với hai tour liên tiếp, dịch vụ tính giờ trả phòng, thời gian ra sân bay hoặc ga, chặng di chuyển và giờ đến theo múi giờ địa phương.
- Nếu đến sau giờ tiếp nhận của tour kế tiếp, phương án phải tính thêm đêm nối chuyến và tìm lịch khởi hành phù hợp.
- Giá được tính theo mùa và thành phần đoàn. Điểm xếp hạng xét sở thích qua các điểm tham quan, thời tiết và nhịp độ chuyến đi.
- Nếu khách chọn tour bắt buộc, bộ lập kế hoạch kiểm tra tour đó khi xét phương án.

Thuật toán và hàm báo giá hành trình nằm trong [smartTourService.js](backend/services/smartTourService.js).

### Chatbot trả lời từ đâu?

Widget gửi câu hỏi đến `POST /api/chatbot/message`. Đồ thị LangGraph trong [retrieval_graph/graph.js](backend/chat/retrieval_graph/graph.js) xử lý mỗi lượt như sau.

1. `loadContext` nạp ngữ cảnh trang khách đang xem và sở thích đã ghi nhớ.
2. `agent` quyết định gọi công cụ hoặc soạn câu trả lời.
3. `tools` chạy công cụ đã chọn rồi trả kết quả về cho agent.
4. `verify` đối chiếu số tiền trong câu trả lời với kết quả công cụ và các con số khách đã cung cấp. Nếu thiếu căn cứ, agent có một lượt sửa.

| Ví dụ câu hỏi | Công cụ hoặc dữ liệu liên quan |
| --- | --- |
| “Tour này còn chuyến nào?” | `get_tour`, `get_departures` và ngữ cảnh trang tour |
| “Hai người lớn đi chuyến này hết bao nhiêu?” | `quote_price` dùng dữ liệu giá của hệ thống |
| “Có thể ghép thêm tour nào?” | `plan_trip` gọi bộ lập kế hoạch |
| “Nếu hủy thì được hoàn bao nhiêu?” | `refund_policy` tra quy tắc hoàn tiền |
| “Hành trình có điểm tham quan nào?” | `search_knowledge` truy xuất các đoạn tài liệu liên quan |

**Truy xuất tài liệu (RAG).** Đồ thị nạp dữ liệu chia nội dung tour, điểm tham quan, bài blog và chính sách thành các đoạn để lập chỉ mục.
Khi trả lời, bộ truy xuất có thể tìm bằng Atlas Vector Search, tính độ tương đồng cosine trong Node.js hoặc tìm theo từ khóa, tùy chỉ mục và embedding hiện có.
Xem [mã truy xuất](backend/chat/shared/retrieval.js).

**Bộ nhớ.** Checkpoint lưu ngữ cảnh theo cuộc trò chuyện. Với khách đăng nhập, chatbot còn có thể lưu sở thích để dùng trong cuộc trò chuyện sau.
Sở thích ít được nhắc lại sẽ giảm trọng số. Khách có thể xem hoặc xóa các mục đã nhớ qua `/api/chatbot/memory`.
Xem [mã xử lý bộ nhớ](backend/chat/shared/memory.js).

**Bộ định tuyến ML.** Một mô hình phân loại ý định tự huấn luyện (TF-IDF n-gram từ và ký tự + SVM tuyến tính, scikit-learn, xuất JSON, suy luận trong Node khoảng 0,1 ms) đoán câu hỏi thuộc 1 trong 12 nhóm và chỉ gửi cho GPT công cụ của nhóm đó. Đạt 77,8% (21/27 câu được chấm trong 32 câu hỏi thật; luật từ khoá: 48,1%). Ước tính giảm 22–38% phần prompt hệ thống + mô tả công cụ ở lần gọi đầu; chi phí thật chưa đo. Không chắc chắn, câu tiếp nối hoặc câu hai ý thì đi đường lui với đủ công cụ. Bật bằng `CHAT_ROUTER=tools|full` (mặc định `off`). Tập huấn luyện 720 câu do LLM sinh; xem [backend/ml/router/data/README.md](backend/ml/router/data/README.md) và [báo cáo](backend/reports/chat-router-eval.md).

### Booking, ví CMP và hoàn tiền

- Đặt tour đơn qua `POST /api/bookings`. Với hành trình ghép, `POST /api/bookings/trip` tạo booking theo từng tour và gắn cùng một `tripId`.
- Ví CMP có số dư và lịch sử giao dịch. Backend có luồng thanh toán bằng ví cho một booking hoặc cả hành trình.
- Khi hủy, dịch vụ xử lý trả chỗ và xác định tiền hoàn. Bảng dưới áp dụng cho booking đã thanh toán bằng ví CMP.

| Trường hợp hủy | Tỷ lệ hoàn vào ví |
| --- | ---: |
| Khách hủy trước ngày khởi hành từ 30 ngày | 100% |
| Khách hủy trước 14–29 ngày | 50% |
| Khách hủy khi còn dưới 14 ngày | 0% |
| Quản trị viên hủy | 100% |

Khoản đã thanh toán ngoài ví cần được xử lý riêng. Quy tắc dùng chung cho luồng khách và quản trị nằm trong [refundService.js](backend/services/refundService.js).

### Dashboard quản trị

Dashboard có các màn hình quản lý tour, khách sạn, hướng dẫn viên, người dùng và booking.
Nhân viên có thể theo dõi doanh thu, quản lý bài blog, xem liên hệ và danh sách đăng ký nhận tin.
Phần kiểm duyệt có màn hình riêng cho đánh giá, phản hồi và nội dung nghi spam.

Các màn hình nằm trong [travelie_dashboard/src/pages](travelie_dashboard/src/pages).
Backend kiểm tra quyền quản trị ở `/api/admin` và `/api/admin-ban` trước khi chuyển yêu cầu vào route tương ứng.

## Nguồn dữ liệu và phạm vi mô phỏng

| Dữ liệu | Nguồn và cách sử dụng |
| --- | --- |
| Điểm tham quan | Wikidata (CC0). Pipeline chọn địa điểm gần tọa độ tour, xét loại hình và số sitelink để xếp hạng. |
| Địa điểm bổ sung | © OpenStreetMap contributors (ODbL). Khi một chủ đề của tour có ít điểm minh họa, pipeline tra thêm địa điểm phù hợp qua Overpass. |
| Thời tiết theo tháng | Weather data by Open-Meteo.com (CC BY 4.0). Dữ liệu lịch sử ERA5 giai đoạn 2016–2025 dùng để tính nhiệt độ và số ngày mưa trung bình theo tháng. |
| Tài khoản, booking và đánh giá minh họa | Dữ liệu mẫu do các script seed tạo để trình diễn đặt chỗ, cá nhân hóa, kiểm duyệt và thống kê. |

Thời lượng tham quan được ước lượng theo loại địa điểm. Điểm thời tiết trong Smart Tour dùng thống kê khí hậu theo tháng.
Khi xem báo cáo doanh thu hoặc điểm đánh giá trong bản demo, cần hiểu các chỉ số đó được tính trên dữ liệu của đồ án.

Cách chọn điểm, giấy phép và giới hạn của dữ liệu được ghi trong [tài liệu POI](data/pois/README.md) và [tài liệu mùa vụ](data/seasonality/README.md).

## Kiểm thử và đánh giá

Chạy các lệnh sau từ `backend/`. Tên lệnh và tệp thực thi được khai báo trong [package.json](backend/package.json).

| Lệnh | Phạm vi và điều kiện |
| --- | --- |
| `npm run test:smart-tour` | Kiểm tra ghép tour, múi giờ, số ghế và ràng buộc trên dữ liệu dựng sẵn, chạy ngoại tuyến. |
| `npm run test:chat` | Kiểm tra ngữ cảnh trang, khả năng phục hồi, bộ nhớ, công cụ và bộ định tuyến. Cần MongoDB; bộ kiểm thử bộ nhớ tạo rồi xoá bản ghi của một người dùng kiểm thử ngẫu nhiên. |
| `npm run test:dashboard` | Kiểm tra API dashboard qua HTTP với cơ sở dữ liệu tạm `cmp_test_*`. Bộ test cần quyền ghi và xóa cơ sở dữ liệu tạm trên môi trường kiểm thử. |
| `npm run test:chat:live` | Kiểm tra bộ nhớ và câu trả lời với OpenAI thật. Cần cấu hình môi trường kiểm thử và khóa API có hạn mức. |
| `npm run eval:smart-tour` | Đối chiếu bộ lập kế hoạch với phép vét cạn, so sánh các phương án cơ sở và đo độ nhạy theo trọng số. |
| `npm run eval:chat-verify` | So sánh kết quả khi bật và tắt bước kiểm tra số tiền trên mô hình thật. Các lượt gọi OpenAI phát sinh chi phí. |
| `npm run train:router` | Kiểm tra rò dữ liệu rồi huấn luyện lại bộ định tuyến (luật, logistic, SVM; kiểm định chéo), xuất `model.json` và báo cáo. Cần Python với scikit-learn. |
| `node scripts/eval-chat-router.js` | Đo đầu cuối chatbot ở 3 chế độ `CHAT_ROUTER` (chất lượng, token, chi phí). Gọi OpenAI thật. |

Có thể xem kết quả đã lưu trong [báo cáo Smart Tour](backend/reports/smart-tour-eval.md) và [báo cáo truy xuất tài liệu song ngữ](backend/reports/rag-eval.md) và [báo cáo bộ định tuyến](backend/reports/chat-router-eval.md).
Báo cáo truy xuất đo khả năng tìm đúng đoạn chứa bằng chứng cho câu hỏi tiếng Việt và tiếng Anh.

## Tài liệu tra cứu

- [Hướng dẫn khởi động](README_STARTUP.md) — cấu hình và cách chạy ứng dụng trên máy phát triển.
- [Kịch bản demo](HUONG-DAN-DEMO.md) — các bước trình diễn hệ thống.
- [Hỏi đáp bảo vệ](HOI-DAP-BAO-VE.md) — tài liệu chuẩn bị cho phần vấn đáp.
- [Danh mục script](backend/scripts/README.md) — mục đích của từng script xử lý dữ liệu, đánh giá, bảo trì, chuyển đổi dữ liệu cũ và tạo dữ liệu mẫu.

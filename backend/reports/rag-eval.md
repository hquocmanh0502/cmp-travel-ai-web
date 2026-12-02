# Đánh giá truy xuất tài liệu của chatbot

> Sinh bởi `node backend/scripts/eval-chat-rag.js` lúc 2026-12-02T03:57:04.638Z.
> Dữ liệu đọc từ Atlas: 405 chunk, 153 tài liệu.

## 1. Cách đo

18 ý hỏi có đáp án, mỗi ý có một bản tiếng Anh và một bản tiếng Việt. Mỗi câu có một tài liệu chuẩn. Năm câu ngoài kho được thống kê riêng.
Mỗi truy vấn yêu cầu tối đa 405 chunk. Gộp theo cặp source/refId và lấy thứ hạng xuất hiện đầu tiên. Recall@k là tỷ lệ tài liệu chuẩn có mặt trong k tài liệu đầu, lấy trung bình theo câu. MRR là trung bình nghịch đảo hạng đúng đầu tiên trên toàn bộ kết quả; câu không thấy nguồn đúng nhận 0.
Khi các chunk bằng điểm từ khóa, phép đo ưu tiên _id nhỏ hơn để có thể lặp lại kết quả. Bộ truy xuất chưa đặt ngưỡng tin cậy. Với câu ngoài kho, báo cáo số lần trả nguồn ngoài mong đợi và điểm thô của kết quả đầu. Điểm này không phải xác suất.

## 2. Từ khóa

Cơ chế đã chạy: MongoDB $text.

| Nhóm | Số câu | Recall@1 | Recall@3 | Recall@5 | MRR |
| --- | --- | --- | --- | --- | --- |
| Chung | 36 | 55.6% | 86.1% | 94.4% | 0.711 |
| EN | 18 | 72.2% | 94.4% | 100.0% | 0.838 |
| VI | 18 | 38.9% | 77.8% | 88.9% | 0.583 |

### Kết quả theo câu hỏi

| Ngôn ngữ | Câu hỏi | Nguồn chuẩn | Hạng đúng | Ba nguồn đầu (theo hạng) |
| --- | --- | --- | --- | --- |
| en | Which three local foods does the Bangkok tour highlight? | Bangkok, Thailand - overview | 1 | Bangkok, Thailand - overview<br>Bangkok - FAQ<br>Manchester, United Kingdom - overview |
| vi | Tour Bangkok giới thiệu ba món đặc sản nào? | Bangkok, Thailand - overview | 2 | Bangkok - FAQ<br>Bangkok, Thailand - overview<br>Bangkok - attractions |
| en | On what day will we visit Tsukiji Outer Market in Tokyo? | Tokyo - day-by-day itinerary | 1 | Tokyo - day-by-day itinerary<br>Tokyo, Japan - overview<br>Rome - day-by-day itinerary |
| vi | Theo lịch trình Tokyo, ngày nào mình ghé chợ ngoài Tsukiji? | Tokyo - day-by-day itinerary | 1 | Tokyo - day-by-day itinerary<br>Tokyo, Japan - overview<br>Tokyo - attractions |
| en | How long should I allow for the Trevi Fountain stop in Rome? | Rome - attractions | 2 | Rome - day-by-day itinerary<br>Rome - attractions<br>Rome, Italy - overview |
| vi | Ở Rome nên dành bao lâu để tham quan đài phun nước Trevi? | Rome - attractions | 2 | Rome - day-by-day itinerary<br>Rome - attractions<br>Rome, Italy - overview |
| en | How much time should I set aside for the Tokyo National Museum? | Tokyo - attractions | 1 | Tokyo - attractions<br>Tokyo - day-by-day itinerary<br>Tokyo - FAQ |
| vi | Mình nên dành bao nhiêu thời gian cho Bảo tàng Quốc gia Tokyo? | Tokyo - attractions | 1 | Tokyo - attractions<br>Tokyo, Japan - overview<br>Tokyo - day-by-day itinerary |
| en | How far is the recommended Osaka extension from Kyoto? | Kyoto - FAQ | 4 | Kyoto - attractions<br>Osaka - attractions<br>Osaka - FAQ |
| vi | Từ Kyoto đến Osaka bao nhiêu kilômét nếu nối thêm tour? | Kyoto - FAQ | 2 | Osaka - FAQ<br>Kyoto - FAQ<br>Osaka, Japan - overview |
| en | Which day of the Paris itinerary takes me to Notre-Dame? | Paris - day-by-day itinerary | 1 | Paris - day-by-day itinerary<br>Marseille - day-by-day itinerary<br>Lyon - day-by-day itinerary |
| vi | Trong lịch trình Paris, ngày thứ mấy đoàn tham quan nhà thờ Đức Bà? | Paris - day-by-day itinerary | 3 | Paris - attractions<br>Paris, France - overview<br>Paris - day-by-day itinerary |
| en | How much time is suggested at Victory Monument in Bangkok? | Bangkok - attractions | 1 | Bangkok - attractions<br>Bangkok, Thailand - overview<br>Bangkok - day-by-day itinerary |
| vi | Ở Bangkok, thời lượng gợi ý để thăm Tượng đài Chiến thắng là bao lâu? | Bangkok - attractions | 1 | Bangkok - attractions<br>Bangkok, Thailand - overview<br>Bangkok - day-by-day itinerary |
| en | What deposit confirms my Rome booking and when is the balance due? | Rome - FAQ | 1 | Rome - FAQ<br>Marseille - FAQ<br>Toronto - FAQ |
| vi | Để giữ chỗ tour Rome cần đặt cọc bao nhiêu và khi nào trả phần còn lại? | Rome - FAQ | 2 | Rome, Italy - overview<br>Rome - FAQ<br>Smart Tour and combined trips |
| en | Which day includes the Grand Palace and a Pad Thai tasting in Bangkok? | Bangkok - day-by-day itinerary | 1 | Bangkok - day-by-day itinerary<br>Bangkok, Thailand - overview<br>London - day-by-day itinerary |
| vi | Ngày nào ở Bangkok có cả tham quan Hoàng cung và thưởng thức Pad Thai? | Bangkok - day-by-day itinerary | 1 | Bangkok - day-by-day itinerary<br>Bangkok, Thailand - overview<br>Bangkok - attractions |
| en | What shaped the valley around Lauterbrunnen and Staubbach Falls? | Lauterbrunnen - A Fairytale Village in the Swiss Alps | 3 | Lauterbrunnen - day-by-day itinerary<br>Lauterbrunnen, Switzerland - overview<br>Lauterbrunnen - A Fairytale Village in the Swiss Alps |
| vi | Địa hình thung lũng quanh Lauterbrunnen và thác Staubbach hình thành nhờ đâu? | Lauterbrunnen - A Fairytale Village in the Swiss Alps | 3 | Lauterbrunnen - day-by-day itinerary<br>Lauterbrunnen, Switzerland - overview<br>Lauterbrunnen - A Fairytale Village in the Swiss Alps |
| en | Which lake meets the Amstel River at Amsterdam? | Amsterdam - A Cultural Gem of the Netherlands | 1 | Amsterdam - A Cultural Gem of the Netherlands<br>Amsterdam - attractions<br>Amsterdam - day-by-day itinerary |
| vi | Tại Amsterdam, sông Amstel gặp hồ nào? | Amsterdam - A Cultural Gem of the Netherlands | 1 | Amsterdam - A Cultural Gem of the Netherlands<br>Amsterdam - attractions<br>Amsterdam, Netherlands - overview |
| en | How much of the Maldives is dry land in square kilometres? | Maldives - The Paradise | 1 | Maldives - The Paradise<br>Maldives, Maldives - overview<br>Maldives - attractions |
| vi | Diện tích đất nổi của Maldives là bao nhiêu kilômét vuông? | Maldives - The Paradise | 3 | Maldives, Maldives - overview<br>Maldives - attractions<br>Maldives - The Paradise |
| en | What examples of festivals illustrate Toronto’s cultural diversity? | Toronto - A Mosaic Metropolis on Lake Ontario | 2 | Toronto, Canada - overview<br>Toronto - A Mosaic Metropolis on Lake Ontario<br>Amsterdam - A Cultural Gem of the Netherlands |
| vi | Bài viết về Toronto nêu những lễ hội nào để minh họa sự đa dạng văn hóa? | Toronto - A Mosaic Metropolis on Lake Ontario | 4 | Toronto - attractions<br>Toronto, Canada - overview<br>Toronto - day-by-day itinerary |
| en | Which mountains and ocean frame Vancouver? | Vancouver - Breathtaking Beauty on Canada's West Coast | 2 | Vancouver, Canada - overview<br>Vancouver - Breathtaking Beauty on Canada's West Coast<br>Vancouver - attractions |
| vi | Vancouver nằm giữa dãy núi và đại dương nào? | Vancouver - Breathtaking Beauty on Canada's West Coast | 4 | Vancouver - attractions<br>Vancouver, Canada - overview<br>Vancouver - day-by-day itinerary |
| en | How many paying travellers qualify for a group discount? | Prices, age bands and group discount | 1 | Prices, age bands and group discount<br>Amsterdam, Netherlands - overview<br>Bangkok - FAQ |
| vi | Cần bao nhiêu khách trả tiền để được giảm giá theo đoàn? | Prices, age bands and group discount | — | Smart Tour and combined trips<br>Cancellation and refund policy<br>Munich, Germany - overview |
| en | Where does a refund go if I paid with the CMP wallet? | Cancellation and refund policy | 1 | Cancellation and refund policy<br>London - FAQ<br>Bangkok - FAQ |
| vi | Nếu thanh toán bằng ví CMP thì tiền hoàn sẽ được chuyển về đâu? | Cancellation and refund policy | 1 | Cancellation and refund policy<br>Lauterbrunnen - FAQ<br>Munich - FAQ |
| en | How much must I spend to reach Gold membership? | VIP membership | 1 | VIP membership<br>Lauterbrunnen - A Fairytale Village in the Swiss Alps<br>Amsterdam, Netherlands - overview |
| vi | Phải chi tiêu bao nhiêu để đạt hạng thành viên Vàng? | VIP membership | — | Causeway Bay - attractions<br>Malacca - attractions |
| en | Does Smart Tour cover an overnight stay between two connected tours? | Smart Tour and combined trips | 1 | Smart Tour and combined trips<br>Bangkok - FAQ<br>Rome - FAQ |
| vi | Smart Tour có bao gồm tiền nghỉ đêm giữa hai tour nối tiếp không? | Smart Tour and combined trips | 1 | Smart Tour and combined trips<br>Cancellation and refund policy<br>VIP membership |

### Câu hỏi ngoài kho

Ngoài kho: 5/5 câu trả về ít nhất một nguồn.

| Ngôn ngữ | Câu hỏi | Điểm đầu | Ba nguồn đầu (theo hạng) |
| --- | --- | --- | --- |
| en | What is the baggage allowance on the Reykjavík to Nuuk flight? | 0.514 | Smart Tour and combined trips<br>Tokyo, Japan - overview<br>Osaka, Japan - overview |
| vi | Phà ra đảo Socotra bán vé ở bến nào? | 0.763 | London - attractions |
| en | Which permits do hikers need on the Svalbard glacier crossing? | 0.902 | Tokyo - day-by-day itinerary<br>Bangkok - FAQ<br>Florence - FAQ |
| vi | Tour Paris có cung cấp xe lăn hiệu Permobil F5 không? | 2.702 | Paris, France - overview<br>Paris - FAQ<br>Paris - attractions |
| en | Can I pay for a Bangkok booking with Dogecoin? | 2.529 | Bangkok - FAQ<br>Bangkok, Thailand - overview<br>Bangkok - attractions |

## 3. Vector

Vector: bỏ qua — Không tạo được embedding (credit_balance_exhausted). Không tính số liệu vector.

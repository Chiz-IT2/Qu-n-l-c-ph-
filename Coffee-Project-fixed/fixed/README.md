# Caffeteria Box — hướng dẫn dự án

Ứng dụng web demo quản lý quán cà phê, gồm trang menu cho khách, đặt món và
thanh toán, màn hình POS cho nhân viên/quản lý, đăng nhập và các tiện ích QR,
voucher, khuyến mãi.


## 0. Trạng thái hiện tại của repo (đọc trước)

- Đăng nhập hiện chạy bằng `staff-gate.js` (bản v2): tài khoản lưu trong `localStorage` của trình duyệt, **chưa dùng Supabase Auth**. Các phần dưới nói về Supabase Auth/Edge Function là hướng nâng cấp, chưa có trong code.
- Chủ quán tạo tài khoản quản lý lần đầu bằng `OWNER_SETUP_CODE` ở đầu `staff-gate.js`. Hãy đổi mã này trước khi đưa lên web thật.
- Mã `NV-DEMO` chỉ dùng được khi chạy `localhost`/`file://`.
- `index.html` đang trỏ tới `music-promo.*`, `voucher.*`, `order-flow.*` nhưng các file này chưa có trong repo nên đã được comment lại (tìm `FILE THIẾU`). Bỏ comment khi upload đủ file.
- Bảng `orders` nằm ở cuối `supabase/setup.sql` ở chế độ **DEMO**: vì POS chưa đăng nhập bằng Supabase Auth nên mọi người đều là `anon`; anon được đọc đơn và chỉ sửa 5 cột trạng thái (`status`, `paid`, `callAt`, `callNote`, `payClaim`). Ai có Anon Key vẫn có thể đánh dấu "đã thanh toán", nên chưa dùng cho quán thật. Khối `SECURE` (đang comment) dùng khi chuyển nhân viên sang Supabase Auth.
- `app-config.js`: điền Supabase URL + Anon Key một lần để mọi thiết bị (kể cả điện thoại khách quét QR) tự kết nối, không cần nhập từng máy.
- Đơn đồng bộ qua Realtime, có dự phòng tự kéo đơn mỗi 15 giây. Đơn mới làm POS kêu chuông, rung và nhấp nháy tiêu đề tab. Đơn gửi lúc mất mạng được giữ trên máy và tự gửi lại khi có mạng. Mã đơn dạng `DH12345`; nếu trùng trên cloud sẽ tự đổi mã. Gửi đơn bị chặn khi đang xử lý.
- Ảnh nhúng trước đây trong `index.html` đã được tách ra `assets/img/`.

## 1. Phân quyền theo vai trò

| Vai trò | Chức năng |
|---|---|
| **Khách** | Chỉ xem menu, chọn món/gửi món và xem trạng thái chuẩn bị. Khi vào bằng QR, chỉ thấy bàn ghi trên mã; không thể xem hoặc đổi sang bàn khác. Khi gửi đơn, bàn chuyển sang trạng thái có khách trên POS và chỉ trở về trống sau khi nhân viên xác nhận đã thanh toán. Khách chưa quét QR vẫn có thể xem menu/chọn món nhưng không gửi món. |
| **Nhân viên** | Đăng ký xin việc hoặc kích hoạt tài khoản bằng mã; tài khoản xin việc cần được quản lý duyệt. Sau khi đăng nhập, nhân viên được vào POS để xử lý đơn, xem sơ đồ bàn, nhận order hộ khách và sử dụng các chức năng POS được cấp. |
| **Quản trị viên (role `manager`)** | Bao gồm chức năng POS của nhân viên và các chức năng quản lý: cài đặt quán/thanh toán, duyệt hoặc quản lý tài khoản nhân viên, quản lý mã nhân viên, menu và báo cáo; chỉnh bàn giữa trạng thái có khách/trống; mở trang tạo QR riêng cho từng bàn. Đây là vai trò có quyền cao nhất trong giao diện ứng dụng. |

### Đăng nhập và giới hạn bảo mật

- Màn hình đăng nhập nằm ở `login.html`; logic dùng chung nằm ở
  `staff-gate.js`, được dùng chung bởi `login.html` và `index.html`.
- Nút trên thanh đầu trang đổi giữa giao diện khách và giao diện nhân viên;
  khách cần đăng nhập bằng tài khoản nhân viên trước khi vào POS.
- Khi chưa cấu hình Supabase, đăng nhập nhân viên dùng chế độ demo trên trình
  duyệt với tài khoản mặc định `1` / `1`; không dùng chế độ này khi triển khai
  công khai. Khi đã cấu hình Supabase URL và Anon Key trong cài đặt quán, nhân
  viên/quản lý đăng nhập bằng email và mật khẩu Supabase; tải lại trang sau khi
  đổi cấu hình. Quyền được kiểm tra từ `caff_staff_profiles`.
- Tài khoản nhân viên tạo bằng luồng đăng ký Supabase cần được quản lý kích hoạt.
  Quản lý có thể gửi lời mời, kích hoạt/khóa hoặc xóa tài khoản trong mục quản lý
  nhân viên. Khách hàng vẫn dùng tài khoản demo phía trình duyệt.
- Quyền khách và khóa bàn QR cũng đang được giới hạn ở giao diện phía trình duyệt;
  cần kiểm tra quyền/bàn ở máy chủ trước khi dùng thực tế.
- Để đơn QR và trạng thái bàn đồng bộ giữa điện thoại khách với máy POS, cần cấu
  hình Supabase, bật Realtime cho bảng `orders` và thiết lập bảng `pos_tables`
  cùng quyền truy cập cần thiết; nếu không, dữ liệu chỉ có trong trình duyệt
  hiện tại.
- Vai trò Supabase Auth và trạng thái cấu hình chung được triển khai tại
  [`supabase/setup.sql`](./supabase/setup.sql) và
  [`supabase/functions/manage-staff/index.ts`](./supabase/functions/manage-staff/index.ts).
- `caff_shared_state` đồng bộ thông tin VietQR và tình trạng còn/hết món. Nội dung
  trong bảng này được đọc công khai để trang menu khách có thể tải; chỉ quản lý
  Supabase đã xác thực mới được ghi. Không lưu thông tin bí mật vào payload này.
- Thêm món vào giỏ đánh dấu bàn đã chọn là **Có khách** và giữ trạng thái ở đúng
  bàn đó; khi đơn được thanh toán hoặc hủy, bàn trở về **Trống** nếu không còn
  đơn chưa thanh toán nào khác.
- Trong sơ đồ bàn POS, quản trị viên có thể ghi đè trạng thái **Có khách/Trống**;
  ghi đè được lưu cục bộ và đồng bộ qua `caff_shared_state` khi dùng Supabase.
  Thao tác đặt món/nhận đơn mới sẽ quay lại cập nhật trạng thái theo luồng thông
  thường.
- URL và Anon Key phải được cấu hình trên mỗi trình duyệt/thiết bị; Anon Key là
  khóa công khai có thể dùng ở client, tuyệt đối không dùng service-role key ở
  giao diện.
- Vì vậy, phân quyền quản trị mô tả ở trên là phân quyền của ứng dụng demo.
  Muốn bảo vệ dữ liệu thật, cần chuyển xác thực và kiểm tra quyền lên backend,
  đồng thời cấu hình chính sách truy cập cơ sở dữ liệu (ví dụ Supabase Auth và
  Row Level Security).

## 2. Cấu trúc và chức năng từng tệp

### Trang và logic ứng dụng

| Tệp | Chức năng |
|---|---|
| [`index.html`](./index.html) | Trang chính chứa giao diện menu khách, khu vực POS, cài đặt, các logic nền của ứng dụng và một số module được nhúng trực tiếp. Đây là tệp HTML lớn nhất; một số hình ảnh cũng được nhúng dạng data URI. |
| [`login.html`](./login.html) | Trang đăng nhập/đăng ký riêng cho khách và nhân viên/quản lý; nạp logic từ `staff-gate.js`. |
| [`staff-gate.js`](./staff-gate.js) | Đăng nhập, đăng ký, phiên làm việc, phân vai khách/nhân viên/quản lý, duyệt và quản lý nhân viên, kiểm soát truy cập POS/cài đặt. |
| [`qr-tables.html`](./qr-tables.html) | Công cụ tạo và tải ảnh PNG QR riêng cho 45 bàn (15 bàn tầng 1, 10 bàn tầng 2, 10 bàn tầng 3, 10 bàn sân thượng), hoặc in toàn bộ. Cần URL menu công khai để QR dùng được trên điện thoại. |
| [`supabase/setup.sql`](./supabase/setup.sql) | Tạo bảng hồ sơ nhân viên/quản trị và trạng thái dùng chung, RLS, trigger tạo hồ sơ, Realtime và gán role `manager` cho Auth user `123@cafe.com` nếu tài khoản đó đã được tạo. |
| [`supabase/config.toml`](./supabase/config.toml) | Cấu hình Supabase CLI; bắt buộc xác thực JWT trước khi chạy Edge Function quản lý nhân viên. |
| [`menu-flow.js`](./menu-flow.js) | Bản module tách riêng để tạo ngăn kéo menu, chọn tầng/bàn, đồng bộ trạng thái chỗ ngồi và mở menu khi truy cập URL QR như `index.html?table=2-7`. `index.html` hiện cũng có phần triển khai menu-flow nhúng trực tiếp. |
| [`cart-flow.js`](./cart-flow.js) | Bản module tách riêng cho giỏ hàng, xác nhận chọn bàn, thanh toán, bill, theo dõi/hủy đơn và báo nhân viên. Luồng cart tương ứng hiện được nhúng trực tiếp trong `index.html`. |

### Kiểu dáng

| Tệp | Chức năng |
|---|---|
| [`menu-flow.css`](./menu-flow.css) | Bản CSS tách riêng cho ngăn kéo menu, cột chọn bàn và các trạng thái giao diện đặt món; kiểu dáng tương ứng cũng được nhúng trong `index.html`. |
| [`cart-flow.css`](./cart-flow.css) | Bản CSS tách riêng cho giỏ hàng, thanh toán, bill, theo dõi đơn và thông báo; kiểu dáng tương ứng cũng được nhúng trong `index.html`. |
| [`staff-gate.css`](./staff-gate.css) | CSS cổng nhân viên: giao diện đăng nhập và quản lý nhân sự. |

### Hình ảnh ở thư mục gốc

| Tệp | Chức năng |
|---|---|
| [`Paimon_6.png`](./Paimon_6.png) | Hình ảnh PNG trong thư mục gốc; có thể dùng cho nội dung minh họa/trang trí. |
| [`voucher-special-coffee.jpg`](./voucher-special-coffee.jpg) | Hình voucher Special Coffee ở thư mục gốc. |

### Hình ảnh trong `assets/`

| Tệp | Chức năng |
|---|---|
| [`assets/ev-bg.webp`](./assets/ev-bg.webp) | Hình nền sự kiện. |
| [`assets/ev-bg-bl.webp`](./assets/ev-bg-bl.webp) | Mảnh nền/trang trí góc dưới bên trái cho sự kiện. |
| [`assets/ev-bg-br.webp`](./assets/ev-bg-br.webp) | Mảnh nền/trang trí góc dưới bên phải cho sự kiện. |
| [`assets/ev-bg-tl.webp`](./assets/ev-bg-tl.webp) | Mảnh nền/trang trí góc trên bên trái cho sự kiện. |
| [`assets/ev-bg-tr.webp`](./assets/ev-bg-tr.webp) | Mảnh nền/trang trí góc trên bên phải cho sự kiện. |
| [`assets/ev-cherry.webp`](./assets/ev-cherry.webp) | Hình minh họa vị cherry cho sự kiện/menu. |
| [`assets/ev-choco.webp`](./assets/ev-choco.webp) | Hình minh họa vị chocolate cho sự kiện/menu. |
| [`assets/ev-matcha.webp`](./assets/ev-matcha.webp) | Hình minh họa vị matcha cho sự kiện/menu. |
| [`assets/ev-pineapple.webp`](./assets/ev-pineapple.webp) | Hình minh họa vị dứa cho sự kiện/menu. |
| [`assets/logo-cat.png`](./assets/logo-cat.png) | Logo/mascot, dùng làm biểu tượng trang và hình voucher. |
| [`assets/promo-crafted-latte.jpg`](./assets/promo-crafted-latte.jpg) | Ảnh quảng bá Crafted Latte. |
| [`assets/promo-olong-tam-hoa.jpg`](./assets/promo-olong-tam-hoa.jpg) | Ảnh quảng bá Ô Long Tam Hoa. |
| [`assets/promo-special-coffee.jpg`](./assets/promo-special-coffee.jpg) | Ảnh quảng bá Special Coffee. |
| [`assets/voucher-special-coffee.jpg`](./assets/voucher-special-coffee.jpg) | Ảnh voucher Special Coffee dùng trong thư mục tài nguyên. |
| [`assets/waitress.webp`](./assets/waitress.webp) | Ảnh WebP minh họa nhân viên phục vụ/không gian. |


## 3. Cách chạy và tạo QR bàn

1. Mở `index.html` bằng trình duyệt để thử giao diện trên cùng máy.
2. Để khách quét QR bằng điện thoại, hãy triển khai toàn bộ thư mục lên máy chủ
   web có URL công khai (`https://...`). Không dùng `file://` hoặc `localhost`
   làm địa chỉ QR.
3. Đăng nhập tài khoản quản trị, mở **Tạo QR từng bàn**, nhập URL công khai của
   `index.html`, rồi chọn **Tạo 45 mã QR**.
4. Tải ảnh PNG riêng trên từng thẻ hoặc chọn **In toàn bộ QR**. Mỗi QR đưa khách
   tới menu và chọn bàn tương ứng.

Trang chính sử dụng các thư viện ngoài qua CDN (ví dụ Tailwind CSS, Supabase JS,
Google Fonts và QRCode.js). Một số chức năng cần kết nối Internet để tải thư
viện hoặc hiển thị hình ảnh ngoài.

### Chuẩn bị backend đồng bộ an toàn

1. Tạo Auth user `123@cafe.com` trong Supabase Dashboard và thiết lập mật khẩu
   trực tiếp tại Supabase (không dùng lại tài khoản demo `1` / `1`).
2. Chạy [`supabase/setup.sql`](./supabase/setup.sql) trong SQL Editor. Script
   gán role `manager` cho Auth user trên; các Auth user khác mặc định chưa được
   kích hoạt.
3. Triển khai Edge Function:

   ```text
   supabase link --project-ref <project-ref>
   supabase functions deploy manage-staff
   ```

   Supabase cung cấp các biến `SUPABASE_URL`, `SUPABASE_ANON_KEY` và
   `SUPABASE_SERVICE_ROLE_KEY` trong môi trường Edge Function. Tuyệt đối không
   đưa service-role key vào mã nguồn hoặc trình duyệt.
4. Trong **Cài đặt quán & thanh toán** trên từng thiết bị, nhập Supabase URL và
   Anon Key. Đăng xuất tài khoản demo, rồi đăng nhập bằng `123@cafe.com` (hoặc
   tài khoản manager đã được gán role) để quản lý nhân viên và lưu trạng thái
   chung. Nhân viên được mời bằng email từ mục **Quản lý nhân sự**.
5. Để menu/trạng thái món và thông tin VietQR đồng bộ, chạy lại
   [`supabase/setup.sql`](./supabase/setup.sql) để áp dụng RLS và thêm
   `caff_shared_state` vào Realtime. Người dùng công khai chỉ đọc nội dung menu
   và VietQR; thao tác ghi vẫn yêu cầu role manager.

## 4. Lưu ý về các bản module

Các trang chính vẫn có những module CSS/JavaScript inline như menu, giỏ hàng và
voucher. Riêng logic đăng nhập được dùng chung từ `staff-gate.js`. Khi sửa các
module còn được nhúng inline và duy trì thêm bản tách riêng, cần kiểm tra cả hai.
Không có tệp `order-flow.js` riêng trong danh sách dự án hiện tại.

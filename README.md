# iPhone Camera Web App (Timemark Style)

Ứng dụng Web App chụp ảnh trực tiếp trên trình duyệt **Safari iOS** (tối ưu cho **iPhone 11 Pro Max**), tự động đóng dấu thời gian, thứ, ngày tháng, địa điểm GPS lên ảnh và chia sẻ tức thì qua iOS Share Sheet.

## Tính năng chính
- **Mở camera tức thì**: Tự động nhận diện và ưu tiên cảm biến sau **Wide 1x**, hỗ trợ đổi camera trước/sau và bật/tắt đèn flash (nếu thiết bị hỗ trợ).
- **Đóng dấu ảnh trực tiếp bằng Canvas**: Ghi đè giờ (`HH:MM`), ngày (`DD/MM/YYYY`), thứ trong tuần, địa chỉ GPS và watermark trực tiếp vào dữ liệu ảnh gốc.
- **Chia sẻ nhanh qua iOS Share Sheet**: Hỗ trợ lưu vào ứng dụng Ảnh (Save Image), gửi qua Zalo, Messenger, AirDrop mà không cần tải file trung gian.
- **Bảo mật tuyệt đối**: Xử lý 100% trên thiết bị, không backend, không lưu trữ ảnh lên máy chủ.

## Hướng dẫn triển khai lên GitHub Pages
1. Tạo repository mới trên GitHub với tên **`iphone-camera-app`** (chế độ Public).
2. Tải 4 tệp (`index.html`, `style.css`, `script.js`, `README.md`) lên nhánh **`main`**.
3. Truy cập **Settings** → **Pages** trên repository.
4. Tại mục **Build and deployment**:
   - **Source**: Chọn `Deploy from a branch`.
   - **Branch**: Chọn `main` và thư mục `/ (root)`, sau đó nhấn **Save**.
5. Chờ khoảng 1 phút, GitHub Pages sẽ xuất bản trang web tại đường dẫn HTTPS:
   `https://<ten-tai-khoan-github>.github.io/iphone-camera-app/`

## Mẹo sử dụng như ứng dụng gốc trên iPhone 11 Pro Max
1. Mở link HTTPS bằng **Safari** trên iPhone.
2. Nhấn nút **Chia sẻ (Share)** ở thanh dưới cùng Safari → Chọn **Thêm vào MH chính (Add to Home Screen)**.
3. Mở biểu tượng từ màn hình chính để trải nghiệm toàn màn hình không thanh địa chỉ trình duyệt.

# MyLMS

Web quản lý lớp học: giảng viên tạo lớp, giao bài, đăng học liệu và chấm điểm; sinh viên vào lớp, làm bài và nộp bài. Bài nộp lưu trên server, giảng viên xem trong mục bài nộp của từng bài tập.

## Đưa lên Vercel

1. **Import repo.** Trên Vercel chọn *Add New → Project*, chọn repo này, bấm *Deploy*. Không cần sửa cài đặt build. Lần đầu trang sẽ báo còn thiếu cấu hình, đó là bình thường.
2. **Tạo cơ sở dữ liệu.** Trong project, mở *Storage*, chọn **Turso**, chọn vùng Tokyo rồi kết nối với project. Kiểm tra mục *Settings → Environment Variables* có đủ `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` (đúng tên như vậy).
3. **Tạo mã đăng nhập Google.** Vào [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), tạo *OAuth client ID* loại *Web application*. Ở *Authorized JavaScript origins*, thêm địa chỉ web, ví dụ `https://ten-project.vercel.app`. Chép *Client ID* vào biến `GOOGLE_CLIENT_ID` trên Vercel.
4. **Deploy lại.** Vào *Deployments*, chọn bản mới nhất, bấm *Redeploy*. Các bảng dữ liệu được tạo tự động trong lúc build.

Nếu chọn vùng khác cho Turso, đổi `regions` trong `vercel.json` sang vùng Vercel gần đó nhất để web chạy nhanh.

## Ai đăng nhập được

| Email Google | Vai trò |
|---|---|
| `...@ueh.edu.vn` | Giảng viên |
| `...@st.ueh.edu.vn` | Sinh viên |
| Khác | Bị từ chối |

Muốn đổi quy tắc, sửa hàm `roleFor` trong `server/app.js`.

## Cấu trúc

- `public/`: giao diện
- `api/index.js`: điểm vào trên Vercel
- `server/`: đăng nhập, xử lý lớp học và lưu trữ
- `migrations/`: cấu trúc cơ sở dữ liệu. Chỉ thêm file mới, không sửa file cũ.

Chạy kiểm thử: `npm install` rồi `npm test`.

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

## Ghi danh và thi

- **Duyệt ghi danh:** khi tạo lớp hoặc trong *Configure class*, bật *Students need my approval to join this class*. Yêu cầu nằm ở thẻ *Join requests*. Không bật thì sinh viên vào lớp ngay. Sinh viên có trong danh sách Excel của lớp được vào thẳng, không cần duyệt.
- **Xoá sinh viên khỏi lớp:** *Class members → Edit → Remove from class*. Bài đã nộp vẫn được giữ.
- **Bài thi:** trong form bài tập, đặt *Opens at* để giấu câu hỏi tới giờ mở, và bật *Accept one submission only* để mỗi sinh viên (hoặc mỗi nhóm, nếu là bài nhóm) chỉ nộp một lần. Mọi giờ đều là giờ Việt Nam.
- **Thi bằng Safe Exam Browser (SEB):** trong form bài tập, bật *Require Safe Exam Browser*, đặt hạn nộp và *Quit password* (mật khẩu để giám thị cho sinh viên thoát SEB giữa chừng).
  - Sinh viên cài SEB từ <https://safeexambrowser.org/download_en.html>, đăng nhập MyLMS bằng trình duyệt thường, mở bài thi rồi bấm *Start exam*. SEB tự mở đúng bài đó và không cần đăng nhập lại. Nộp xong thì bấm *Close Safe Exam Browser*.
  - Bài làm được nộp thẳng về MyLMS như mọi bài tập khác, xem ở *View submissions*.
  - Trước hạn nộp, sinh viên không xem được câu hỏi hay nộp bài ở ngoài SEB. Sau hạn nộp, sinh viên xem lại được bằng trình duyệt thường.
  - Mỗi sinh viên chỉ nộp một lần. Không dùng được cho bài nộp tệp, vì SEB chặn tải tệp lên.
  - Giới hạn: sinh viên rành kỹ thuật vẫn có thể giả lập SEB, nên kỳ thi quan trọng vẫn cần giám thị. Hãy cho thi thử trên đúng loại máy sinh viên sẽ dùng trước kỳ thi thật.

## Cấu trúc

- `public/`: giao diện
- `api/index.js`: điểm vào trên Vercel
- `server/`: đăng nhập, xử lý lớp học và lưu trữ
- `migrations/`: cấu trúc cơ sở dữ liệu. Chỉ thêm file mới, không sửa file cũ.

Chạy kiểm thử: `npm install` rồi `npm test`.

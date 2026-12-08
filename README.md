# Ôn tập Phân tích và Quản lý yêu cầu

Website ôn tập trắc nghiệm môn **Phân tích và Quản lý yêu cầu (Requirements Analysis and Management)**.
Website tĩnh, chỉ dùng HTML + CSS + JavaScript thuần: không cần backend, cơ sở dữ liệu hay đăng nhập. Tiến độ học được lưu bằng LocalStorage của trình duyệt.

## Chức năng

| Chức năng | Mô tả |
|---|---|
| Ôn tập | Làm từng câu, biết ngay đúng (xanh) / sai (đỏ), xem đáp án đúng và giải thích, đánh dấu câu cần ôn lại, thanh tiến trình, tiếp tục từ câu đang học dở |
| Học theo chương | Tự chia câu hỏi theo chương, hiển thị số câu và tiến độ của từng chương |
| Thi thử | Chọn 10/20/30/40/50 câu hoặc toàn bộ; xáo trộn câu hỏi và đáp án; đồng hồ đếm ngược; bảng số câu; đánh dấu câu chưa chắc chắn; xác nhận trước khi nộp; chấm điểm thang 10; xem lại bài làm |
| Câu hỏi sai | Tự động lưu câu trả lời sai, luyện lại toàn bộ hoặc từng câu, câu trả lời đúng sẽ tự xóa khỏi danh sách |
| Flashcard | Nhấn để lật thẻ, nút Đã nhớ / Chưa nhớ |
| Tìm kiếm | Tìm theo câu hỏi hoặc đáp án (gõ có dấu hay không dấu đều được), lọc theo chương và trạng thái |
| Kết quả học tập | Tổng số câu, số câu đã làm/đúng/sai, tỷ lệ chính xác, điểm thi, tiến độ theo chương, lịch sử thi |
| Dữ liệu | Nhập file JSON/CSV/XLSX/TXT/DOCX có xem trước; thêm, thay thế, bật/tắt, xóa bộ câu hỏi; xuất JSON; sao lưu và khôi phục tiến độ |

## Cấu trúc thư mục

```
quiz-requirements/
├── index.html            Trang chính (khung giao diện + thanh điều hướng)
├── css/
│   └── style.css         Toàn bộ giao diện, responsive
├── js/
│   ├── storage.js        Đọc/ghi LocalStorage (bộ câu hỏi, tiến độ, bài thi đang làm)
│   ├── questions.js      Ngân hàng câu hỏi: tải dữ liệu, chuẩn hóa, quản lý các bộ
│   ├── import.js         Đọc file JSON/CSV/XLSX/TXT/DOCX, kiểm tra lỗi, xem trước
│   ├── quiz.js           Ôn tập, câu sai, flashcard, thi thử
│   └── app.js            Điều hướng; trang chủ, tìm kiếm, thống kê, dữ liệu, hướng dẫn
├── data/
│   ├── questions.json    Bộ câu hỏi mặc định (định dạng chuẩn)
│   └── questions.js      Bản sao của questions.json để chạy được khi mở trực tiếp file
├── assets/
│   └── logo.png
├── .nojekyll             Báo GitHub Pages phục vụ file nguyên trạng
└── README.md
```

## Chạy trên máy

- **Cách 1:** nháy đúp `index.html` để mở bằng trình duyệt (Chrome, Edge, Firefox…).
- **Cách 2 (giống khi chạy trên GitHub Pages):** dùng tiện ích *Live Server* của VS Code, hoặc chạy `python -m http.server` trong thư mục dự án rồi mở `http://localhost:8000`.

> Khi mở bằng `file://`, trình duyệt không cho đọc `data/questions.json`, nên website dùng bản sao trong `data/questions.js`.
> Khi chạy qua http(s) (GitHub Pages), website đọc `data/questions.json`.
> **Nếu sửa trực tiếp câu hỏi, hãy sửa cả hai file**, hoặc dùng chức năng *Nhập file* trên website.

## Bộ câu hỏi mặc định

Bộ mặc định có **99 câu** (Bài 1: 58 câu, Bài 2: 41 câu), được chuyển từ 2 file Word của môn học:

- Đáp án đúng lấy theo **chữ tô đỏ** trong file gốc. Câu 20 của Bài 2 có thêm dòng "Đáp án: B", khớp với chữ tô đỏ.
- Nội dung câu hỏi và phương án được **giữ nguyên văn**, kể cả lỗi chính tả có sẵn trong bản gốc (ví dụ "Mô hnh RICE … não?", "Mô hình EUROS+").
- Câu **Đúng/Sai nhiều ý** được tách thành từng câu riêng, mỗi câu có 2 phương án Đúng / Sai.
- Câu **kéo/thả, điền chỗ trống, ghép cặp** được chuyển thành câu trắc nghiệm: mỗi chỗ trống hoặc mỗi cặp ghép là một câu, và các phương án chính là **các mảnh kéo/thả có trong đề gốc**.
- 4 câu "chọn 3 đáp án đúng" (Bài 2: câu 10, 11, 21, 22) là câu nhiều đáp án. Chỉ tính là đúng khi chọn đủ và chính xác cả 3 đáp án.
- Trường `source` (ví dụ `"Bài 2 - Câu 13 (ý 1)"`) cho biết câu hỏi nằm ở đâu trong file gốc.

## Định dạng dữ liệu chuẩn (JSON)

```json
[
  {
    "id": 1,
    "chapter": "Chương 1",
    "question": "Phân tích yêu cầu là gì?",
    "options": { "A": "Phương án A", "B": "Phương án B", "C": "Phương án C", "D": "Phương án D" },
    "answer": "B",
    "explanation": "Giải thích đáp án đúng."
  }
]
```

- Câu nhiều đáp án: `"answer": "A,C,D"`.
- Số phương án có thể từ 2 đến 8 (A–H).
- Trường không bắt buộc: `chapter`, `explanation`, `source`.

### Các định dạng khác được hỗ trợ khi nhập

| Định dạng | Cách viết |
|---|---|
| **CSV / XLSX** | Dòng đầu là tiêu đề cột: `question` (hoặc `Câu hỏi`), `A`, `B`, `C`, `D` (hoặc `Đáp án A`…), `answer` (hoặc `Đáp án`), `chapter` (hoặc `Chương`), `explanation` (hoặc `Giải thích`). CSV có thể dùng dấu `,` `;` hoặc Tab. Đọc XLSX cần kết nối Internet để tải thư viện SheetJS. |
| **TXT** | `Câu 1: …` / `A. …` `B. …` / `Đáp án: B` / `Giải thích: …`. Có thể đánh dấu đáp án đúng bằng `*A. …` hoặc `… (*)`. Dòng `Chương 1: …` dùng để đặt tên chương. Câu Đúng/Sai: dòng `1. Phát biểu` rồi dòng `Đúng` hoặc `Sai` ngay bên dưới. |
| **DOCX** | Viết giống file TXT. Đáp án đúng có thể đánh dấu bằng chữ màu, tô nền, in đậm hoặc gạch chân. Cần Internet để tải thư viện JSZip. |

Trang *Hướng dẫn* trên website có file mẫu để tải về.

**Quy tắc khi nhập:** website **không tự tạo hay đoán đáp án**.
- Câu không có đáp án, có đáp án dạng số mơ hồ (ví dụ `1`), hoặc có đáp án mâu thuẫn với phương án được đánh dấu: hiển thị **Cần kiểm tra**. Bạn có thể tự chọn đáp án cho câu đó ngay trong bản xem trước. Câu "Cần kiểm tra" không được đưa vào đề thi.
- Câu thiếu nội dung, hoặc có ít hơn 2 phương án: hiển thị **Lỗi** và không được nhập.

## Dữ liệu và tiến độ

- **Câu hỏi** và **tiến độ** được lưu riêng trong LocalStorage.
- Tiến độ gắn với **nội dung** câu hỏi (mã băm của câu hỏi + phương án). Vì vậy thêm, thay thế hay xóa bộ câu hỏi đều không làm mất tiến độ, và nhập lại bộ cũ sẽ thấy tiến độ cũ.
- Vào trang *Dữ liệu* để **Sao lưu tiến độ** ra file `.json`, rồi **Khôi phục** trên máy hoặc trình duyệt khác.

---

## Đưa website lên GitHub Pages

### Bước 1 — Tạo tài khoản GitHub
Vào <https://github.com>, chọn **Sign up**, nhập email, mật khẩu và tên tài khoản (ví dụ `nguyenvana`), rồi xác minh email.

### Bước 2 — Tạo Repository mới
Sau khi đăng nhập, nhấn dấu **+** ở góc trên bên phải, chọn **New repository**.

### Bước 3 — Đặt tên Repository
- **Repository name:** `quiz-requirements`
- Chọn **Public**. GitHub Pages miễn phí chỉ dùng được với repository công khai.
- Nhấn **Create repository**.

### Bước 4 — Upload toàn bộ mã nguồn
1. Trong repository vừa tạo, nhấn liên kết **uploading an existing file** (hoặc **Add file → Upload files**).
2. Mở thư mục `quiz-requirements` trên máy, chọn **toàn bộ nội dung bên trong** (`index.html`, `README.md`, `.nojekyll` và các thư mục `css`, `js`, `data`, `assets`), rồi kéo thả vào trang upload.
   > Kéo **các file và thư mục bên trong**, không kéo cả thư mục `quiz-requirements`. File `index.html` phải nằm ngay ở gốc repository.
   > File `.nojekyll` bị ẩn trên một số máy. Nếu không thấy thì có thể bỏ qua, website vẫn chạy.
3. Nhấn **Commit changes**.

Nếu đã cài Git, có thể dùng dòng lệnh thay cho bước trên:
```bash
cd quiz-requirements
git init
git add .
git commit -m "Website ôn tập Phân tích và Quản lý yêu cầu"
git branch -M main
git remote add origin https://github.com/ten-tai-khoan/quiz-requirements.git
git push -u origin main
```

### Bước 5 — Vào Settings
Trong repository, mở tab **Settings** (biểu tượng bánh răng).

### Bước 6 — Chọn Pages
Ở menu bên trái, mục *Code and automation*, chọn **Pages**.

### Bước 7 — Chọn Deploy from a branch
Ở mục **Build and deployment → Source**, chọn **Deploy from a branch**.

### Bước 8 — Chọn nhánh main và thư mục /root
Ở mục **Branch**, chọn `main` và thư mục `/ (root)`.

### Bước 9 — Nhấn Save

### Bước 10 — Lấy đường dẫn website
Chờ 1–3 phút rồi tải lại trang **Settings → Pages**. Dòng *"Your site is live at …"* sẽ hiện ra:

```
https://ten-tai-khoan.github.io/quiz-requirements/
```

Gửi đường dẫn này cho bạn bè. Mỗi người có tiến độ học riêng, lưu trên trình duyệt của họ.

### Cập nhật website về sau
Upload file mới đè lên file cũ (**Add file → Upload files**, rồi **Commit changes**). GitHub Pages tự cập nhật sau khoảng 1 phút.
Nếu chỉ muốn đổi bộ câu hỏi mặc định, thay cả `data/questions.json` và `data/questions.js`.

### Xử lý sự cố

| Hiện tượng | Cách khắc phục |
|---|---|
| Trang 404 | Kiểm tra `index.html` nằm ở gốc repository (không nằm trong thư mục con), và đã chọn `main` + `/ (root)`. Đợi thêm vài phút. |
| Trang hiện ra nhưng không có giao diện | Kiểm tra các thư mục `css`, `js` đã được upload đủ, và tên file đúng chữ thường. GitHub phân biệt chữ hoa và chữ thường. |
| Không thấy câu hỏi mới sau khi sửa | Nhấn Ctrl + F5 để tải lại hoàn toàn. |
| Mất tiến độ khi đổi máy hoặc trình duyệt | Tiến độ lưu trên từng trình duyệt. Dùng *Sao lưu tiến độ* và *Khôi phục* ở trang Dữ liệu. |

Website chỉ dùng **đường dẫn tương đối** (`css/style.css`, `data/questions.json`…) và điều hướng bằng dấu `#` (`#/exam`), nên chạy đúng trong thư mục con `/quiz-requirements/` của GitHub Pages mà không cần cấu hình thêm.

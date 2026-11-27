# 300 từ vựng TOEIC trong 24 ngày

Website học từ vựng TOEIC cho người mất gốc, dựng từ tài liệu "Tổng hợp 300 từ vựng TOEIC cho trình độ mất gốc".

**Học tại:** https://thuthaonguyen249119.github.io/toeic-24-ngay/

## Mỗi ngày gồm

**Ban ngày: học từ**
1. Học từ mới: flashcard lật thẻ, nghe phát âm, đánh dấu từ đã thuộc, bảng từ có ví dụ
2. Việt → Anh: nhìn nghĩa, gõ từ tiếng Anh
3. Tự đặt câu: viết câu của riêng bạn, tự lưu, kiểm tra có dùng đúng từ

**Buổi tối: 15 phút bài tập**
1. Điền từ vào chỗ trống (có chấm điểm, báo "đúng từ nhưng sai dạng")
2. Trắc nghiệm chọn từ đúng
3. Chép mỗi từ 3 lần

Ngoài ra: lộ trình 24 ngày, ôn tập tổng hợp (chọn nghĩa, chọn từ, nghe chọn từ, gõ từ), danh sách từ hay sai, sao lưu và khôi phục tiến độ.

## Cấu trúc

| File | Nội dung |
| --- | --- |
| `index.html` | Khung trang |
| `styles.css` | Giao diện |
| `app.js` | Toàn bộ logic (không cần build, không cần server) |
| `data.js` | Dữ liệu 24 ngày: 300 từ, 307 câu điền từ, 307 câu trắc nghiệm |

Tiến độ được lưu trong `localStorage` của trình duyệt. Muốn chuyển sang máy khác, dùng nút "Tải file sao lưu" ở trang chủ.

## Chạy thử trên máy

```bash
python3 -m http.server 8000
# mở http://localhost:8000
```

## Sửa dữ liệu

Mở `data.js`, mỗi ngày có:
- `vocab`: `word`, `pos`, `ipa`, `meaning`, `example`
- `fill`: `text` (chỗ trống là `___`), `key`, `alt` (các đáp án khác cũng chấp nhận)
- `mcq`: `q`, `options` (4 lựa chọn), `answer` (0 = A … 3 = D)

Các chỗ đã sửa so với tài liệu gốc (đáp án sai, lỗi chính tả, phiên âm) được liệt kê ở trang **Ghi chú** của website.

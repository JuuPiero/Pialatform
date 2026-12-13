# Lumera — Phía game của backend (phase 6)

Backend là một dự án riêng: `../LumeraBackend`. README của nó mô tả cách chạy, API và bảo mật. File này chỉ nói game
dùng backend thế nào.

## Thành phần

| File | Vai trò |
|---|---|
| `Game/net/BackendClient.ts` | Client REST. Giữ refresh token trong PlayerPrefs (`lumera.account`, kèm địa chỉ server) để lần mở sau tự đăng nhập lại; access token chỉ nằm trong bộ nhớ. Gặp 401 thì refresh một lần rồi gọi lại |
| `Game/ui/TitleScreen.ts` | Nút tài khoản ở góc dưới phải (*Sign In* / *Account: tên*), mở bảng Account: Name, Password, Sign In, Create Account, Sign Out, Back. Màn hình chỉ gọi giao diện `TitleAccount` |
| `Game/GameRoot.ts` | Dùng `TitleAccount` với BackendClient; đồng bộ nội dung và bản lưu; mở phòng co-op qua backend |
| `Game/save/SaveStore.ts` | `onSaved`: mỗi lần lưu trên máy xong thì GameRoot đẩy bản lưu lên mây |

## Luồng

1. **Đăng nhập** (hoặc tự đăng nhập lại khi mở game):
   - **Nội dung:** nếu `/content/version` khác bản game đang chạy, game tải `/content/bundle` và dựng lại `ContentDB`. Không bao giờ đổi nội dung khi đang có phiên chơi.
   - **Bản lưu:** bản trên server trở thành bản lưu của máy. Ngoại lệ: tài khoản mới chưa chơi (rev 1, playTicks 0) mà máy đã có tiến độ offline thì tiến độ đó được đẩy lên, không mất gì.
2. **Chơi đơn:** vẫn chạy `LocalSession` trên máy. Mỗi lần tự lưu, bản lưu được đẩy lên với `rev` máy biết, một lần ghi tại một thời điểm, bản mới nhất thắng. Nếu server báo 409 `conflict`, máy đang chơi thắng: lấy `rev` mới rồi ghi lại.
3. **Co-op khi đã đăng nhập:**
   - `POST /coop/rooms` (host, có thể kèm mã muốn dùng) hoặc `/coop/rooms/:code/join` trả về vé; game nối `ws://…/room?ticket=…`.
   - Giao thức giống hệt phase 5 (`Docs/Protocol.md`), nhưng server dùng bản lưu của tài khoản, không dùng bản client gửi.
   - Nếu vé báo phiên bản nội dung khác, game tải lại nội dung trước khi vào phòng.
   - Rời phòng thì đọc lại bản lưu từ server, vì phòng đã ghi tiến độ vào đó.
4. **Chưa đăng nhập:** co-op dùng DevServer~ như phase 5 (`ws://<host>:5190`). Tham số `?server=` luôn ép dùng DevServer.

## Địa chỉ

`GameRoot.backendUrl` để trống nghĩa là `http://<host của trang>:5200`. Tham số URL `?backend=http://máy:cổng` ghi đè
nó; giá trị `off` tắt hẳn backend (ẩn nút tài khoản, co-op qua DevServer).

## Kiểm tra

- Backend: `npm test` trong `../LumeraBackend`. Test đầu cuối dùng `RemoteSession` và `ContentDB` của game làm client.
- Game, bản build web: hai trang trình duyệt đăng nhập hai tài khoản, host / join cùng một mã, thấy nhau di chuyển. Dashboard cho thấy phòng, và revision bản lưu của hai tài khoản tăng sau khi rời phòng.

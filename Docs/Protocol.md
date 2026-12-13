# Lumera — Giao thức co-op (phase 5)

Co-op 2–4 người chạy trên một **server có thẩm quyền**: server chạy `World` thật của Sim (cùng code với bản offline),
client chỉ gửi nút bấm và hiển thị. Mọi thứ ở đây là TypeScript thuần trong `Sim/net/` + `Sim/session/RemoteSession.ts`,
nên server tham chiếu (`DevServer~`, Node) và backend sau này (phase 6) dùng lại nguyên code này.

## 1. Thành phần

| File | Vai trò |
|---|---|
| `Sim/net/codec.ts` | `ByteWriter` / `ByteReader` (nhị phân little endian, chuỗi ASCII 1 byte / ký tự), `DeltaEncoder` / `DeltaDecoder` |
| `Sim/net/protocol.ts` | Mã thông điệp, `PROTOCOL_VERSION`, đọc / ghi HELLO, COMMAND, sự kiện, WELCOME |
| `Sim/net/snapshot.ts` | `writeWorld` (trạng thái phòng + đội + actor), `WorldSnap`, `WorldReplica` (áp snapshot vào bản sao World) |
| `Sim/net/ServerRoom.ts` | Một phòng: World với một đội mỗi người chơi, hàng đợi input, snapshot, gửi Profile |
| `Sim/net/Lobby.ts` | Mã phòng 4 ký tự, host / join, từ chối (sai mã, đầy, lệch phiên bản), đóng phòng trống |
| `Sim/session/RemoteSession.ts` | `Session` phía client: dự đoán, đối chiếu, nội suy, phát sự kiện đúng lúc |
| `Game/net/WebSocketLink.ts` | `NetLink` trên WebSocket của trình duyệt |
| `Game/view/PlayerTags.ts` | Nhãn P1..P4 trên đầu nhân vật khi có nhiều hơn một đội |
| `DevServer~/server.ts` | Server tham chiếu: `ws` + `Lobby`, vòng 60 Hz |

`Game/` không biết đang chơi offline hay online: `GameRoot` chỉ đổi `LocalSession` thành `RemoteSession`.

## 2. Luồng thông điệp

Mỗi thông điệp WebSocket nhị phân bắt đầu bằng 1 byte loại.

| Loại | Chiều | Nội dung |
|---|---|---|
| `HELLO` 1 | C → S | phiên bản, `host` / `join`, mã phòng, Profile JSON |
| `INPUT` 2 | C → S | số lượng, rồi từng cặp (số thứ tự tick, bit nút) |
| `COMMAND` 3 | C → S | lệnh ngoài trận (`Command`: dùng đồ, trang bị, thoại, cửa hàng…) |
| `WELCOME` 10 | S → C | mã phòng, slot của người chơi, tick hiện tại của server |
| `SNAPSHOT` 11 | S → C | tick, `ack` (input cuối server đã dùng), khối World (delta), các sự kiện kèm tick |
| `PROFILE` 12 | S → C | Profile JSON của chính người chơi (khi đổi, ít nhất 10 s một lần) |
| `ERROR` 13 | S → C | lý do từ chối, rồi server đóng kết nối |

Server chạy 60 tick / s, gửi snapshot mỗi 3 tick (`SNAPSHOT_EVERY`). Input của mỗi client vào một hàng đợi có đệm
2 tick (hấp thụ dao động mạng); hàng đợi dài quá 12 thì bỏ bớt input cũ nhất để độ trễ không tích lại.

## 3. Mô hình client

- **Dự đoán**: đội của mình chạy ngay trên bản sao World bằng đúng code của server (`party.preTick` → actor
  `tickStatus` / `preTick` / `tick`), nên nhân vật phản hồi ở frame đầu tiên, không chờ server.
- **Đối chiếu**: mỗi snapshot, đội mình được đặt lại về trạng thái server (đủ f64, kể cả trường private) rồi chạy lại
  các input sau `ack` với `world.events.muted` (không phát sự kiện trùng). `corrections` đếm số lần kết quả lệch.
- **Nội suy**: người khác, quái, đạn hiển thị trễ `INTERP_TICKS` = 6 tick (100 ms), nội suy giữa hai snapshot
  (vị trí, thời gian trạng thái, khung chạy).
- **Sự kiện**: sự kiện của server được phát khi thời gian hiển thị tới tick của nó; đòn trúng vào đội mình phát ngay.
  Sự kiện loại đã dự đoán của chính mình (nhảy, lướt…) bị bỏ; spawn / despawn / phòng do bản sao tự sinh; sự kiện RPG
  cá nhân chỉ giữ của đội mình.
- Bản sao (`world.replica = true`) không tự sinh đạn, không đẩy thùng, không hồi sinh — những thứ đó đến từ snapshot.

## 4. Snapshot và băng thông

Trạng thái đầy đủ (f64, đủ để mô phỏng lại chính xác) của mỗi đội và actor được ghi thành một khối, rồi mã hoá
**delta** so với khối trước của cùng khoá (id actor; `-1 - slot` cho đội): XOR + run-length. WebSocket tin cậy và đúng
thứ tự nên không cần xác nhận. Đo bằng `coop.test.ts` (3 người, trận boss): khoảng **23 KB/s xuống** mỗi người
(World 92 %, sự kiện 6 %, Profile 1 %) và 0,8 KB/s lên.

Hướng tối ưu sau này:
- Lượng tử hoá actor được nội suy (người khác / quái chỉ cần vị trí 16 bit + trạng thái, không cần f64 đầy đủ).
- Chỉ gửi actor gần người chơi (interest management) khi phòng lớn.
- Server thiếu input (client lag): hiện lặp lại nút cuối; có thể ước lượng tốt hơn.
- Dự đoán hitstop / va chạm với người khác; bù trễ (lag compensation) cho đòn đánh người chơi.

## 5. Chạy thử

```
node DevServer~/run.mjs [--port 5190]       # bundle server.ts bằng esbuild của PiaEngine rồi chạy
```

Trong game: màn hình tiêu đề ▸ **Co-op** ▸ *Host a Room* (server tạo mã) hoặc nhập mã ▸ *Join Room*. Mặc định game nối
tới `ws://<host của trang>:5190`; tham số URL bỏ qua màn tiêu đề:
`?coop=host&code=ABCD`, `?coop=join&code=ABCD`, `&server=ws://máy:cổng`.

Test: `node Tools~/test.mjs coop` — lobby, dự đoán khớp server (0 lần sửa), 3 bot đánh thắng Hollow Warden qua mạng
giả lập 40–55 ms mỗi chiều, người rời phòng biến mất và phòng trống bị đóng.

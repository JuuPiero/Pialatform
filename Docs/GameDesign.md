# Lumera: Echoes of the Veil — Tài liệu thiết kế (bản 0.1)

> Tên tạm (working title) — kiểm tra trùng tên / thương hiệu trước khi phát hành.
> Action RPG 2D màn ngang, co-op online, nhiều nền tảng, làm bằng PiaEngine.
> Học **cơ chế** của các action RPG thế giới mở (đổi nhân vật trong đội, nguyên tố phản ứng, né hoàn hảo,
> kỹ năng vào / ra sân khi đổi người); thế giới, nhân vật, tên gọi và hình ảnh đều là của riêng game này.

## Mục lục
1. [Tổng quan](#1-tổng-quan)
2. [Thế giới](#2-thế-giới)
3. [Gameplay lõi](#3-gameplay-lõi)
4. [Hệ thống RPG](#4-hệ-thống-rpg)
5. [Co-op online](#5-co-op-online)
6. [Kiến trúc kỹ thuật](#6-kiến-trúc-kỹ-thuật)
7. [Hợp đồng với backend](#7-hợp-đồng-với-backend-sơ-bộ)
8. [Asset và license](#8-asset-và-license)
9. [Kế hoạch theo phase](#9-kế-hoạch-theo-phase)
10. [Rủi ro và câu hỏi còn mở](#10-rủi-ro-và-câu-hỏi-còn-mở)

---

## 1. Tổng quan

| | |
|---|---|
| Thể loại | Action RPG 2D màn ngang (platformer + combat combo), khám phá theo vùng, cốt truyện qua quest |
| Người chơi | 1 người (offline được) hoặc co-op 2–4 người qua server |
| Nền tảng | Web + desktop trước; sau đó mobile (cảm ứng), Nintendo 3DS, bản demo Playable Ad |
| Điều khiển | Bàn phím + chuột, tay cầm, cảm ứng (phase sau) |
| Online | Backend riêng của chủ dự án: tài khoản, dữ liệu người chơi, lobby, **realtime co-op**, dashboard quản lý |
| Trụ cột | 1) Combat đã tay: combo, né hoàn hảo, đổi người liên tục · 2) Đội 3 nhân vật + phản ứng nguyên tố · 3) Khám phá vùng đất, quest, đối thoại · 4) Chơi cùng bạn bè |

Vòng chơi một phiên: vào vùng → đi cảnh / mở rương / giải đố → đánh quái, dùng phản ứng nguyên tố → làm quest, nói
chuyện NPC → nhận vật phẩm → nâng cấp nhân vật / trang bị → mở vùng mới. Co-op: mời bạn vào thế giới của mình hoặc
vào phòng chung (domain / boss).

## 2. Thế giới

**Lumera** là một quần đảo bay lơ lửng trên **Màn Sương (the Veil)** — biển sương nuốt chửng mọi thứ rơi xuống.
Xưa kia **Tâm Quang (Heartlight)**, mặt trời pha lê ở trung tâm quần đảo, giữ các đảo bay và soi sáng Màn Sương.
Tâm Quang vỡ; các mảnh rơi khắp nơi. Sương dâng lên, mang theo **Hollow** — những sinh vật rỗng được nặn từ ký ức
bị Màn Sương nuốt.

Người chơi là một **Lữ Khách (Wayfarer)**, người hiếm hoi có thể **cộng hưởng (Resonate)** với **Tiếng Vọng
(Echo)** — ký ức của các anh hùng xưa còn đọng trong mảnh Tâm Quang. Lữ Khách mang theo ba Tiếng Vọng và thay nhau
hiện thân thành họ trong trận đánh: đó là lý do câu chuyện cho việc **đổi nhân vật trong đội**. Ở co-op, mỗi người
chơi là một Lữ Khách với đội Tiếng Vọng của riêng mình.

Vùng đất (mỗi vùng = một bộ tile / nhạc / quái riêng, mở dần theo cốt truyện):

| Vùng | Chất liệu | Ghi chú |
|---|---|---|
| Rừng Sồi Thắp (Kindled Oakwood) | tile oak woods của prototype | vùng mở đầu, hướng dẫn |
| Rừng Rậm Ngập (Drowned Jungle) | tile Jungle của prototype | vùng 2, nước / leo trèo |
| Pháo Đài Sương (Veil Bastion) | tile "Legacy Dungeon" của Anokolisa + nền tự vẽ | vùng 3, pháo đài + boss Veil Sentinel (đã làm) |

Nhân vật mở đầu (ánh xạ từ art có sẵn của prototype):

| Tiếng Vọng | Art | Vai trò | Vũ khí | Nguyên tố |
|---|---|---|---|---|
| **Aria**, nữ hiệp sĩ giữ cổng | Knight | tank / phá giáp | kiếm + khiên (đỡ đòn) | Đá (Stone) |
| **Rhea**, thợ săn mũ đỏ | Red Hood | tầm xa | cung | Gió (Gale) |
| **Vex**, kẻ săn bóng | Rogue | sát thương nhanh, cơ động | dao đôi + dao ném | Bóng (Umbra) |
| **Aero**, kiếm sĩ sét (gia nhập ở vùng 3) | Heroes99 | cận chiến nhanh + phép | lưỡi pha lê (Prism Edge) | Sét (Volt) |

## 3. Gameplay lõi

### 3.1 Di chuyển
Chạy, nhảy (giữ nút = nhảy cao hơn, coyote time + jump buffer), nhảy đôi (mở khóa), lướt (dash, có i-frame), bám
mép (ledge grab), trượt tường + nhảy tường, lướt bay (glide, tốn thể lực), đẩy vật. **Thể lực (Stamina)** dùng
chung cho chạy nhanh, lướt bay, leo tường, né liên tiếp.

Vật lý nhân vật là **controller động học viết tay** (AABB va chạm với lưới tile + vài collider khối), không dùng
rigidbody: cảm giác platformer chính xác, chạy giống hệt nhau trên client và trên server (xem §6).

### 3.2 Combat
- **Đánh thường**: combo 3–4 đòn (mỗi đòn có hitbox theo frame, hitstop, đẩy lùi); đòn trên không; đòn nặng
  (giữ nút); đòn bổ xuống (plunge).
- **Kỹ năng (Skill)**: có hồi chiêu, gây nguyên tố.
- **Tuyệt kỹ (Ultimate)**: cần đầy **Năng lượng**, nhận từ đánh trúng và hạt năng lượng quái rơi.
- **Né (Dodge)**: i-frame; **né hoàn hảo** (trong ~0.15 s trước khi bị trúng) → trạng thái **Tập Trung** 1.5 s
  (đòn đánh nhanh hơn, phản công đặc biệt). Ở offline có làm chậm thời gian; ở co-op **không** làm chậm thời gian của
  thế giới (người khác đang chơi), chỉ buff riêng người né.
- **Đỡ / phản đòn (Parry)**: Xuống + Đánh. Mỗi nhân vật có đòn đỡ riêng (`parry` của nhân vật, cửa sổ `move.parry`
  tick đầu): đỡ trúng → kẻ tấn công choáng + mất giáp, đạn bị gạt đi (Deflect), người đỡ nhận năng lượng và
  **Phản Kích (Riposte)**: đòn kế tiếp trong `riposteTicks` được thêm sát thương. Đòn **không đỡ được**
  (`unparryable`) có tia sáng báo đỏ: phải né.
- **Đòn tụ lực (Charge)**: giữ nút Đánh trên mặt đất → tụ (đi chậm), đủ `chargeTicks` thì thả ra đòn nặng của nhân vật
  (`charge`: có thể phá thủ `guardBreak`, có giáp `armor`); thả sớm = hủy. Lướt hủy tụ lực.
- **Kết liễu (Finisher)**: quái đang vỡ giáp (choáng) ở gần → nút Đánh tung đòn kết liễu (`finisher`: × `finisherBonus`,
  hết choáng, hồi năng lượng).
- **Quái cầm khiên** (`guard`): chặn đòn từ phía trước (mất giáp × `guardPoise`); hết giáp thì vỡ thủ; đòn phá thủ xuyên qua.
  AI `fighter` (Bone Archer, Bulwark, Reaver): chọn đòn theo tầm, cung thủ lùi giữ khoảng cách.
  Mọi hệ số ở `Data/rules/rules.json` (khóa thiếu = mặc định trong `Sim/combat/tuning.ts`).
- **Thanh Cộng Hưởng (Resonance)**: đầy dần khi đánh. Đổi người lúc thanh đầy → người rời sân tung **Outro**
  (một đòn / hiệu ứng để lại), người vào sân tung **Intro** (đòn vào sân). Đổi người khi thanh chưa đầy thì chỉ đổi
  thường (hồi đổi 1 s).
- **Choáng / giáp (Poise)**: quái có thanh giáp; phá giáp → choáng, nhận thêm sát thương.
- **Boss**: không bị đẩy lùi / hút / trói; chia **pha** theo % máu (dữ liệu `phases` của quái): mỗi pha có dấu nguyên tố
  bẩm sinh riêng, tốc độ, nhịp đánh và bộ đòn chọn ngẫu nhiên có trọng số theo khoảng cách; vào pha mới thì gầm
  (bất tử trong lúc gầm). Boss gục → vùng được giải phóng.
- Chết: nhân vật gục → tự đổi sang người còn sống; cả đội gục → hồi sinh ở điểm dịch chuyển gần nhất.

**Đội khởi đầu (đã làm ở phase 2)** — phím 1 / 2 / 3 hoặc Tab đổi người, E skill, Q tuyệt kỹ:

| Nhân vật | Nguyên tố | Lối đánh | Skill | Tuyệt kỹ |
|---|---|---|---|---|
| Aria | Đá | cận chiến khiên + kiếm, combo 3 đòn | Shield Bash (phá giáp mạnh) | Quake (chấn động diện rộng) |
| Rhea | Gió | bắn cung tầm xa, đòn gió cận | Gale Cutter (lưỡi gió xuyên, gây Cuốn) | Tempest (lốc xoáy hút quái) |
| Vex | Bóng | dao găm nhanh, lướt | Shadowstep (dịch chuyển chém) | Knife Fan (quạt dao bóng) |

### 3.3 Nguyên tố và phản ứng
Năm nguyên tố **Lửa (Solar)**, **Nước (Tide)**, **Gió (Gale)**, **Sét (Volt)**, **Bóng (Umbra)**, cộng **Đá
(Stone)** cho sát thương vật lý nặng / phá giáp (không phản ứng). Đòn có nguyên tố để lại **dấu (aura)** trên mục
tiêu trong vài giây; đòn nguyên tố khác chạm vào dấu → **phản ứng**:

| Dấu + đòn | Phản ứng | Hiệu ứng |
|---|---|---|
| Lửa + Nước | Hơi Nước (Steam) | sát thương ×1.5, làm mờ tầm nhìn quái |
| Lửa + Sét | Quá Tải (Overload) | nổ diện rộng, đẩy văng |
| Nước + Sét | Dẫn Điện (Conduct) | sét lan sang các mục tiêu ướt gần đó |
| Gió + (Lửa / Nước / Sét / Bóng) | Cuốn (Swirl) | lan dấu nguyên tố đó ra xung quanh, hút quái nhẹ |
| Bóng + Lửa | Nhật Thực (Eclipse) | bỏ qua 30 % phòng thủ trong 4 s |
| Bóng + Nước | Chìm (Undertow) | trói chân ngắn |
| Bóng + Sét | Đứt Gãy (Fracture) | giảm giáp, tăng sát thương chí mạng nhận vào |

Mọi hệ số nằm trong dữ liệu (`Data/combat/reactions.json`), chỉnh được từ dashboard.

### 3.4 Công thức sát thương
```
dmg = ATK × hệ số kỹ năng × (1 + %tăng sát thương) × chí mạng × hệ số phòng thủ × hệ số kháng × hệ số phản ứng
hệ số phòng thủ = (cấp tấn công + 100) / (cấp tấn công + 100 + DEF mục tiêu)
```
Một hàm thuần trong `Sim/combat/damage.ts`, dùng cho cả client (offline) và server (co-op).

### 3.5 Boss đầu tiên: Hollow Warden (đã làm)
Bộ xương khổng lồ phủ rêu canh **Warden's Hollow**, đấu trường sau Thornridge (có đền nghỉ ngay trước cửa).
- **Pha 1 — dấu Lửa**: chém lớn (gồng lâu: cơ hội né hoàn hảo), dậm đất tung hai **sóng đất** chạy dọc sàn (nhảy qua
  hoặc lướt xuyên). Vex (Bóng) gây **Nhật Thực**, Rhea (Gió) gây **Cuốn**.
- **Pha 2 (≤ 50 % máu) — dấu Nước**: gầm đẩy lùi, nhanh hơn, thêm lao chém tầm trung và **mưa gai** bắn vòng cung.
  Vex gây **Chìm**; thanh máu boss đổi màu theo dấu.
- Thanh giáp lớn: phá giáp (Shield Bash, chuỗi đòn nặng, tuyệt kỹ) → boss choáng 2 s, nhận thêm sát thương.

### 3.6 Vùng 3: Pháo Đài Sương và Veil Sentinel (đã làm)
Sau khi xong chương 1, Maren (hội thoại `maren.chapterEnd`) đặt cờ `bastionOpen` và mở `quest.bastion`: lối ra phía
đông của Sunken Heart (bị "bức tường sương" chặn trước đó, có thông báo) dẫn tới 5 phòng — **Mistgate** (waypoint, lũy
bậc thang có cung thủ, một Lumen Seed), **Hall of Banners** (sàn gai vượt bằng gờ đá), **The Oubliette** (cần gạt trên
cao mở cổng ngục, rương), **Moonlit Ramparts** (leo lên qua cung thủ, đền nghỉ, Lumen Seed thứ hai), **Throne of Veils**
(boss). Quái mới: Veil Archer / Bulwark / Reaver (biến thể cấp 9–10 của quái xương). Boss **Veil Sentinel** (kiếm sĩ
già, art Samurai):
- **Pha 1 — dấu Bóng**: chém rút kiếm (đỡ / phản đòn được), **lưỡi trăng** bay sát sàn (nhảy qua), **iaido** — biến
  mất rồi chém xuyên qua cả đoạn đường lao tới (dấu đỏ: không đỡ được, phải lướt né).
- **Pha 2 (≤ 50 %) — dấu Sét**: gầm đẩy lùi, nhanh hơn, iaido thường hơn, ba lưỡi trăng xòe hình quạt.
- Xong boss: rương mảnh Tâm Quang thứ ba → về nói với Maren → `chapter2Done` (vàng, kinh nghiệm, Lumen Seed, Star Ore).
- Cân bằng: Sentinel 12 000 HP, nhắm cho đội ~cấp 18 (đã thăng 1): bot thắng trong ~45 s, đội còn ít máu; cấp 22 ~35 s.
  Banner "khu vực hoàn thành" hiện một lần cho mỗi phòng boss (trước đây chỉ một lần cho cả thế giới: Sentinel không hiện).
Kiểm tra: `Tests~/chapter2.test.ts` (cửa sương đóng / mở, cần gạt, bot đánh thắng Sentinel qua đủ hai pha, banner hoàn thành;
mọi lối ra, vật thể và đền nghỉ của 5 phòng tới được từ mỗi lối vào — BFS theo tầm nhảy).
Trên 3DS: UI dùng usage `<Gamepad>/{Submit}` / `{Cancel}` để nút A xác nhận, B quay lại (quy ước Nintendo).

### 3.7 Hướng dẫn: gợi ý theo ngữ cảnh (đã làm)
Phòng có thể khai báo `hints` (`{ id, x: [cột đầu, cột cuối], text }`): khi người chơi đứng trong các cột đó, khung gợi ý ở
cuối HUD (`Game/ui/HintPanel.ts`) hiện câu chỉ dẫn; `{Jump}`, `{Attack}`… được thay bằng phím của thiết bị đang dùng
(`Game/ui/glyphs.ts`: bàn phím, tay cầm kiểu Xbox, nút 3DS theo vị trí, nút cảm ứng — tay cầm / bàn phím theo thiết bị
bấm gần nhất). Gợi ý đã hiện đủ 1,5 s thì không hiện lại (PlayerPrefs `lumera.hints`, xóa khi New Game); Settings ▸
Tutorial hints tắt hẳn. Vùng 1 có 11 gợi ý: chạy / nhảy đôi, nói chuyện, đánh + tụ lực, lướt + né hoàn hảo, xuống bục, menu
(Forest Gate); đổi nhân vật + skill, ultimate, đỡ đòn, nhảy tường (Mossy Hollow); phản ứng nguyên tố (Thornridge).
ContentDB kiểm tra id không trùng, cột nằm trong phòng và tên input hợp lệ (`HINT_ACTIONS`); test trong `content.test.ts`.

### 3.8 Aero (Sét) và đổi đội hình (đã làm)
Aero bị nhốt trong một xà lim ở góc trên bên phải Oubliette (`bastion.cells`): trước khi kéo cần gạt thì chỉ nói chuyện qua
song sắt (`aero.caged`); cần gạt mở cả cổng xà lim, lần nói tiếp theo (`aero.freed`) chạy hành động `recruit char.aero`
+ cờ `aeroJoined` (NPC ẩn đi nhờ điều kiện `if` mới của NpcDef). Nhân vật mới vào roster ở cấp / bậc đột phá cao nhất
của roster; còn chỗ (đội < 3) thì vào đội ngay, đầy thì ở hàng dự bị.
Bộ chiêu: chuỗi 3 nhát lưỡi pha lê (nhát 3 phóng tia `aero.spark`), chém trên không, skill **Volt Step** (dịch chuyển
5 ô về trước, dừng trước tường), ultimate **Thunderfall** (cột sét `aero.storm` hút địch, đánh nhiều lần), outro nổ sét
`aero.outro`; đỡ đòn / tụ lực / kết liễu dùng lại clip Slash2 / VoltStep / Slash3; 10 talent `aero.t.*`.
Art: sprite Heroes99 (quay mặt sang trái: `artFacesRight` false) cắt bằng `Tools~/import-aero.mjs` (18 clip, chân dung,
icon Prism Edge); tia / cột / vụ nổ sét là art tự vẽ bằng script (VoltSpark / VoltStorm / VoltBurst) + material
SkillVolt (shader Skill Glow), viền nhân vật CharAero.
Đổi đội hình: menu ▸ Party liệt kê cả roster (đội trước, dự bị mờ + "reserve"), nút **Join party / Leave party** gửi
Command `setParty`; Sim chỉ cho đổi khi nhân vật đứng ở đền nghỉ hoặc waypoint (`PartyRpg.atRest`), đội 1-3 người,
`World.reformParty` giữ nguyên các thành viên cũ, tạo actor mới (đầy máu) cho người vào và để người đầu đội thay chỗ nếu
nhân vật đang ở sân rời đội. Sự kiện `recruit` / `formation` hiện thông báo; online cũng chạy (replica dựng lại đội khi
danh sách thành viên đổi). Test: `chapter2.test.ts` (giải cứu, cấp gia nhập, từ chối ngoài đền, đổi ở waypoint),
`party.test.ts` (combo, Volt Step, Thunderfall).

### 3.9 Bản địa hóa: English / Tiếng Việt (đã làm)
Kiểu gettext: tiếng Anh là ngôn ngữ nguồn và là khóa. Bảng dịch `Assets/Locale/vi.json` (`{ kind: 'locale', id, name,
entries: [{ en, text }] }`, mảng chứ không phải object để pia2cpp đọc được) gắn vào `GameRoot.locales`; ngôn ngữ là một
dòng của Settings (`language`: 0 English, 1 = bảng đầu tiên), đổi là áp dụng ngay.
- **Code**: mọi chuỗi hiển thị qua `tr(s)`, chuỗi có giá trị qua `trf('{0} joined the party!', name)` (bản dịch phải giữ
  `{0}` `{1}`…, token gợi ý `{Jump}` và thẻ `<color>`), lý do từ chối của Sim qua `trMessage` (Sim chỉ phát id và
  câu tiếng Anh, không bao giờ thấy chữ đã dịch: replay / co-op không đổi).
- **Nội dung**: `ContentText.apply(db)` dịch tại chỗ tên / mô tả của nhân vật, talent, quái, phòng, gợi ý, vùng, vật phẩm,
  NPC, cửa hàng, quest, hội thoại, phản ứng (giữ bản gốc theo khóa `<loại>:<id>:<trường>` để đổi qua lại).
- **Scene**: `Loc.applyScene(roots)` dịch các nhãn TextMeshProUGUI tĩnh của World.scene / các màn dựng lúc chạy
  (nhãn đổi bởi code thì nguồn mới là chữ code đặt).
- **Công cụ**: `node Tools~/locale.mjs` gom lại toàn bộ chuỗi (content, scene / prefab, code) vào bảng, giữ bản dịch cũ,
  báo chuỗi chưa dịch / bị bỏ; `--check` thoát 1 khi còn chuỗi chưa dịch — `content.test.ts` chạy nó và kiểm tra token
  của từng bản dịch. Thêm chữ mới: viết bằng tiếng Anh qua `tr`, chạy `locale.mjs`, điền `text` trong vi.json.
- 3DS: font TMP dựng sẵn (Inter SDF) có đủ dấu tiếng Việt; chữ do script tạo (Settings, Talents) cần bản sửa engine
  `TMP_Text::add` (PiaEngine 74f5265). Màn Settings dùng điều hướng Explicit (các nút màn tiêu đề phía sau từng "bắt" phím xuống).

### 3.10 Giao diện "Wave" (đã làm)
Phong cách UI chung: kính xanh navy tối, viền mảnh màu vàng champagne, icon nét mảnh, thẻ dạng lưới + bảng chi tiết.
Toàn bộ art là art tự sinh: `node Tools~/gen-ui-art.mjs` vẽ SVG → PNG vào `Assets/Art/UI/Wave/` (nền sao, khung 9-slice,
nút sáng / tối, đường kẻ, kim cương, icon menu / chỉ số, chân dung cắt từ sprite nhân vật, đầu tròn cho HUD) và ghi
.meta với GUID cố định.
- **Menu**: thanh icon dọc bên trái (RailTabs: icon đổi màu + vạch vàng ở tab đang mở), tiêu đề có icon, ô vàng góc phải,
  nút đóng. Party = lưới thẻ nhân vật + nhân vật lớn ở giữa + cột chỉ số có icon; Bag = lưới thẻ vật phẩm (dải màu độ hiếm)
  + bảng chi tiết; Quests = danh sách + phần thưởng dạng thẻ + nút theo dõi; Map / System cùng khung.
- **HUD**: thanh máu dưới giữa (tên trái, cấp phải), đội hình đầu tròn bên phải, nút Skill / Ultimate tròn góc phải dưới
  (SkillHud: hồi chiêu dạng quạt, vòng sáng khi Ultimate sẵn sàng; ẩn trên cảm ứng vì đã có nút ảo), quest tracker góc trái
  trên. Khi một màn chặn game (thoại, cửa hàng, menu) nhóm Status (CanvasGroup) mờ đi.
- **Thoại / Cửa hàng / Tiêu đề / Settings / Talents** dùng cùng bộ sprite; Settings / Talents dựng bằng code lấy sprite
  qua `RpgArt.icons` (khóa `ui.*`, `icon.*`), thiếu thì vẽ màu phẳng.

## 4. Hệ thống RPG

### 4.1 Nhân vật và tiến triển
- **Cấp nhân vật** 1–60 (kinh nghiệm từ sách / quái), mỗi 10 cấp cần **đột phá** (vật liệu vùng + vật liệu boss).
- **Cấp kỹ năng** (đánh thường / skill / tuyệt kỹ) 1–10, nâng bằng vật liệu.
- **Thiên phú (Talent)** — đã làm: mỗi nhân vật một cây ~10 nút (`talents` trong file nhân vật: hàng = bậc, nút cần
  nút bậc trên). Điểm = `talentStart` + cấp / `talentEvery` + đột phá × `talentPerAscension` (progression.json;
  1 + 10 + 3 = 14 ở cấp tối đa, cây tốn ~18: phải chọn hướng). Hiệu ứng (`Sim/rpg/talents.ts` TALENT_STATS): chỉ số
  (HP / ATK / DEF %, chí mạng, giáp), sát thương theo loại đòn (thường / skill / tuyệt kỹ / tụ lực / kết liễu), phản
  ứng, quái vỡ giáp, phản kích, cửa sổ đỡ, tụ lực nhanh, hồi skill, năng lượng, hồi máu khi đỡ. Đạn giữ loại đòn đã bắn
  ra nó. Đặt lại cả cây tốn `talentResetGold`. Màn hình: menu ▸ Party ▸ Talents (ui/TalentScreen, Q / E đổi người,
  chạm lần hai / Submit để học).
- **Chỉ số**: HP, ATK, DEF, Tỉ lệ / Sát thương chí mạng, Tăng sát thương nguyên tố, Hồi năng lượng, Tinh thông
  phản ứng, Giáp (Poise), Tốc chạy.
- **Cấp Lữ Khách** (cấp tài khoản): mở vùng, quest, độ khó quái.
- **Chòm sao / trùng ký (Echo Bond)**: bản sao nhân vật mở thêm hiệu ứng (chỉ khi có hệ nhận nhân vật trùng).

### 4.2 Trang bị
- **Vũ khí**: một cái / nhân vật, theo loại (kiếm, cung, dao, trượng), cấp + tinh luyện, chỉ số chính + phụ, hiệu ứng.
  **Cường hóa** — đã làm: menu ▸ Party ▸ Upgrade, mỗi cấp tốn vàng (`goldBase × goldGrowth^(cấp-1)`) + vật liệu theo
  dải cấp (`progression.weaponUpgrade.bands`: **Star Ore** từ quái xương / slime / boss / cửa hàng Pip, thêm Bone
  Shard / Ember Core / Warden Heartwood ở dải cao); cấp tối đa theo độ hiếm (`maxLevel`: 10 / 15 / 20 / 30 / 40).
- **Ấn Ký (Sigil)**: 3 ô / nhân vật, chỉ số chính ngẫu nhiên theo ô, 2–4 chỉ số phụ, **bộ** 2 / 3 món cho hiệu ứng.
- Chỉ số được tính bởi `Sim/stats` (chỉ số gốc theo cấp + vũ khí + ấn ký + buff), không lưu chỉ số cuối vào save.

### 4.3 Túi đồ (Inventory)
Tab: Vũ khí · Ấn Ký · Vật liệu nâng cấp · Đồ dùng (thuốc, đồ ăn) · Nhiệm vụ · Tiền tệ. Vật phẩm xếp chồng (theo
`itemId`) hoặc đơn chiếc (vũ khí / ấn ký có `uid`, khóa / bỏ khóa). Thao tác (thêm, dùng, trang bị, nâng cấp, bán)
là hàm thuần trong `Sim/inventory`: offline chạy trên máy, online gửi lệnh lên server để server áp dụng và trả kết quả.

### 4.4 Quest
- Loại: Chính tuyến, Phụ, Nhiệm vụ ngày, Ủy thác vùng, Sự kiện, Khám phá.
- Một quest = danh sách **bước**; mỗi bước có **mục tiêu** (đi tới vùng, nói chuyện NPC, giết N quái loại X, nhặt /
  giao vật phẩm, kích hoạt vật thể, sống sót T giây, thắng trận) + điều kiện + phần thưởng + lệnh khi xong (mở
  đối thoại, sinh quái, mở cửa...).
- Tiến độ là **sự kiện** game phát ra (`EnemyKilled`, `ItemCollected`, `TalkedTo`, `EnteredArea`, `Interacted`...)
  đi qua `Sim/quest`. Định nghĩa quest (JSON, không đổi lúc chạy) tách khỏi **trạng thái quest của người chơi**
  (save) — khác prototype, nơi trạng thái ghi vào ScriptableObject.
- Theo dõi quest trên HUD, đánh dấu đích trên bản đồ, nhật ký quest.

### 4.5 Đối thoại
- Cây đối thoại JSON: nút **lời thoại** (người nói, chân dung, giọng), **lựa chọn**, **điều kiện** (biến / quest /
  vật phẩm), **hành động** (đặt biến, nhận / mất vật phẩm, bắt đầu / tiến quest, mở cửa hàng), **nhảy**.
- Biến toàn cục + biến theo NPC (giống biến của ink trong prototype). Có thể viết đối thoại dạng văn bản gọn
  (giống ink / Yarn) rồi chuyển sang JSON bằng một công cụ editor.
- UI: hộp thoại có chân dung, chữ chạy, tua nhanh, lịch sử thoại, lựa chọn bằng phím / chạm.

### 4.6 Thế giới và khám phá
Điểm dịch chuyển (waypoint), rương (thường / quý / đố), câu đố (công tắc, đẩy thùng, đèn — như puzzle bảng màu của
prototype), vật phẩm hái lượm, **Hạt Sáng (Lumen Seed)** sưu tầm để nâng thể lực, NPC + cửa hàng, cửa / cổng
khóa bằng quest, bản đồ vùng, thời gian trong ngày (tùy chọn).

### 4.7 Kinh tế (mở)
Tiền vàng trong game, vật liệu. **Gacha / thanh toán thật: chưa thiết kế** — quyết định kinh doanh, để phase sau
(§10).

### 4.8 Chương mở đầu (đã làm ở phase 3)
- **Chuỗi quest chính**: *The Wayfarer Wakes* (nói với Elder Maren → đuổi 4 slime ở cổng / Mossy Hollow → báo lại) →
  *A Shard in the Canopy* (leo giếng của Mossy Hollow bằng nhảy tường tới Canopy Rest, mở rương lấy Heart Shard, đưa
  Maren → kiếm Oakheart, mở đường tới đấu trường) → *The Hollow Warden* (hạ boss, mang Heartwood về → dao Duskfang,
  cờ `prologueDone`). Phụ: *Peddler's Request* của Pip the Peddler (gom Slime Gel).
- **NPC**: Maren, Pip (cửa hàng *Pip's Wares* mở từ lựa chọn trong thoại). **Rương**: Mossy Hollow, Thornridge,
  Canopy Rest (rương canopy chỉ hiện khi quest cần).
- **Màn hình**: tiêu đề (New Game / Continue), hộp thoại (chữ chạy, chân dung, lựa chọn), menu 4 tab (Party: chỉ số,
  EXP, lên cấp bằng sách, đột phá, đổi vũ khí · Bag · Quests: theo dõi quest · System: lưu, về tiêu đề), cửa hàng
  mua / bán, theo dõi quest trên HUD, thông báo nhặt đồ / vàng / lên cấp / quest. Điều khiển được bằng chuột, bàn
  phím và tay cầm (Esc / Tab / Start mở menu, Q / E hoặc vai trái / phải đổi tab).
- **Lưu offline**: tự lưu khi nghỉ, xong quest, mở rương, lên cấp; lưu tay trong System. Tiếp tục ở phòng lưu gần nhất.
- Chưa làm (để phase sau): Ấn Ký, cấp kỹ năng, Cấp Lữ Khách, nhiệm vụ ngày / ủy thác, đánh dấu đích trên bản đồ,
  lịch sử thoại.

## 5. Co-op online

### 5.1 Mô hình (đã chọn)
**Backend của chủ dự án lo cả realtime**: tài khoản, dữ liệu người chơi, lobby, phòng co-op và mô phỏng thế giới
co-op chạy trên backend; Pia lo hiển thị + nhập liệu + dự đoán phía client.

Để logic game không phải viết hai lần, **lõi mô phỏng (`Sim/`) là TypeScript thuần, không phụ thuộc engine**: cùng
code chạy trong game (offline) và trong backend (co-op). Vì thế đề xuất **viết backend bằng Node.js + TypeScript**
(import thẳng thư mục `Sim/` hoặc một package npm chung). Nếu backend dùng ngôn ngữ khác, phần realtime phải viết
lại `Sim/` bằng ngôn ngữ đó và luôn giữ hai bản khớp nhau (có bộ test chung dạng dữ liệu vào / ra).

### 5.2 Ai quyết định cái gì
| Thứ | Quyết định bởi | Ghi chú |
|---|---|---|
| Vị trí / chuyển động của nhân vật mình | client (dự đoán ngay), server kiểm tra tốc độ / va chạm | phản hồi tức thì, chống dịch chuyển gian lận |
| Đòn đánh trúng quái | client gửi "đã đánh trúng X bằng đòn Y ở tick T", server kiểm tra (khoảng cách, hồi chiêu, tick) rồi tính sát thương | công thức chạy trên server |
| HP / trạng thái / AI của quái, loot, rương | server | mọi client chỉ hiển thị |
| Inventory, quest, tiền, cấp | server (lưu DB) | client gửi lệnh, nhận kết quả |
| Hiệu ứng hình ảnh, âm thanh, camera | client | |

### 5.3 Đồng bộ
- Server chạy tick cố định (20–30 Hz); gửi **snapshot / delta** (quái, người chơi khác, sự kiện combat).
- Client: người chơi khác và quái được **nội suy** (trễ ~100 ms); nhân vật của mình **dự đoán** + chỉnh lại khi
  lệch lớn.
- Giao thức: WebSocket (web, desktop, mobile, 3DS đều có — 3DS chỉ `ws://`), message nhị phân gọn; danh sách
  message ở `Sim/net/protocol.ts` (dùng chung với backend).
- Offline dùng **cùng giao diện phiên (Session)**: `LocalSession` chạy `Sim` ngay trong game, `RemoteSession` nói
  chuyện với backend. Mọi gameplay đi qua Session → chơi đơn và co-op là cùng một đường code.

### 5.4 Luồng co-op
Đăng nhập (backend, token) → lobby: mời bạn / vào phòng theo mã / tìm trận cho domain → backend tạo phòng realtime
(thế giới của chủ phòng hoặc màn domain) → các client kết nối WebSocket với vé vào phòng → chơi → kết thúc: backend
ghi phần thưởng / tiến độ cho từng người.

## 6. Kiến trúc kỹ thuật

### 6.1 Các lớp
```
Sim (TypeScript thuần, KHÔNG import @pia/core)        ← dùng chung với backend
  core/       số ngẫu nhiên có seed, tick, sự kiện, id
  data/       kiểu dữ liệu nội dung (CharacterDef, SkillDef, ItemDef, QuestDef, DialogueDef...) + kiểm tra
  physics/    controller AABB ↔ lưới tile + collider khối (platformer), raycast
  combat/     sát thương, nguyên tố / phản ứng, poise, hitbox theo frame, buff
  actors/     trạng thái nhân vật (state machine), đội 3 người, AI quái
  stats/      tính chỉ số từ cấp / vũ khí / ấn ký / buff
  inventory/  quest/  dialogue/  progression/  world/ (rương, waypoint, công tắc)
  session/    Session (giao diện), LocalSession, lệnh / sự kiện
  net/        protocol.ts (message + mã hóa nhị phân)

Game (component Pia — hiển thị và nhập liệu)
  player/  enemy/  camera/ (com.pia.cinemachine)  vfx/  audio/  world/ (tilemap, parallax, ánh sáng 2D)
  input/ (com.pia.inputsystem)  net/ (RemoteSession: WebSocket)
UI (Canvas UGUI + TextMeshPro): HUD, menu, túi đồ, nhân vật, quest, bản đồ, đối thoại, lobby
Editor (công cụ trong editor Pia): cửa sổ sửa quest / đối thoại, xem trước hitbox, kiểm tra dữ liệu
```

Quy tắc:
- `Sim/` không biết đến GameObject; `Game/` đọc trạng thái `Sim` mỗi frame để vẽ và gửi input vào Session.
- `Sim/` viết trong **tập con mà pia2cpp hỗ trợ** (class, mảng, Map, không dùng tính năng JS động) để bản Nintendo
  3DS biên dịch được sang C++.
- Bước mô phỏng cố định (60 Hz trên client, tick server 20–30 Hz với bước con), không dùng `Math.random` trong Sim
  (dùng RNG có seed).

### 6.2 Dữ liệu nội dung
JSON trong `Assets/Data/` (mỗi loại một thư mục, id dạng chuỗi `item.sword.oak_blade`), có kiểm tra khi load và test
Node. Dashboard của backend sẽ sửa **cùng định dạng** (backend gửi phiên bản nội dung cho client khi đăng nhập).
```
Data/characters/*.json   Data/skills/*.json     Data/enemies/*.json   Data/items/*.json
Data/quests/*.json       Data/dialogues/*.json  Data/loot/*.json      Data/regions/*.json
Data/combat/reactions.json  Data/progression/*.json
```

### 6.3 Lưu dữ liệu
- Offline: `PlayerPrefs` / file (desktop) — một `SaveData` JSON có version.
- Online: backend giữ bản chính; client giữ bộ nhớ đệm.

### 6.4 Cấu trúc thư mục
```
ActionPlatformerPia/
  Assets/
    Scripts/Sim/ Scripts/Game/ Scripts/UI/ Scripts/Editor/
    Data/  Art/ (sprite, tile, VFX từ prototype)  Audio/  Prefabs/  Scenes/  Animations/
  Docs/            tài liệu thiết kế, giao thức
  Tests~/          test Node cho Sim (chạy không cần engine)
  DevServer~/      server realtime tham chiếu (Node, dùng Sim) — khuôn mẫu cho backend (phase 5)
```

## 7. Hợp đồng với backend (sơ bộ)

REST (HTTPS cho web / desktop / mobile; 3DS không có TLS → cần cổng HTTP riêng hoặc proxy):
```
POST /auth/register | /auth/login | /auth/refresh       → token
GET  /content/version | /content/bundle                  → dữ liệu nội dung (như Data/)
GET  /player/me                                          → hồ sơ, đội, túi đồ, quest, cấp
POST /player/commands                                    → lệnh ngoài trận (trang bị, nâng cấp, mua...)
POST /coop/rooms | /coop/rooms/:code/join | /coop/matchmake → vé vào phòng + địa chỉ realtime
```
Realtime: `ws(s)://<host>/room?ticket=...` — các message trong `Sim/net/protocol.ts` (Join, Input, HitClaim,
Command, Snapshot, Event, Leave...). Tài liệu chi tiết viết ở phase 5 (`Docs/Protocol.md`).

## 8. Asset và license
Dùng asset của prototype `D:\sanbox\2D-Action-platformer\Assets` (Knight, Red Hood, Rogue, Heroes99, Skeleton,
Slime, oak woods, Jungle, FXpack13, Lightling, âm thanh). Trước khi phát hành phải kiểm tra license từng gói (có gói
kèm file license, ví dụ `Lightling/Frostwindz Asset License Agreement.docx`; oak woods là gói trả phí trên itch) và
ghi lại trong `Docs/Credits.md`. Phase 3 dùng thêm các gói trong `E:\asset` (qua `Tools~/import-packs.mjs`): Battle
maid (Pip), Portraits_v1 (chân dung), "Fantasy Minimal Pixel Art GUI" của eta (khung UI, dùng thương mại miễn phí),
âm thanh UI từ RPG_Essentials_Free — cũng phải kiểm tra license từng gói. Thiếu art cho boss, UI, chân dung → dùng placeholder và ghi vào danh sách
cần đặt vẽ.

Phase 4: vùng 2 (Drowned Jungle) dùng gói **"Fantasy Swamp Forest" bản free của The Flavare** (`Assets/Art/Tilesets/Swamp`,
`Assets/Art/Backgrounds/Swamp`, chép nguyên bằng `Tools~/import-swamp.mjs`). License bản free: dùng được cho game
thương mại, **không được sửa asset**, không bán lại / phân phối lại, nên ghi credit → chỉ cắt sprite qua `.meta`, không
chỉnh ảnh; credit "The Flavare" trong màn credits. Art của thùng / cổng / bệ nhấn / cần gạt / waypoint / cỏ / Lumen
Seed (`Tools~/gen-world-art.mjs`), âm thanh nước / thùng / cổng / cần gạt / waypoint (`Tools~/gen-sfx.mjs`) và các hiệu
ứng thế giới (shader `Lumera/World Fx`: vẽ toàn bộ bằng shader, không dùng sprite) là do dự án tự tạo. Từ phase 4,
hiệu ứng skill / VFX mới đều tự tạo art bằng script hoặc vẽ hoàn toàn bằng shader.

Vùng 3 (Veil Bastion, `Tools~/import-bastion.mjs`): tile pháo đài từ **"Legacy Dungeon" (v0.2) của Anokolisa**
(miễn phí, dùng thương mại, **được sửa**, credit không bắt buộc nhưng ghi "Anokolisa" trong credits) — đã sửa: làm trong
suốt nền sau cửa sổ gothic + tô kính ánh trăng, dời gờ đá lên đỉnh ô cho bục một chiều. Boss Veil Sentinel từ
**"FREE Samurai 2D Pixel Art" (v1.2)** (dùng trong game thương mại, được sửa, không phân phối lại dưới dạng asset; credit
tùy chọn) — thêm dải Death tự vẽ từ khung Hurt. Ba lớp nền pháo đài trong sương tím, lưỡi trăng của boss (sprite tự vẽ
+ shader Skill Glow) và nhạc `Bastion.wav` (`Tools~/gen-music-bastion.mjs`) là do dự án tự tạo.

## 9. Kế hoạch theo phase

Mỗi phase kết thúc bằng một bản build chạy được + test; lỗi / thiếu sót của PiaEngine phát hiện được sửa ngay trong
engine (đây cũng là mục tiêu "thử sức engine").

| Phase | Nội dung | Xong khi | Phần engine bị thử |
|---|---|---|---|
| **0. Nền móng** | Cấu trúc thư mục, quy ước code, kiểu dữ liệu nội dung + loader, khung `Sim` (tick, RNG, sự kiện), `LocalSession`, import art của prototype (sprite sheet, animation), scene test, input actions | build web mở được scene test, test Node của Sim chạy | import sprite sheet, Animator Controller, inputsystem, build web / desktop |
| **1. Đi cảnh + đánh** | Controller platformer (chạy, nhảy, lướt, bám mép, tường), state machine nhân vật, combo + hitbox, sát thương, 2 quái (Slime, Skeleton) có AI, camera, HUD máu, màn chơi tilemap đầu tiên | chơi 1 màn hoàn chỉnh với 1 nhân vật | tilemap + collider, animation sự kiện, cinemachine, particle / VFX, tween, audio |
| **2. Đội + nguyên tố** | Đội 3 người + đổi người, intro / outro, skill / tuyệt kỹ / năng lượng, nguyên tố + phản ứng, né hoàn hảo, poise, boss đầu tiên | trận boss dùng đủ cơ chế | ánh sáng 2D (URP 2D), post-processing, shader sprite, hiệu năng nhiều hiệu ứng |
| **3. Hệ thống RPG** | Túi đồ, trang bị, chỉ số, cấp / đột phá, đối thoại, quest, NPC, cửa hàng, save offline, các màn hình menu | hoàn thành chuỗi quest mở đầu offline | UI UGUI + TextMeshPro, layout, điều hướng tay cầm, PlayerPrefs, công cụ editor (IMGUI) |
| **4. Thế giới** | Vùng 1–2 đầy đủ, waypoint, rương, câu đố, hái lượm, bản đồ, nhạc / âm thanh theo vùng, hoàn thiện VFX | đi hết 2 vùng + quest chính chương 1 | scene lớn, nhiều scene (additive), streaming, tối ưu |
| **5. Online** | `Sim/net/protocol.ts`, `RemoteSession`, dự đoán / nội suy, server realtime tham chiếu (`DevServer~`, Node + Sim) làm khuôn cho backend, co-op 2–4 người, lobby tạm | 2–4 người đánh boss cùng nhau qua mạng | WebSocket trên mọi nền tảng, đồng bộ, hiệu năng mạng |
| **6. Backend** | (dự án riêng) auth, lưu trữ, nội dung từ server, phòng co-op chạy Sim, dashboard | đăng nhập + co-op thật qua backend | fetch / WebSocket thật, bảo mật |
| **7. Nền tảng** | Mobile (điều khiển cảm ứng, UI co giãn), desktop (Electron / Tauri), 3DS (pia2cpp, giới hạn bộ nhớ), Playable Ad (màn demo 30–60 s) | build chạy trên từng nền tảng | com.pia.mobile, com.pia.desktop, com.pia.3ds, playable |
| **8. Nội dung + hoàn thiện** | Thêm nhân vật / vùng / quest, cân bằng, hướng dẫn, bản địa hóa (vi / en), phát hành | bản phát hành | toàn bộ |

**Tiến độ**: phase 0–7 đã xong. Điều kiện "xong" được kiểm tra bằng test Node: `playthrough.test.ts` (phase 1),
`boss.test.ts` (phase 2), `rpg.test.ts` chuỗi quest mở đầu + `canopy.test.ts` leo giếng tới Canopy Rest (phase 3),
`chapter1.test.ts` (phase 4: một bot đi hết vùng 2 Drowned Jungle bằng input thật — bơi, leo dây leo, câu đố thùng + bệ
nhấn, cần gạt, boss Mire Matriarch, rương — rồi dịch chuyển bằng waypoint về nói chuyện với Maren → `chapter1Done`);
`coop.test.ts` (phase 5: 3 bot đánh thắng Hollow Warden qua mạng giả lập 40–55 ms, dự đoán khớp server); bản build web
chạy được tới hết phase 5 (9 MB, gồm nhạc vùng 2 dạng WAV 2 MB), co-op qua `DevServer~` đã thử với hai trình duyệt
(giao thức: Docs/Protocol.md). Phase 6: backend là dự án riêng `../LumeraBackend` (Node + TS, SQLite, dashboard React; Sim
chung qua import), kiểm tra bằng `npm test` của nó (hai tài khoản chơi chung một phòng qua WebSocket thật, tiến độ ghi
vào DB) và bản build web (đăng nhập + co-op qua backend với hai trình duyệt) — phía game: Docs/Backend.md.
Phase 7: điều khiển cảm ứng xong (ui/TouchControls: stick gốc động + nút kiểu tay cầm dựng lúc chạy, là
OnScreenStick / OnScreenButton của com.pia.inputsystem lái một Gamepad ảo nên action map Player / UI dùng nguyên —
trong menu stick điều hướng, JUMP = Submit, DASH = Cancel, MENU mở / đóng; nằm trong Screen.safeArea; hiện trên máy
cảm ứng, `?touch=1` / `?touch=0` để ép), kiểm tra trên build web bằng chạm giả lập hai ngón trong Chrome headless.
Desktop xong: `node ../PiaEngine/scripts/pia.mjs build . --target desktop` → `Build/desktop/Lumera-windows-x64/Lumera.exe`
(Electron, ~370 MB; tên / icon `Assets/Art/Icon/LumeraIcon.png` trong `build.targets.desktop` của pia.project.json),
menu ▸ System có thêm Quit game (lưu rồi `Application.quit()`), Alt+Enter = toàn màn hình (com.pia.desktop).
Chạy thử tự động: `Lumera.exe --user-data-dir=<thư mục tạm> --remote-debugging-port=9333
--disable-backgrounding-occluded-windows --disable-renderer-backgrounding` rồi nối puppeteer (cửa sổ bị che thì Chromium
coi là ẩn và dừng khung hình nếu thiếu hai cờ cuối).
Android xong: `--target android` → `Build/android/Lumera.apk` (7 MB, landscape, giữ màn hình sáng, immersive, icon chung),
đã chạy trên emulator API 35 (AVD tạm ở E:, `ANDROID_USER_HOME` / `ANDROID_AVD_HOME`): tiêu đề → New Game → điều khiển cảm ứng tự bật. iOS chưa build (cần máy Mac).
3DS xong: `--target 3ds` → `.3dsx` (mọi script qua pia2cpp, 60 fps trong Citra; chi tiết ở Docs/Architecture.md §6).
Playable Ad xong: `--target playable` (target mặc định) → `Build/playable/ActionPlatformerPia/*_Preview.html` (một file
HTML, ~7.6 MB: vượt giới hạn 5 MB của AppLovin, chấp nhận vì bản này chỉ để thử); màn demo 45 s ở Docs/Architecture.md §7.
Phase 8 (đang làm): game feel + Settings, combat sâu hơn (đỡ / phản đòn, đòn tụ lực, kết liễu), nâng cấp nhân vật (talent, nâng cấp vũ khí), **vùng 3 Pháo Đài Sương** (§3.6, `chapter2.test.ts`), gợi ý hướng dẫn (§3.7), nhân vật Aero + đổi đội hình (§3.8), bản địa hóa English / Tiếng Việt (§3.9).

## 10. Rủi ro và câu hỏi còn mở
- **Ngôn ngữ backend**: Node + TypeScript để dùng chung `Sim` (khuyến nghị); ngôn ngữ khác = viết `Sim` hai lần.
- **3DS + mạng**: không có TLS → backend cần một cổng `http://` / `ws://` (hoặc proxy trong LAN) cho máy 3DS.
- **Asset**: license của từng gói; thiếu art cho boss / chân dung (vùng 3 đã có).
- **Kiếm tiền**: gacha, cửa hàng, quảng cáo — chưa quyết định (ảnh hưởng thiết kế kinh tế và backend).
- **Phạm vi**: "game hoàn chỉnh" là khối lượng lớn; mỗi phase phải ra bản chơi được để cắt bớt khi cần.

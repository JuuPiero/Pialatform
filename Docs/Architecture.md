# Lumera — Kiến trúc code

Tài liệu này là **luật** của codebase. Mục tiêu: logic game sạch, test được không cần engine, dùng chung với
backend (co-op server-authoritative), và tránh các lỗi thiết kế của prototype Unity cũ.

## 1. Nguyên tắc (theo cách các game thực tế làm)

Code thiết kế mới hoàn toàn, chỉ dùng lại **art** của prototype.

| Nguyên tắc | Game tham chiếu | Ở Lumera |
|---|---|---|
| Luật chơi tách khỏi hiển thị, mô phỏng bước cố định | game hành động có netcode (fighting game, co-op server-authoritative) | toàn bộ luật chơi ở `Sim/` (TS thuần, 60 Hz); component Pia chỉ **hiển thị** và **đọc input** |
| Controller platformer viết tay, không rigidbody | Celeste, Hollow Knight | AABB ↔ lưới tile; coyote time, jump buffer, nhảy biến thiên, rơi nhanh, ledge grab, wall jump — số trong dữ liệu |
| Frame data cho mọi đòn | fighting game, Genshin / Wuthering Waves (hitstop, poise) | `MoveDef`: tổng frame, hitbox theo khoảng tick, hitstop, hitstun, poise, cửa sổ cancel; animation chỉ **tua theo** Sim |
| Dữ liệu thiết kế tách khỏi trạng thái | data-driven RPG (bảng nội dung do dashboard sửa) | **định nghĩa** = JSON bất biến trong `Data/`; **trạng thái** = object trong `Sim` (save / snapshot riêng) |
| Client gửi input, server quyết định | co-op online | input là bit nút giữ mỗi tick; server trả snapshot + sự kiện |
| Không singleton ẩn | — | phụ thuộc truyền qua constructor; một gốc duy nhất `GameRoot` lắp ráp |

## 2. Các lớp và chiều phụ thuộc

```
            ┌────────────── Data/ (JSON nội dung, bất biến) ──────────────┐
            ▼                                                             ▼
Sim/  (TS thuần, KHÔNG import @pia/core hay package nào)          backend (Node) dùng lại Sim/
  core/      math, rng có seed, sự kiện
  content/   kiểu dữ liệu nội dung + ContentDB (load + kiểm tra)
  world/     lưới tile, va chạm AABB, World (tick), màn chơi
  actors/    Actor, PlayerActor (state machine), EnemyActor + brains.ts (Slime, Skeleton, Boss theo `phases` trong dữ liệu),
             Party (đội 3 người: chỉ người trên sân nằm trong `world.actors`, đổi người = `world.replaceActor`;
             hồi đổi, tự đổi khi gục, Cộng Hưởng → outro + intro), Projectile (đạn / vùng do đòn thả ra qua
             `MoveDef.spawns`: đánh bằng chỉ số + phe của chủ, xuyên, hút, bám theo)
  combat/    công thức sát thương, giải hitbox (dấu nguyên tố + phản ứng từ `Data/combat/reactions.json`, né hoàn hảo,
             phá giáp, cộng năng lượng / Cộng Hưởng cho đội của người đánh; đỡ đòn / gạt đạn, khiên của quái, phản kích,
             kết liễu — hits.ts; hệ số tùy chọn đọc qua `CombatRules` trong tuning.ts với giá trị mặc định, vì nội dung
             cũ của backend thiếu khóa)
  rpg/       Profile (trạng thái lưu: đội, cấp / đột phá, túi đồ, vũ khí, vàng, quest, biến / cờ, phòng tiếp tục;
             `toJSON` / `fromJSON` có version), PartyRpg (luật: điều kiện / hành động, đối thoại, quest, rương, cửa hàng,
             dùng / trang bị / lên cấp — mọi thay đổi phát sự kiện), Command (lệnh ngoài trận từ UI), stats.ts (chỉ số tính
             lại từ cấp + vũ khí, không lưu chỉ số cuối)
  session/   Session (giao diện, `command(slot, c)` = lệnh ngoài trận) + LocalSession + RemoteSession (co-op: dự đoán đội
             mình, đối chiếu theo snapshot, nội suy người khác — Docs/Protocol.md)
  net/       codec nhị phân + delta, protocol (thông điệp), snapshot (World ⇄ byte, WorldReplica), ServerRoom (phòng
             có thẩm quyền: một đội mỗi người chơi), Lobby (mã phòng, host / join)
            ▲
            │ chỉ đọc trạng thái + gửi input
Game/  (component Pia)
  GameRoot        lắp ráp: nạp ContentDB, tạo Session, bước cố định, tạo / huỷ view
  input/          Input System → InputFrame (bit nút)
  view/           ActorView (sprite + animation tua theo Sim, tự bắn animation event mà thời gian clip đi qua), LevelView (Tilemap), CameraRig (Cinemachine),
                  ParallaxLayer (nền nhiều lớp, theo CinemachineCore.cameraUpdatedEvent),
                  RoomDecor (cỏ / đá rải theo hash của phòng + ô, đạo cụ đặt tay `props` trong JSON phòng);
                  LevelView còn vẽ nước / dây leo / cổng / thùng / bệ nhấn (`sync` mỗi frame) và lớp sáng mặt nước
                  (shader `Lumera/Water Sheen`, một quad mỗi dải nước ngang, tính theo toạ độ thế giới nên liền mạch)
  world/          RegionDirector (mỗi vùng = một scene additive `Scenes/Regions/<Vùng>.scene.json`: nền parallax, ánh sáng,
                  Volume, bào tử / phấn hoa; vào phòng của vùng khác → nạp scene mới rồi gỡ scene cũ, đổi nhạc vùng).
                  Scene chính `Scenes/World.scene.json` giữ camera, Level, Game, HUD, UI
  fx/             ShaderFx (hiệu ứng thế giới vẽ hoàn toàn bằng shader `Lumera/World Fx`: nước bắn, cột sáng waypoint,
                  sóng chấn động cổng, lấp lánh nhặt đồ), AmbientMotes (quad shader `Lumera/Ambient Motes` phủ khung
                  nhìn: đom đóm / phấn hoa theo độ sâu parallax), FxDirector (sự kiện Sim → tia lửa, bụi, rung camera, số sát thương DamageNumber, bóng mờ khi lướt Afterimages,
                  hiệu ứng phản ứng / né hoàn hảo / phá giáp / đổi pha boss), VfxPool + OneShotVfx (hiệu ứng sprite một lần, có pool)
  audio/          AudioDirector (sự kiện Sim → âm thanh theo bảng cue: khoá cụ thể → chung, pool AudioSource), nhạc nền,
                  FootstepSounds (animation event `onFootstep` → cue tiếng bước, nhỏ dần theo khoảng cách tới camera)
  ui/             Hud (thanh máu + vệt trễ, tên phòng, "Path Cleared"; GameRoot đẩy trạng thái vào `present`),
                  PartyHud / PartySlot (đội: máu, năng lượng, hồi skill, thanh Cộng Hưởng), BossBar (máu boss theo màu dấu,
                  vạch chuyển pha), AuraMarkers (biểu tượng nguyên tố trên đầu mục tiêu có dấu — ở view/),
                  ScreenFader (mờ đen bằng com.pia.tween khi chết / hồi sinh / rơi khỏi màn)
  RpgPresenter    các màn hình RPG: dừng Sim offline khi một màn chặn (menu / thoại / cửa hàng), view NPC / rương /
                  mảnh (view/ObjectView), tự lưu khi nghỉ / quest / rương / lên cấp; UI gửi `Command`, đọc Profile + sự kiện
  ui/ (phase 3)   DialogueBox (chữ chạy, chân dung, lựa chọn), menu/GameMenu (tab Party / Bag / Quests / Map / System;
                  MapPanel = bản đồ vùng vẽ vào Texture2D 1 px / ô từ các phòng đã ghé, vị trí phòng = `RoomDef.map`
                  do `Tools~/layout-map.mjs` tính; chọn waypoint đã kích hoạt để dịch chuyển),
                  ShopScreen, QuestTracker, Toasts, TitleScreen (Continue khi có save), widgets.ts (TemplateList,
                  TabStrip, RailTabs, chọn / điều hướng), rpgText.ts (định dạng chữ), RpgArt (icon / chân dung / sprite giao
                  diện `ui.*` theo khoá), SkillHud (nút Skill / Ultimate tròn); art giao diện do `Tools~/gen-ui-art.mjs` sinh
  ui/TouchControls (phase 7)  stick + nút cảm ứng trên Canvas riêng (dựng lúc chạy, chỉ trên máy cảm ứng / `?touch=1`):
                  OnScreenStick / OnScreenButton của com.pia.inputsystem → Gamepad ảo, nên input không đổi gì;
                  GameRoot gọi `present(đang chơi, cỡ đội)` mỗi frame (ẩn ở màn hình tiêu đề), lề theo Screen.safeArea
  input/UiInputSource  action map "UI" (Menu, Cancel, Submit, đổi tab); điều hướng UGUI qua InputSystemUIInputModule
  save/SaveStore  một ô lưu trong PlayerPrefs (`lumera.save.0` = Profile JSON)
  net/WebSocketLink  NetLink trên WebSocket trình duyệt; TitleScreen ▸ Co-op (Host / Join theo mã), view/PlayerTags (P1..P4)
  net/BackendClient  REST của LumeraBackend (phase 6): tài khoản, nội dung từ server, lưu trên mây, vé vào phòng co-op
                     (Docs/Backend.md); TitleScreen ▸ nút tài khoản (Sign In / Create Account / Sign Out)
DevServer~/  server co-op tham chiếu (Node + `ws` + Lobby, `node DevServer~/run.mjs`)
Editor/  (script editor, không vào bản build)
  LumeraContentWindow  menu Lumera ▸ Content: kiểm tra Data/, nói chuyện thử với NPC trong session sandbox, xem / xoá save
```

Luật:
1. `Sim/**` không import gì ngoài `Sim/**` (test `Tests~/layering.test.ts` kiểm tra).
2. `Game/**` không chứa luật chơi: không tính sát thương, không quyết định va chạm, không đổi trạng thái actor.
   Nó chỉ đọc `world.actors`, `world.events` và gửi `InputFrame` vào `Session`.
3. Sim **xác định** (deterministic): bước cố định `SIM_DT = 1/60`, không `Math.random` / `Date.now` (dùng `Rng`),
   không phụ thuộc thứ tự duyệt `Map` ngoài thứ tự chèn.
4. Đơn vị đo trong Sim: **tile = 1 đơn vị**, thời gian tính bằng **tick** (frame 60 Hz) cho mọi thứ của combat
   (startup / active / recovery, hitstop), giây cho vật lý (tốc độ đơn vị/giây).
5. Dữ liệu nội dung là JSON thuần (`kind` + `id`), có kiểm tra khi nạp; code không chứa số cân bằng (máu, sát
   thương, tốc độ...) — tất cả ở `Assets/Data/`.
6. Trạng thái và định nghĩa tách biệt: `PlayerActor` giữ tham chiếu `CharacterDef` (chỉ đọc) + trạng thái của nó.
7. Giao tiếp Sim → hiển thị **chỉ qua sự kiện** (`SimEvent`: trúng đòn, chết, nhảy, chạm đất, lướt...) và trạng
   thái đọc được; Sim không gọi callback vào Game.
8. Tập con TypeScript mà pia2cpp hỗ trợ (để có thể lên 3DS): class, mảng, `Map`, không `any` động, không union
   kiểu object (sự kiện là một class có trường `type`).

## 3. Luồng một frame

```
Game.update (mỗi frame hiển thị)
  input/PlayerInputSource  → InputFrame (bit nút giữ)
  session.pushInput(local, frame)
  accumulator += dt;  while (acc >= SIM_DT) session.step()      ← World.tick: actors → combat → dọn dẹp
  events = session.drainEvents()  → Fx / HUD / camera rung / âm thanh
  view.sync(actor)  (vị trí, lật, animation = clip + thời gian chuẩn hoá do Sim quyết định)
```

Co-op (phase 5): `RemoteSession` cài cùng giao diện — gửi input lên server, nhận snapshot + sự kiện; Game/ chỉ chọn
session (Docs/Protocol.md).

## 4. Quy ước

- File: `PascalCase.ts` cho class chính của file (component Pia bắt buộc), `camelCase.ts` cho module hàm.
- Comment / tên trong code: tiếng Anh. Tài liệu cho người: tiếng Việt.
- Không export component trừu tượng (mọi component export đều vào menu Add Component).
- Mọi số tinh chỉnh nằm trong `Data/`; field `@field` trên component chỉ dành cho **tham chiếu asset** và tham số
  hiển thị (màu, độ mượt camera...).
- Test: `Tests~/*.test.ts` chạy bằng Node (`node Tools~/test.mjs`), Sim test không cần editor.
  `playthrough.test.ts`: một bot dẫn đội khởi đầu đi màn Oakwood từ đầu tới đấu trường boss bằng Sim thật (đổi bố cục
  làm màn không qua được → test hỏng). `party.test.ts`: các cơ chế phase 2 từng cái một. `boss.test.ts`: một bot đánh
  Hollow Warden với cả đội và phải thắng, có đổi người, skill, tuyệt kỹ, phản ứng, né hoàn hảo, phá giáp (điều kiện
  "xong" của phase 2). `rpg.test.ts`: hệ thống RPG + chuỗi quest mở đầu từ đầu tới cuối (điều kiện "xong" của phase 3).
  `canopy.test.ts`: một bot leo giếng của Mossy Hollow bằng nhảy tường tới Canopy Rest (rương của quest.shard).
  `chapter1.test.ts`: bot đi hết vùng 2 và kết thúc chương 1 (điều kiện "xong" của phase 4).
  `coop.test.ts`: lobby, dự đoán, 3 bot đánh boss qua mạng giả lập (điều kiện "xong" của phase 5).
- UI không đổi Profile trực tiếp: mọi thao tác là một `Command` gửi qua `Session.command` (offline áp dụng ngay, online
  sẽ gửi lên server); màn hình vẽ lại khi có sự kiện đổi hồ sơ.

## 5. Công cụ

- `Tools~/import-prototype.mjs` — chép art từ prototype Unity, sinh `.meta` (sprite sheet, pivot ở chân) và clip
  `.anim.json` theo bảng khai báo trong file (kể cả animation event: bảng `CLIP_EVENTS`). Chạy lại an toàn (GUID cố định theo đường dẫn).
- `Tools~/test.mjs` — bundle + chạy mọi `Tests~/*.test.ts`.
- `Tools~/sync-content.mjs` — ghi danh sách mọi JSON trong `Assets/Data` vào `GameRoot.content` của scene.
- `Tools~/layout-map.mjs` — đặt các phòng của mỗi vùng lên bản đồ theo cặp lối ra (ghi `map` vào JSON phòng).
- `Tools~/import-swamp.mjs` (art vùng 2, chỉ cắt qua `.meta`), `gen-world-art.mjs` (art đạo cụ thế giới),
  `gen-sfx.mjs` (âm thanh thế giới), `gen-music.mjs` (nhạc vùng 2), `make-world-prefabs.mjs` (prefab waypoint / cần gạt / cỏ / hạt).
- `Tools~/import-audio.mjs` — chép âm thanh của prototype, đổi nhạc WAV → MP3 (ffmpeg), tự tổng hợp các âm thanh tạm còn thiếu (nhảy, chạm đất, lướt, va chạm, chuông...).
- `Tools~/import-packs.mjs` — art / âm thanh từ các gói trong `E:\asset` (Pip, chân dung, bộ UI "Fantasy Minimal Pixel
  Art GUI", âm thanh UI chuyển MP3); `import-prototype.mjs` cũng tạo atlas icon vật phẩm và Maren / rương.
- Lumera ▸ Content (Ctrl+Shift+K, IMGUI) — kiểm tra toàn bộ `Assets/Data` như game, báo file Data mà
  `GameRoot.content` thiếu (nút thêm, có Undo), thử đối thoại NPC với luật thật (game mới hoặc bản sao save), xem / xoá save.
- `PlayerInputSource.replay` — input kịch bản cho chạy thử tự động (`<nút>:<frame>;...`, nút L R U D J A S K I,
  `-` = không bấm). Để trống khi lưu scene.

## 6. Bản Nintendo 3DS

- Build: `node ../PiaEngine/scripts/pia.mjs build . --target 3ds` → `Build/3ds/ActionPlatformerPia.3dsx` (+ `.cia`).
  Toàn bộ script (Sim + Game) được pia2cpp dịch sang C++; chạy 60 fps trong Citra (New 3DS).
- Bản Switch / PS Vita: `--target switch` / `--target vita`, cùng bộ dịch với 3DS.
- Tính năng online (tài khoản, đồng bộ save qua HTTP) không có trên console: code bọc trong
  `!Application.isConsolePlatform` (nhánh này bị loại khi biên dịch cho 3DS / Switch / Vita).
  Điều khiển cảm ứng (`TouchControls`) tắt trên console (dùng nút của máy).
- Tên nút trên màn hình theo từng máy: `ui/glyphs.ts` (Vita: mặt lưng trái / phải = L2 / R2: Switch / Ultimate).
- PS Vita: `AmbientMotes` vẽ mỗi hạt bằng một sprite nhỏ (`Art/Fx/Mote.png`) thay cho shader phủ kín màn hình,
  GPU của máy không đủ sức chạy shader đó trên mọi pixel.
- Shader của game khai báo `Fallback` như Unity cho máy không chạy được chúng (PICA của 3DS không có fragment
  shader): `Character` → `Sprites/Default`, `Skill Glow` → `Sprites/Additive`; các hiệu ứng procedural
  (`World Fx`, `Water Sheen`, `Ambient Motes`) → `Fallback Off` (không vẽ). Shader mới cũng phải có `Fallback`,
  nếu không sprite của nó hiện thành ô trắng trên 3DS.
- Viết code cho cả 3DS: tránh truy cập member qua union nhiều class (`a.def` khi `a` là `A | B`: kiểm tra từng
  class), tránh gán `Map<string, X>` vào `Map<string, unknown>` (C++ không đổi kiểu Map được).
- Chạy thử tự động: build với `--set screenshotFrames=240,900 --set "inputReplay=300-305:A;620-800:Right"
  --set exitAfterFrames=950`, chạy bằng Citra portable (`com.pia.3ds/Tests~/tools/citra-run.ps1`); ảnh ở
  `user/sdmc/pia_<frame>.bmp` của Citra.

## 7. Bản Playable Ad (demo 45 s)

- Build: `node ../PiaEngine/scripts/pia.mjs build .` (target mặc định `playable`, kênh AppLovin) → mở
  `Build/playable/ActionPlatformerPia/ActionPlatformerPia_Preview.html` trực tiếp (`file://`).
- `Game/playable/PlayableDemo` bật khi `Playable.isPlayable` (trong bản playable) hoặc có `?demo=1` trên URL. Khi đó
  `GameRoot` bỏ màn tiêu đề, không nối backend, không autosave, ẩn quest tracker, bật điều khiển cảm ứng và vào thẳng
  phòng `oakwood.hollow` với cả 3 nhân vật (`rules.startParty`).
- Màn demo: đồng hồ 45 s (chặn mỗi frame ở 0.1 s để máy giật không ăn mất thời gian chơi), dòng hướng dẫn mờ dần sau 4 s,
  nút PLAY FREE nhấp nháy (`Playable.openStore()`, ẩn nếu mạng quảng cáo yêu cầu `hideCtaButton`). Hết giờ hoặc diệt hết
  quái thì báo `Playable.gameEnd()` và hiện end card (logo = trường `playableLogo` của GameRoot, PLAY FREE, Replay =
  `Playable.gameRetry()` + chơi lại từ đầu).
- Store URL chưa đặt (game chưa lên store): bản Preview báo lỗi "No store URL" khi bấm PLAY FREE — đặt ở Build Settings ▸
  Playable Ads khi có.
- Kiểm tra: driver headless Chrome của engine (`scripts/e2e/editor.mjs` với file Preview), `globalThis.__lumeraRoot._demo`
  cho biết thời gian / trạng thái end card.

## 8. Cảm giác game + Settings

- Hiệu ứng đánh (Game/fx): `FxDirector` đọc event của Sim — vệt chém theo cửa sổ hitbox của mỗi đòn (màu nguyên tố),
  chớp va chạm, linh hồn khi quái chết, vòng nova khi ult (đều là các `_Mode` của shader `Lumera/World Fx`, vẽ bởi
  `ShaderFx`), squash & stretch + rung khi trúng đòn trong hitstop (`ActorView.punch` / `hitShake`), flash màn hình
  (`ScreenFlash`) và rung tay cầm (`Haptics`, không có trên 3DS). Chỉ là trình bày: Sim không đổi.
- Settings (`save/GameSettings` + `ui/SettingsScreen`, dựng lúc chạy): âm lượng nhạc / SFX, rung màn hình, flash, rung
  tay cầm, số sát thương. Lưu ở PlayerPrefs `lumera.settings.<key>`; `GameRoot.applySettings` đẩy giá trị vào
  AudioDirector / CameraRig / FxDirector / Haptics mỗi khi `GameSettings.version` đổi. Mở từ màn tiêu đề và
  menu ▸ System; trái / phải đổi giá trị, chạm vào dòng để xoay vòng.

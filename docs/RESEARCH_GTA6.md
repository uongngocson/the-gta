# Nghiên cứu GTA VI — kiến trúc gameplay, đồ hoạ, điều khiển, camera

> Ngày 29/11/2026. Phạm vi theo yêu cầu: **chỉ** cách làm (kiến trúc gameplay, đồ hoạ, thao tác, camera). Cốt truyện và
> thoại để các chương sau. Nguồn là bài phân tích công khai (Digital Foundry qua báo chí, phỏng vấn Rockstar, hướng dẫn
> người chơi). Rockstar chưa công bố tài liệu kỹ thuật chính thức, nên mỗi mục ghi rõ mức tin cậy.
> Mục đích là học **thể loại** (game hành động thế giới mở góc thứ ba). Game của chúng ta là nội dung gốc, bối cảnh
> Việt Nam, không dùng tên, nhân vật, hình ảnh hay âm thanh của GTA.

## 1. Những gì đã biết và bài học cho dự án

| Chủ đề | Thông tin công khai (tin cậy) | Áp dụng cho game web của chúng ta |
|---|---|---|
| Ánh sáng | Digital Foundry: GI ray-traced (RTGI) + phản xạ ray-traced kết hợp SSR; ánh sáng là phần nâng cấp lớn nhất; trailer chạy ~30 FPS trên PS5 (cao) | Web chưa có ray tracing phổ thông. Thay bằng: **Atmosphere vật lý** của Babylon 9 (bầu trời tán xạ, phối cảnh không khí), **skylight** cho hẻm khuất nắng, AO nướng sẵn (atlas SVF, AO theo đỉnh ở khu chi tiết), CSM. Lộ trình: SSR/SSAO ở tier cực cao, IBL theo giờ, sau đó GI probe |
| Không khí | Độ ẩm, sương mờ, ánh đèn neon "loang", bóng đổ mạnh (bài phân tích trailer) | Aerial perspective của Atmosphere tạo mù xa; bloom nhẹ; tone-map Khronos Neutral; màu theo giờ (vàng chiều, xanh giờ lam). **Đã làm** |
| Đám đông | NPC không trùng quần áo/ngoại hình (tin cậy trung bình); hơn 600.000 animation NPC so với 55.000 ở GTA V (roundup báo chí, chưa chính thức) | Thư viện 200 model người + retarget dùng chung theo **họ rig** + VAT/impostor cho đám đông xa (plan mục C.2) |
| Animation | Rockstar (Rob Nelson): hệ thống **retarget animation động** cho NPC khác chiều cao khi đánh nhau, ngồi xe, tương tác. Mocap + vật lý trộn vào animation. Euphoria (phản ứng vật lý) có trong RAGE từ GTA IV | Đã làm **retarget offline** Mixamo → Biped cho #80 theo hướng xương. Lộ trình: retarget runtime theo tỉ lệ xương (dùng chung cho 200 model), IK bàn chân, ragdoll Havok cho ngã/va chạm |
| Camera | Góc thứ ba là chính; chế độ cinematic (bấm cần phải); nhìn cận vai khi ngắm; theo báo cáo **không có góc thứ nhất lúc ra mắt** | Camera vai phải với lò xo tới hạn, đổi vai (V), FOV động khi chạy, tự về sau lưng, va chạm hình cầu kéo vào nhanh/nhả chậm. **Đã làm**. Cinematic camera: chương sau |
| Điều khiển | Aim-assist nhẹ thay vì khoá cứng; nấp, cúi, nằm, vật lộn cận chiến (từ leak — **chưa xác minh**) | Lớp input ngữ nghĩa (bàn phím/chuột/tay cầm cùng một tập hành động) đã có; thêm hành động chiến đấu ở chương có combat |
| Hiệu năng | Open world lớn + RTGI khó đạt 60 FPS trên console (DF) | Nguyên tắc: **ngân sách đo được**, tier tự động, độ phân giải động, stream theo SSE. Đo thật trên RX 570 (mục 3) |

## 2. Nguyên tắc thiết kế camera và điều khiển (áp dụng ngay)

Tổng hợp từ "50 Camera Mistakes" (John Nesky, GDC) và Unreal "Six ingredients for a dynamic third person camera":
1. **Không bao giờ để nhân vật bị che**: quét hình cầu dọc tay đòn. Kéo vào ngay lập tức, nhả ra chậm (`packages/camera/src/thirdPerson.ts`).
2. **Pivot lọc dọc mạnh hơn ngang**: bỏ nhấp nhô bước chân khỏi camera.
3. **Đừng giành quyền người chơi**: tự quay về sau lưng chỉ khi người chơi không chạm chuột ≥ 1,6 s và đang di chuyển.
4. **Cảm giác tốc độ** bằng FOV + khoảng cách camera, không bằng rung mạnh.
5. **Nhân vật có trọng lượng**: tăng/giảm tốc có quán tính, xoay thân giới hạn tốc độ góc, nghiêng người vào cua, tốc độ phát animation khớp tốc độ thật để không trượt chân (`packages/character/src/{controller,animation}.ts`).
6. Lộ trình: "whisker" dò vật cản phía trước để camera né trước khi bị che; camera cinematic; look-at cho đầu nhân vật hướng về điểm đáng chú ý.

## 3. Đo trên máy thật

Máy QA: Chrome headless, RX 570 (gcn-4), 1600×900. Kịch bản đo: `tools/qa/perf.mjs`.

| Cấu hình | FPS spawn | FPS trong hẻm | Draw | Tam giác |
|---|---|---|---|---|
| WebGL2 · trung bình | 110 | 107 | 738 | 1,41 M |
| WebGL2 · cao | 89 | 90 | 982 | 1,83 M |
| WebGL2 · cực cao | 35 | 34 | 1.695–2.130 | 3,2–3,6 M |
| WebGPU · cao (cùng cảnh) | 38–47 | 37–45 | ~950 | 1,8 M |

**Kết luận đo**:
- WebGPU hiện đang bị nghẽn CPU: GPU chỉ mất 6–12 ms nhưng một frame tốn 17–26 ms, do mỗi lượt vẽ tốn nhiều CPU khi chưa dùng render bundle.
- Vì vậy chế độ "Tự động" tạm chọn WebGL2 (`packages/engine/src/createEngine.ts`, hằng `AUTO_BACKEND`). WebGPU vẫn chọn được trong Cài đặt.
- Sẽ đổi sang WebGPU khi bật snapshot rendering cho tile tĩnh và số đo vượt WebGL2.

## Nguồn
- [Creative Bloq — GTA VI trailer](https://www.creativebloq.com/news/the-new-gta-vi-trailer-looks-too-good-to-be-real-but-graphics-arent-its-biggest-achievement)
- [Windows Central — GTA 6 trailer analysis](https://www.windowscentral.com/gaming/gta-6-trailer-1-analysis)
- [Softonic — Digital Foundry: graphics benchmark](https://en.softonic.com/articles/gta-6s-new-trailer-digital-foundry-says-its-a-graphics-benchmark)
- [PureXbox — DF: 30fps on console](https://www.purexbox.com/news/2025/05/gta-6-tech-is-seriously-impressive-but-its-looking-like-a-30fps-game-on-console)
- [KitGuru — ray tracing on base consoles](https://www.kitguru.net/gaming/matthew-wilson/gta-6-includes-advanced-ray-tracing-even-on-base-consoles/)
- [Tech4Gamers — hybrid ray tracing](https://tech4gamers.com/gta-6-hybrid-ray-tracing)
- [80.lv — tech & systems Rockstar built for GTA 6](https://80.lv/articles/behind-the-incredible-new-tech-and-systems-rockstar-built-to-make-gta-6-feel-alive/)
- [Yahoo Tech — physics in GTA VI](https://tech.yahoo.com/gaming/articles/grand-theft-auto-vi-pushes-030335663.html)
- [GTABase — previews roundup](https://www.gtabase.com/articles/gta-6/gta-6-previews-recap-all-new-gameplay-features-revealed)
- [Nerdschalk — cinematic camera](https://nerdschalk.com/cinematic-camera-grand-theft-auto-vi)
- [Wccftech — Rockstar Euphoria](https://wccftech.com/rockstar-euphoria-evolved-rdr2/)
- [Unreal — Six ingredients for a dynamic third person camera](https://www.unrealengine.com/tech-blog/six-ingredients-for-a-dynamic-third-person-camera)
- [GDC Vault — 50 Camera Mistakes](https://gdcvault.com/play/1020460/50-Camera)
- [Babylon.js 9.0 announcement](https://blogs.windows.com/windowsdeveloper/2026/03/26/announcing-babylon-js-9-0)

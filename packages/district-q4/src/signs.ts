/**
 * Atlas bảng hiệu (một texture, một draw call cho mọi bảng hiệu của khu): chữ tiếng Việt vẽ bằng Canvas 2D,
 * dùng làm cả albedo lẫn emissive (đèn bảng hiệu ban đêm). Ô 512 × 128, lưới 4 × 12.
 * Tên quán/số điện thoại là hư cấu.
 */
import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';
import { Rng } from '@vn/shared';
import type { Shop } from './layout';

export interface SignRect { u0: number; v0: number; u1: number; v1: number }
export interface SignAtlas { texture: DynamicTexture; shop(kind: Shop, variant: number): SignRect; alley: SignRect; plate(n: number): SignRect }

const COLS = 4, ROWS = 12, W = 2048, H = 1536, CW = W / COLS, CH = H / ROWS;
const DESIGNS: Record<Exclude<Shop, 'none'>, { title: string[]; sub: string[]; bg: string[]; fg: string }> = {
  grocery: { title: ['TẠP HÓA CÔ BA', 'TẠP HÓA ÚT HIỀN', 'TẠP HÓA 183'], sub: ['Bia – Nước ngọt – Gạo – Gas', 'Mì gói – Dầu ăn – Nước đá'], bg: ['#c62828', '#1565c0', '#2e7d32'], fg: '#fff8e1' },
  cafe: { title: ['CÀ PHÊ VỢT', 'CÀ PHÊ KÊNH TẺ', 'CÀ PHÊ SÂN NHÀ'], sub: ['Cà phê sữa đá – Trà đá', 'Bạc xỉu – Sinh tố'], bg: ['#4e342e', '#00695c', '#6d4c41'], fg: '#ffe0b2' },
  rice: { title: ['CƠM TẤM BA GHIỀN Q4', 'CƠM BÌNH DÂN', 'CƠM TẤM SƯỜN BÌ'], sub: ['Sườn – Bì – Chả – Trứng', 'Phục vụ trưa & tối'], bg: ['#ef6c00', '#f9a825', '#d84315'], fg: '#212121' },
  repair: { title: ['SỬA XE – VÁ VỎ', 'SỬA XE TƯ ĐEN', 'BƠM VÁ XE 24/24'], sub: ['Thay nhớt – Rửa xe', 'Nhận sửa xe tay ga'], bg: ['#37474f', '#263238', '#1565c0'], fg: '#ffeb3b' },
  barber: { title: ['HỚT TÓC NAM', 'TIỆM TÓC THANH', 'HỚT TÓC – GỘI ĐẦU'], sub: ['Cạo mặt – Ráy tai', 'Uốn – Nhuộm – Duỗi'], bg: ['#ad1457', '#283593', '#00838f'], fg: '#ffffff' },
  noodle: { title: ['HỦ TIẾU NAM VANG', 'BÚN BÒ HUẾ O HAI', 'PHỞ BÒ KHÁNH HỘI'], sub: ['Mở cửa 6h sáng', 'Có món khô – nước'], bg: ['#b71c1c', '#e65100', '#1b5e20'], fg: '#fff3e0' },
  pharmacy: { title: ['NHÀ THUỐC TÂM AN', 'NHÀ THUỐC 183'], sub: ['Dược sĩ tư vấn – Mở cửa 7h–22h'], bg: ['#2e7d32', '#00796b'], fg: '#ffffff' },
  phone: { title: ['SIM – THẺ CÀO', 'ĐIỆN THOẠI CŨ MỚI'], sub: ['Sửa điện thoại lấy liền', 'Nạp tiền – Chuyển khoản'], bg: ['#1a237e', '#c2185b'], fg: '#ffffff' },
  tailor: { title: ['MAY ĐO HẠNH', 'SỬA ĐỒ – LÊN LAI'], sub: ['Nhận may áo dài', 'Sửa quần áo lấy liền'], bg: ['#6a1b9a', '#5d4037'], fg: '#fffde7' },
};
const KINDS = Object.keys(DESIGNS) as Exclude<Shop, 'none'>[];

export function createSignAtlas(scene: Scene, seed: number): SignAtlas {
  const tex = new DynamicTexture('q4_signs', { width: W, height: H }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = tex.getContext() as CanvasRenderingContext2D, rng = new Rng(seed);
  const font = (size: number, weight = 800) => `${weight} ${size}px "Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif`;
  const cell = (i: number): [number, number] => [(i % COLS) * CW, Math.floor(i / COLS) * CH];
  const rect = (i: number): SignRect => { const [x, y] = cell(i); return { u0: x / W, v0: 1 - (y + CH) / H, u1: (x + CW) / W, v1: 1 - y / H }; };
  const index = new Map<string, number>();
  let slot = 0;
  for (const kind of KINDS) {
    const d = DESIGNS[kind];
    d.title.forEach((title, v) => {
      const [x, y] = cell(slot), bg = d.bg[v % d.bg.length]!;
      const g = ctx.createLinearGradient(x, y, x, y + CH); g.addColorStop(0, bg); g.addColorStop(1, shade(bg, -.25));
      ctx.fillStyle = g; ctx.fillRect(x, y, CW, CH);
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 4; ctx.strokeRect(x + 6, y + 6, CW - 12, CH - 12);
      ctx.fillStyle = d.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = font(fit(ctx, title, 50, CW - 40, 800)); ctx.fillText(title, x + CW / 2, y + 48);
      ctx.font = font(22, 600); ctx.fillText(d.sub[v % d.sub.length]!, x + CW / 2, y + 88);
      ctx.font = font(18, 700); ctx.fillText(`ĐT: 09${rng.int(10, 99)} ${rng.int(100, 999)} ${rng.int(100, 999)}`, x + CW / 2, y + 112);
      // bụi bẩn, ố mưa — bảng hiệu cũ
      for (let k = 0; k < 40; k++) { ctx.fillStyle = `rgba(40,30,20,${rng.range(.02, .08)})`; ctx.fillRect(x + rng.range(0, CW), y + rng.range(0, CH * .3), rng.range(1, 3), rng.range(10, CH)); }
      index.set(`${kind}:${v}`, slot++);
    });
  }
  // biển tên hẻm (xanh dương, chuẩn biển số nhà TP.HCM)
  const alleySlot = slot++; { const [x, y] = cell(alleySlot);
    ctx.fillStyle = '#0d47a1'; ctx.fillRect(x, y, CW, CH); ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeRect(x + 8, y + 8, CW - 16, CH - 16);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(44); ctx.fillText('HẺM 183', x + CW / 2, y + 50); ctx.font = font(26, 700); ctx.fillText('TÔN THẤT THUYẾT – P.16', x + CW / 2, y + 96); }
  // biển số nhà: 8 ô nhỏ trong 2 ô lớn
  const plateBase = slot; slot += 2;
  for (let n = 0; n < 16; n++) {
    const [x0, y0] = cell(plateBase + Math.floor(n / 8)), x = x0 + (n % 8) * (CW / 8), w = CW / 8;
    ctx.fillStyle = '#1565c0'; ctx.fillRect(x + 2, y0 + 20, w - 4, CH - 40); ctx.fillStyle = '#fff'; ctx.font = font(26); ctx.textAlign = 'center';
    ctx.fillText(String(183 + n * 2).replace(/^(\d+)$/, '$1'), x + w / 2, y0 + CH / 2);
  }
  tex.update(true);
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return {
    texture: tex,
    shop: (kind, variant) => rect(index.get(`${kind}:${variant % DESIGNS[kind as Exclude<Shop, 'none'>].title.length}`) ?? 0),
    alley: rect(alleySlot),
    plate: n => { const k = n % 16, [x0, y0] = cell(plateBase + Math.floor(k / 8)), x = x0 + (k % 8) * (CW / 8); return { u0: x / W, v0: 1 - (y0 + CH) / H, u1: (x + CW / 8) / W, v1: 1 - y0 / H }; },
  };
}

function fit(ctx: CanvasRenderingContext2D, text: string, size: number, max: number, weight: number): number {
  for (let s = size; s > 18; s -= 2) { ctx.font = `${weight} ${s}px "Segoe UI", Arial, sans-serif`; if (ctx.measureText(text).width <= max) return s; }
  return 18;
}
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16), f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + k))));
  return `rgb(${f(n >> 16 & 255)},${f(n >> 8 & 255)},${f(n & 255)})`;
}

/**
 * Texture thủ tục cho xóm ven kênh — sinh lúc tải (có seed, không cần file ảnh, không vướng bản quyền).
 * Mỗi bộ gồm albedo (sRGB, gần xám để vertex color nhuộm màu sơn) + normal map (tính từ heightmap bằng Sobel).
 * Độ phân giải theo tier (512–2048). Chạy trên luồng chính trong màn hình tải, nhường luồng giữa các texture.
 */
import { Rng } from '@vn/shared';

export interface TexturePair { albedo: Uint8ClampedArray; normal: Uint8ClampedArray; size: number; roughness?: Uint8ClampedArray }

/* ---------------------------- nhiễu ---------------------------- */
class Noise {
  private readonly p = new Uint8Array(512);
  constructor(seed: number) {
    const r = new Rng(seed), a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    for (let i = 0; i < 512; i++) this.p[i] = a[i & 255]!;
  }
  /** value noise tuần hoàn chu kỳ `period` (texture lặp liền mạch) */
  value(x: number, y: number, period: number): number {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const h = (i: number, j: number) => this.p[(this.p[((i % period) + period) % period & 255]! + (((j % period) + period) % period & 255)) & 511]! / 255;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  fbm(x: number, y: number, period: number, octaves = 5): number {
    let s = 0, amp = .5, f = 1, norm = 0;
    for (let o = 0; o < octaves; o++) { s += amp * this.value(x * f, y * f, period * f); norm += amp; amp *= .5; f *= 2; }
    return s / norm;
  }
}

function normalFromHeight(h: Float32Array, size: number, strength: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = -dy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4;
    out[i] = (nx * .5 + .5) * 255; out[i + 1] = (ny * .5 + .5) * 255; out[i + 2] = (nz * .5 + .5) * 255; out[i + 3] = 255;
  }
  return out;
}
function rgba(size: number): Uint8ClampedArray { return new Uint8ClampedArray(size * size * 4); }
const put = (a: Uint8ClampedArray, i: number, r: number, g: number, b: number) => { a[i * 4] = r; a[i * 4 + 1] = g; a[i * 4 + 2] = b; a[i * 4 + 3] = 255; };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* ------------------------- từng chất liệu ------------------------- */
/** Vữa trát sơn nước cũ: loang ẩm, vệt nước mưa chảy dọc, vết nứt, mảng bong lộ gạch. Albedo gần trắng → nhuộm bằng vertex color. */
export function plaster(size: number, seed: number): TexturePair {
  const n = new Noise(seed), r = new Rng(seed ^ 0x51), al = rgba(size), h = new Float32Array(size * size);
  const streak = new Float32Array(size);
  for (let x = 0; x < size; x++) streak[x] = Math.pow(n.fbm(x / size * 64, 3.3, 64, 3), 3) * 1.8;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    const blot = n.fbm(u * 6, v * 6, 6, 5), fine = n.value(u * 180, v * 180, 180);
    const damp = clamp01((n.fbm(u * 3 + 7, v * 3, 3, 4) - .5) * 3);
    const rain = streak[x]! * (.4 + .6 * n.value(u * 40, v * 3, 40));
    const peel = n.fbm(u * 9 + 3, v * 9 + 11, 9, 4) > .72;
    let lum = .9 - blot * .16 - fine * .05 - rain * .22 - damp * .18;
    let rr = lum, gg = lum, bb = lum;
    if (peel) { rr = .62 + fine * .1; gg = .45 + fine * .08; bb = .38; } // lộ gạch dưới lớp vữa
    gg -= damp * .02; bb -= damp * .05; // ẩm mốc ngả xanh rêu/vàng
    put(al, i, rr * 255, gg * 255, bb * 255);
    h[i] = fine * .25 + blot * .3 + (peel ? -.6 : 0);
  }
  // vết nứt: bước ngẫu nhiên
  for (let c = 0; c < 18; c++) {
    let x = r.range(0, size), y = r.range(0, size), a = r.range(0, Math.PI * 2);
    for (let s = 0; s < size * .25; s++) {
      a += r.range(-.35, .35); x += Math.cos(a); y += Math.sin(a);
      const i = ((Math.floor(y) + size) % size) * size + ((Math.floor(x) + size) % size);
      al[i * 4] = al[i * 4]! * .55; al[i * 4 + 1] = al[i * 4 + 1]! * .55; al[i * 4 + 2] = al[i * 4 + 2]! * .55; h[i] = -1;
    }
  }
  return { albedo: al, normal: normalFromHeight(h, size, 2.2), size };
}

/** Gạch ống đỏ (8 × 18 cm) xây trần, vữa xám lem, vài viên vỡ/ám khói. 1 lần lặp = 2 m → 11 hàng gạch/ m. */
export function brick(size: number, seed: number): TexturePair {
  const n = new Noise(seed), al = rgba(size), h = new Float32Array(size * size);
  const rows = 22, cols = 11, mortar = .09;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = y / size * rows, row = Math.floor(v), off = row % 2 ? .5 : 0, u = x / size * cols + off, col = Math.floor(u);
    const fu = u - col, fv = v - row, edge = Math.min(fu, 1 - fu) * 1.8, edgeV = Math.min(fv, 1 - fv);
    const isMortar = edge < mortar || edgeV < mortar * 1.4;
    const id = (row * 31 + ((col % cols) + cols) % cols * 17) & 255, tone = n.value(id, 0, 256);
    const grain = n.value(x / size * 220, y / size * 220, 220), soot = n.fbm(x / size * 4, y / size * 4, 4, 4);
    const i = y * size + x;
    if (isMortar) { const m = .55 + grain * .12 - soot * .15; put(al, i, m * 255, m * 250, m * 240); h[i] = 0; }
    else {
      const k = .78 + tone * .3 - soot * .25 + grain * .08;
      put(al, i, 178 * k, 82 * k, 58 * k); h[i] = .6 + grain * .25 - (tone > .93 ? .5 : 0);
    }
  }
  return { albedo: al, normal: normalFromHeight(h, size, 3), size };
}

/** Tôn sóng (bước sóng 7,6 cm), vệt gỉ nâu cam theo đường nước chảy, mép chồng tấm. Gần xám → nhuộm màu tôn. */
export function corrugated(size: number, seed: number): TexturePair {
  const n = new Noise(seed), al = rgba(size), h = new Float32Array(size * size), rough = rgba(size);
  const waves = 26; // 2 m / 7,6 cm
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    const wave = Math.sin(u * waves * Math.PI * 2);
    const rust = clamp01((n.fbm(u * 5, v * 2.2, 5, 5) - .52) * 3.2 + Math.pow(n.value(u * waves, v * 4, waves), 4) * .6);
    const seam = Math.abs(v * 2 - Math.round(v * 2)) < .006;
    const shade = .82 + wave * .05 - n.value(u * 90, v * 90, 90) * .06;
    const r = shade * (1 - rust) + rust * .46, g = shade * (1 - rust) + rust * .24, b = shade * (1 - rust) + rust * .13;
    put(al, i, r * 255, g * 255, b * 255);
    h[i] = wave * .5 + (seam ? -.8 : 0) + rust * .08;
    const ro = .38 + rust * .55; put(rough, i, 255, ro * 255, (1 - rust) * .85 * 255); // ORM: G = roughness, B = metallic
  }
  return { albedo: al, normal: normalFromHeight(h, size, 1.6), size, roughness: rough };
}

/** Bê tông láng hẻm: vá đắp nhiều lớp, nứt, ố dầu, rãnh thoát nước. */
export function concrete(size: number, seed: number): TexturePair {
  const n = new Noise(seed), r = new Rng(seed), al = rgba(size), h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    const patch = n.fbm(u * 3, v * 3, 3, 3) > .56 ? .07 : 0, stain = Math.pow(clamp01(n.fbm(u * 5 + 9, v * 5, 5, 5) - .35), 2) * 1.6;
    const grit = n.value(u * 300, v * 300, 300);
    const k = .46 + patch + grit * .1 - stain * .3 + n.fbm(u * 12, v * 12, 12, 3) * .1; // bê tông hẻm cũ, xỉn
    put(al, i, k * 250, k * 246, k * 238); h[i] = grit * .3 + patch * 2;
  }
  for (let c = 0; c < 10; c++) {
    let x = r.range(0, size), y = r.range(0, size), a = r.range(0, Math.PI * 2);
    for (let s = 0; s < size * .4; s++) {
      a += r.range(-.25, .25); x += Math.cos(a); y += Math.sin(a);
      const i = ((Math.floor(y) % size + size) % size) * size + ((Math.floor(x) % size + size) % size);
      al[i * 4] = 60; al[i * 4 + 1] = 58; al[i * 4 + 2] = 55; h[i] = -1.2;
    }
  }
  return { albedo: al, normal: normalFromHeight(h, size, 2.5), size };
}

/** Ván gỗ nhà sàn: tấm dọc 18–25 cm, thớ gỗ, phong hoá xám bạc, khe hở tối. */
export function planks(size: number, seed: number): TexturePair {
  const n = new Noise(seed), al = rgba(size), h = new Float32Array(size * size);
  const boards = 9;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * boards, b = Math.floor(u), fu = u - b, i = y * size + x, v = y / size;
    const tone = n.value(b * 7.3, 1, 256), grain = n.value(fu * 3 + b * 5, v * 60, 512), weather = n.fbm(x / size * 3, v * 3, 3, 4);
    const gap = fu < .04 || fu > .96;
    const knot = n.value(u * 4, v * 18, 36) > .92;
    let r = (.48 + tone * .2 + grain * .08), g = r * .78, bb = r * .58;
    const gray = clamp01(weather * 1.3 - .2); r = r * (1 - gray) + .5 * gray; g = g * (1 - gray) + .48 * gray; bb = bb * (1 - gray) + .44 * gray;
    if (knot) { r *= .6; g *= .6; bb *= .6; }
    if (gap) { r = g = bb = .08; }
    put(al, i, r * 255, g * 255, bb * 255); h[i] = gap ? -1 : grain * .3 + (knot ? -.3 : 0);
  }
  return { albedo: al, normal: normalFromHeight(h, size, 2.4), size };
}

/** Cửa cuốn sắt: lá ngang 8 cm, sơn bạc bạc màu, vệt gỉ và hình vẽ bậy mờ. */
export function shutter(size: number, seed: number): TexturePair {
  const n = new Noise(seed), al = rgba(size), h = new Float32Array(size * size);
  const slats = 25;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = y / size * slats, fv = v - Math.floor(v), i = y * size + x, u = x / size;
    const prof = Math.sin(fv * Math.PI), dirt = n.fbm(u * 4, y / size * 4, 4, 4), rust = clamp01((n.fbm(u * 8 + 4, y / size * 8, 8, 4) - .6) * 4);
    const k = .55 + prof * .22 - dirt * .2;
    put(al, i, (k * (1 - rust) + .42 * rust) * 255, (k * (1 - rust) + .22 * rust) * 255, (k * (1 - rust) + .12 * rust) * 255);
    h[i] = prof;
  }
  return { albedo: al, normal: normalFromHeight(h, size, 1.2), size };
}

/**
 * Cửa sổ: 4 ô kính khung sắt, rèm/đồ đạc mờ phía sau. albedo = kính tối; emissive (kênh roughness tái dụng) =
 * ánh đèn trong nhà ban đêm với rèm hoa văn — bật/tắt theo vertex alpha mỗi ô (không cần texture riêng mỗi căn).
 */
export function windowGlass(size: number, seed: number): { albedo: Uint8ClampedArray; emissive: Uint8ClampedArray; size: number } {
  const n = new Noise(seed), al = rgba(size), em = rgba(size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    const frame = Math.abs(u - .5) < .02 || Math.abs(v - .55) < .02 || u < .035 || u > .965 || v < .035 || v > .965;
    const curtain = n.fbm(u * 3, v * 1.5, 3, 3), fold = Math.sin(u * 40 + curtain * 6) * .5 + .5;
    if (frame) { put(al, i, 46, 50, 52); put(em, i, 0, 0, 0); continue; }
    const refl = .1 + v * .08 + n.value(u * 30, v * 30, 30) * .03;
    put(al, i, refl * 255 * .8, refl * 255 * .9, refl * 255);
    const warm = (.55 + fold * .35) * (v > .2 ? 1 : .6);
    const hue = curtain > .5 ? [255, 196, 120] : [255, 226, 170];
    put(em, i, hue[0]! * warm, hue[1]! * warm, hue[2]! * warm);
  }
  return { albedo: al, emissive: em, size };
}

/**
 * Không gian chung của xóm: nền hẻm bê tông + rãnh thoát nước, cột điện bê tông và "mạng nhện" dây điện võng
 * (catenary), cổng hẻm + biển tên, cầu tàu gỗ ra kênh, ghe neo, ghế nhựa quán cóc, xe đẩy, thùng rác.
 * Toạ độ KHU (X = u, Z = −v). Trả về danh sách khối rắn/sàn cho lưới va chạm.
 */
import { Rng } from '@vn/shared';
import { hex, mix, type RGB } from './geo';
import { blob, laundryLine, pot, type Batches } from './houses';
import { ALLEYS, JETTY, LANE_1, LANE_2, PAVE_Y, ROW_A, SITE } from './site';
import type { Layout } from './layout';
import type { SignAtlas } from './signs';

export interface Solid { u0: number; u1: number; v0: number; v1: number; y0: number; y1: number }
export interface Deck { u0: number; u1: number; v0: number; v1: number; y: number }
export interface StreetOut { solids: Solid[]; decks: Deck[]; parking: { u: number; v: number; yaw: number }[] }

const WHITE: RGB = [1, 1, 1], DARK = hex('#1d1f20'), CONCRETE = hex('#8d887e'), POLE = hex('#a9a49a');
const STOOL = ['#d32f2f', '#1976d2', '#388e3c', '#fbc02d', '#e64a19'].map(c => hex(c));

export function buildStreetscape(B: Batches, layout: Layout, signs: SignAtlas, seed: number): StreetOut {
  const r = new Rng(seed ^ 0x5eed), solids: Solid[] = [], decks: Deck[] = [], parking: StreetOut['parking'] = [];
  const Z = (v: number) => -v;
  const vMaxLand = SITE.bank(SITE.uMax);

  /* ---------- nền: dải bê tông trước nhà mặt tiền, hẻm dọc, hẻm ngang, đường ven kênh ---------- */
  const pave = (u0: number, u1: number, v0: number, v1: number, c: RGB = CONCRETE) =>
    B.concrete.quad([u0, PAVE_Y, Z(v0)], [u1, PAVE_Y, Z(v0)], [u1, PAVE_Y, Z(v1)], [u0, PAVE_Y, Z(v1)], c);
  pave(SITE.uMin, SITE.uMax, SITE.sidewalkEdge, ROW_A.v0 + .02);
  for (const a of ALLEYS) {
    pave(a.u - a.width / 2, a.u + a.width / 2, a.vFrom, a.vTo + LANE_2.width / 2, mix(CONCRETE, [0, 0, 0], .08));
    gutter(B, a.u + a.width / 2 - .12, a.vFrom, a.vTo, true);
    archway(B, a.u, a.width, a.vFrom + .2, signs, a.name === 'Hẻm 183');
  }
  for (const l of [LANE_1, LANE_2]) { pave(l.uFrom, l.uTo, l.v - l.width / 2, l.v + l.width / 2, mix(CONCRETE, [0, 0, 0], .05)); gutter(B, l.uFrom, l.v + l.width / 2 - .12, l.uTo, false); }
  // bờ kè bê tông ven kênh giữa các nhà sàn (lan can thấp)
  for (let u = SITE.uMin; u < SITE.uMax; u += 2) B.concrete.box(u + 1, -1.4, Z(SITE.bank(u + 1)) + .2, 2.02, 1.4 + PAVE_Y, .4, mix(CONCRETE, hex('#556b55'), .35));

  /* ---------- cầu tàu gỗ cuối hẻm chính ---------- */
  const j0 = JETTY.vFrom, j1 = SITE.bank(JETTY.u) + JETTY.reach, ju0 = JETTY.u - JETTY.width / 2, ju1 = JETTY.u + JETTY.width / 2;
  B.wood.box(JETTY.u, JETTY.deckY - .12, Z((j0 + j1) / 2), JETTY.width, .12, j1 - j0, mix(WHITE, hex('#6d4c41'), .25), { bottom: true });
  for (let v = SITE.bank(JETTY.u) - .2; v < j1; v += 1.4) for (const u of [ju0 + .12, ju1 - .12]) B.wood.cylinder([u, -1.8, Z(v)], [u, JETTY.deckY - .12, Z(v)], .09, 6, mix(WHITE, hex('#4e342e'), .5), false);
  for (const u of [ju0 + .04, ju1 - .04]) {
    for (let v = SITE.bank(JETTY.u); v <= j1 + .01; v += 1.4) B.wood.box(u, JETTY.deckY, Z(v), .08, 1, .08, mix(WHITE, hex('#5d4037'), .4));
    B.wood.box(u, JETTY.deckY + .95, Z((SITE.bank(JETTY.u) + j1) / 2), .07, .07, j1 - SITE.bank(JETTY.u), mix(WHITE, hex('#5d4037'), .3));
  }
  decks.push({ u0: ju0 + .1, u1: ju1 - .1, v0: j0 - .3, v1: j1 - .05, y: JETTY.deckY });
  // bậc từ đường ven kênh lên cầu tàu
  B.concrete.box(JETTY.u, PAVE_Y, Z(j0 + .2), JETTY.width - .2, JETTY.deckY - PAVE_Y - .05, .5, CONCRETE);
  // ghe gỗ mui tôn neo cạnh cầu tàu
  boat(B, ju1 + 1.6, j1 - 2.5, r);
  boat(B, ju0 - 1.9, j1 - 4.2, r);
  // đèn trên cầu tàu
  B.metal.cylinder([ju1 - .1, JETTY.deckY + 1, Z(j1 - .3)], [ju1 - .1, JETTY.deckY + 2.6, Z(j1 - .3)], .035, 6, DARK);
  B.glassLit.box(ju1 - .1, JETTY.deckY + 2.6, Z(j1 - .3), .2, .26, .2, WHITE);

  /* ---------- cột điện + dây ---------- */
  const poles: { u: number; v: number; h: number }[] = [];
  for (let u = SITE.uMin + 3; u < SITE.uMax; u += r.range(19, 24)) poles.push({ u, v: SITE.sidewalkEdge - .55, h: 8.6 });
  for (const a of ALLEYS) { poles.push({ u: a.u + a.width / 2 + .18, v: LANE_1.v - .6, h: 7.4 }); poles.push({ u: a.u - a.width / 2 - .18, v: LANE_2.v - .5, h: 7 }); }
  poles.push({ u: JETTY.u + JETTY.width / 2 + .3, v: LANE_2.v + .55, h: 6.6 });
  for (const p of poles) {
    pole(B, p.u, Z(p.v), p.h, r);
    solids.push({ u0: p.u - .2, u1: p.u + .2, v0: p.v - .2, v1: p.v + .2, y0: -1, y1: p.h });
  }
  // dây trục dọc đường Tôn Thất Thuyết: 8–14 dây võng giữa các cột liên tiếp
  const road = poles.filter(p => p.v < SITE.sidewalkEdge);
  for (let i = 0; i + 1 < road.length; i++) {
    const a = road[i]!, b = road[i + 1]!, n = r.int(8, 14);
    for (let k = 0; k < n; k++) {
      const ya = a.h - .5 - (k % 5) * .38 - r.range(0, .2), yb = b.h - .5 - (k % 5) * .38 - r.range(0, .2), off = ((k / 5) | 0) * .14 - .14;
      wire(B, [a.u, ya, Z(a.v) + off], [b.u, yb, Z(b.v) + off], r.range(.35, .9), r.range(.007, .016));
    }
    // cuộn dây dư quấn trên cột
    B.wire.cylinder([a.u - .25, a.h - 2.2, Z(a.v)], [a.u + .25, a.h - 2.2, Z(a.v)], .22, 10, DARK, false, .26);
  }
  // dây vào nhà mặt tiền: từ cột gần nhất tới mép mái hiên
  for (const h of layout.houses.filter(x => x.row === 'A')) {
    const p = road.reduce((best, q) => Math.abs(q.u - h.u) < Math.abs(best.u - h.u) ? q : best, road[0]!);
    for (let k = 0; k < r.int(1, 3); k++) wire(B, [p.u + r.range(-.1, .1), p.h - 1.2 - k * .3, Z(p.v)], [h.u + r.range(-h.width / 3, h.width / 3), 4.4 + r.range(0, .6), Z(h.vFront) + .05], r.range(.2, .6), .008);
  }
  // mạng dây trong hẻm: bó dây vắt ngang hẻm giữa hai dãy nhà ở 4,2–5,8 m
  for (const a of ALLEYS) for (let v = a.vFrom + 3; v < a.vTo - 1; v += r.range(2.2, 4.5)) {
    const n = r.int(2, 6), dv = r.range(-1.5, 1.5);
    for (let k = 0; k < n; k++) wire(B, [a.u - a.width / 2 - .02, r.range(4.2, 5.8), Z(v)], [a.u + a.width / 2 + .02, r.range(4.2, 5.8), Z(v + dv)], r.range(.1, .4), r.range(.006, .012));
  }
  for (const l of [LANE_1, LANE_2]) for (let u = l.uFrom + 2; u < l.uTo - 2; u += r.range(2.5, 5)) {
    const n = r.int(1, 5), du = r.range(-1.5, 1.5);
    for (let k = 0; k < n; k++) wire(B, [u, r.range(4, 5.6), Z(l.v - l.width / 2 - .02)], [u + du, r.range(4, 5.6), Z(l.v + l.width / 2 + .02)], r.range(.08, .35), r.range(.006, .012));
  }
  // dây dọc hẻm nối các cột trong xóm
  const inner = poles.filter(p => p.v > SITE.sidewalkEdge);
  for (let i = 0; i + 1 < inner.length; i++) for (let k = 0; k < 4; k++) {
    const a = inner[i]!, b = inner[i + 1]!;
    wire(B, [a.u, a.h - .6 - k * .3, Z(a.v)], [b.u, b.h - .6 - k * .3, Z(b.v)], r.range(.5, 1.2), r.range(.008, .014));
  }

  /* ---------- đời sống hẻm: xe máy đậu, ghế nhựa, chậu cây, phơi đồ ---------- */
  for (const a of ALLEYS) for (let v = a.vFrom + 1.2; v < a.vTo - 1.5; v += r.range(1.6, 3.4)) {
    if (a.width < 2 && r.chance(.55)) continue;
    const side = r.chance(.5) ? -1 : 1, u = a.u + side * (a.width / 2 - .35);
    if (r.chance(.6)) { parking.push({ u, v, yaw: r.chance(.5) ? 0 : Math.PI }); solids.push({ u0: u - .3, u1: u + .3, v0: v - .95, v1: v + .95, y0: 0, y1: 1.2 }); }
    else if (r.chance(.5)) pot(B, u, PAVE_Y, Z(v), r);
  }
  for (const l of [LANE_1, LANE_2]) for (let u = l.uFrom + 1.5; u < l.uTo - 1.5; u += r.range(2.2, 4.8)) {
    if (ALLEYS.some(a => Math.abs(a.u - u) < a.width / 2 + 1.2)) continue;
    const side = r.chance(.5) ? -1 : 1, v = l.v + side * (l.width / 2 - .3);
    if (r.chance(.35)) { parking.push({ u, v, yaw: Math.PI / 2 * (r.chance(.5) ? 1 : -1) }); solids.push({ u0: u - .95, u1: u + .95, v0: v - .3, v1: v + .3, y0: 0, y1: 1.2 }); }
    else if (r.chance(.5)) pot(B, u, PAVE_Y, Z(v), r);
    if (l === LANE_2 && r.chance(.3)) laundryLine(B, u - .6, u + .6, 2.1, Z(l.v - l.width / 2 + .1), r);
  }
  // xe máy đậu trên vỉa hè trước nhà mặt tiền (đặc trưng Sài Gòn)
  for (let u = SITE.uMin + 1.5; u < SITE.uMax - 1.5; u += r.range(1.0, 2.4)) {
    if (ALLEYS.some(a => Math.abs(a.u - u) < a.width / 2 + .6) || r.chance(.3)) continue;
    parking.push({ u, v: SITE.sidewalkEdge - 1.6, yaw: Math.PI / 2 + r.range(-.25, .25) });
    solids.push({ u0: u - .32, u1: u + .32, v0: SITE.sidewalkEdge - 2.55, v1: SITE.sidewalkEdge - .65, y0: 0, y1: 1.2 });
  }
  // quán cóc trước các quán cà phê/cơm: bàn thấp + ghế nhựa màu
  for (const h of layout.houses.filter(x => x.row === 'A' && (x.shop === 'cafe' || x.shop === 'rice' || x.shop === 'noodle'))) {
    for (let t = 0; t < (h.width > 4 ? 2 : 1); t++) {
      const cu = h.u + (t ? 1 : -1) * h.width * .22, cv = ROW_A.v0 - .9;
      B.props.box(cu, PAVE_Y, Z(cv), .55, .42, .55, hex(r.pick(['#eceff1', '#90a4ae', '#bcaaa4'])));
      for (const [du, dv] of [[-.5, 0], [.5, 0], [0, .5]]) stool(B, cu + du!, Z(cv + dv!), r.pick(STOOL));
    }
  }
  // xe đẩy bánh mì đầu hẻm chính
  cart(B, ALLEYS[1]!.u - 2.2, Z(SITE.sidewalkEdge - .9), r);
  solids.push({ u0: ALLEYS[1]!.u - 2.8, u1: ALLEYS[1]!.u - 1.6, v0: SITE.sidewalkEdge - 1.25, v1: SITE.sidewalkEdge - .55, y0: 0, y1: 1.6 });
  // cây bàng/cây me lớn ở góc đường ven kênh (bóng mát)
  for (const u of [SITE.uMin + 6, SITE.uMax - 9]) {
    const v = LANE_2.v - .4;
    B.wood.cylinder([u, 0, Z(v)], [u + .2, 3.4, Z(v) - .1], .22, 8, mix(WHITE, hex('#4e342e'), .55), false, .16);
    for (let k = 0; k < 9; k++) blob(B.foliage, u + r.range(-1.8, 1.8), r.range(3.6, 5.4), Z(v) + r.range(-1.5, 1.5), r.range(1, 1.7), r.pick(['#3f6b2a', '#4d7f31', '#2f5a24'].map(c => hex(c))), r);
    solids.push({ u0: u - .3, u1: u + .3, v0: v - .3, v1: v + .3, y0: -1, y1: 3.5 });
  }
  void vMaxLand;
  return { solids, decks, parking };
}

/** dây điện võng (catenary gần đúng bằng parabol), ống 3 cạnh rất nhẹ */
function wire(B: Batches, a: readonly number[], b: readonly number[], sag: number, radius: number): void {
  const pts: number[][] = [], n = 10;
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t - sag * 4 * t * (1 - t), a[2]! + (b[2]! - a[2]!) * t]); }
  B.wire.tube(pts, radius, 3, DARK);
}
function pole(B: Batches, u: number, z: number, h: number, r: Rng): void {
  B.concrete.cylinder([u, 0, z], [u, h, z], .17, 6, POLE, true, .11);
  for (const y of [h - .4, h - 1.2]) B.metal.box(u, y, z, 1.4, .08, .1, hex('#5f6466'));
  for (const s of [-.6, -.2, .2, .6]) B.props.cylinder([u + s, h - .32, z], [u + s, h - .2, z], .035, 6, hex('#e0e0e0'));
  if (r.chance(.35)) { B.metal.cylinder([u + .35, h - 3.2, z], [u + .35, h - 2.1, z], .32, 10, hex('#7b8187')); } // biến áp
  // hộp công tơ tập trung + băng rôn quảng cáo dán cột
  B.props.box(u, 2.2, z + .2, .5, .7, .18, hex('#8d8d8d'));
  B.signs.box(u, 1.0, z, .36, .9, .36, mix(WHITE, hex('#fff3e0'), .3));
  void r;
}
function archway(B: Batches, u: number, width: number, v: number, signs: SignAtlas, main: boolean): void {
  if (!main && width < 1.7) return;
  const h = 3.6, w = width + .5, c = hex('#c0a060');
  for (const s of [-1, 1]) B.plaster.box(u + s * w / 2, PAVE_Y, -v, .25, h, .25, c);
  B.plaster.box(u, PAVE_Y + h, -v, w + .3, .45, .3, c);
  const a = signs.alley;
  B.signs.quad([u + w / 2 - .1, PAVE_Y + h + .02, -v + .16], [u - w / 2 + .1, PAVE_Y + h + .02, -v + .16], [u - w / 2 + .1, PAVE_Y + h + .43, -v + .16], [u + w / 2 - .1, PAVE_Y + h + .43, -v + .16], [1, 1, 1], [a.u0, a.v0, a.u1, a.v0, a.u1, a.v1, a.u0, a.v1]);
}
function gutter(B: Batches, a: number, b: number, c: number, alongV: boolean): void {
  const d = hex('#3a3a38');
  if (alongV) B.concrete.quad([a, PAVE_Y + .004, -b], [a + .2, PAVE_Y + .004, -b], [a + .2, PAVE_Y + .004, -c], [a, PAVE_Y + .004, -c], d);
  else B.concrete.quad([a, PAVE_Y + .004, -b], [c, PAVE_Y + .004, -b], [c, PAVE_Y + .004, -(b + .2)], [a, PAVE_Y + .004, -(b + .2)], d);
  // nắp cống gang mỗi 6 m
  const len = Math.abs(c - (alongV ? b : a)), n = Math.floor(len / 6);
  for (let i = 1; i <= n; i++) {
    if (alongV) B.metal.box(a + .1, PAVE_Y, -(b + i * 6), .32, .015, .5, hex('#2a2c2d'));
    else B.metal.box(a + i * 6, PAVE_Y, -(b + .1), .5, .015, .32, hex('#2a2c2d'));
  }
}
function stool(B: Batches, x: number, z: number, c: RGB): void {
  B.props.cylinder([x, PAVE_Y, z], [x, PAVE_Y + .26, z], .14, 8, c, true, .12);
}
function cart(B: Batches, x: number, z: number, r: Rng): void {
  B.props.box(x, .45, z, 1.1, .55, .6, hex('#eceff1'));
  B.glassDark.box(x, 1.0, z, 1.05, .5, .55, [1, 1, 1]);
  B.signs.box(x, 1.5, z, 1.15, .14, .65, hex('#fdd835'));
  for (const s of [-1, 1]) B.props.cylinder([x + s * .45, .22, z - .32], [x + s * .45, .22, z - .38], .22, 12, hex('#212121'));
  B.metal.box(x, .1, z, 1.0, .35, .04, hex('#455a64'));
  void r;
}
function boat(B: Batches, u: number, v: number, r: Rng): void {
  const z = -v, len = r.range(4.2, 5.6), w = 1.2, c = mix([1, 1, 1], hex('#5d4037'), .35);
  // thân ghe: hai mạn xiên + đáy
  B.wood.quad([u - w / 2, -.25, z + len / 2], [u - w / 2, -.25, z - len / 2], [u - w / 2 - .12, .35, z - len / 2], [u - w / 2 - .12, .35, z + len / 2], c);
  B.wood.quad([u + w / 2, -.25, z - len / 2], [u + w / 2, -.25, z + len / 2], [u + w / 2 + .12, .35, z + len / 2], [u + w / 2 + .12, .35, z - len / 2], c);
  B.wood.quad([u - w / 2, .05, z - len / 2], [u + w / 2, .05, z - len / 2], [u + w / 2, .05, z + len / 2], [u - w / 2, .05, z + len / 2], mix(c, [0, 0, 0], .3));
  // mui che
  B.tin.gable(u, .9, z, w + .1, len * .45, .35, .05, hex('#5f87a6'));
  for (const s of [-1, 1]) for (const t of [-1, 1]) B.wood.box(u + s * w * .45, .05, z + t * len * .2, .05, .85, .05, c);
  B.fabric.quad([u - w / 2, .4, z + len * .3], [u + w / 2, .4, z + len * .3], [u + w / 2, .4, z + len * .45], [u - w / 2, .4, z + len * .45], hex('#1e88e5'));
}

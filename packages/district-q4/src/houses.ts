/**
 * Dựng hình học từng căn nhà vào các batch vật liệu (houses → ~12 draw call cho cả khu).
 * Khung căn nhà: gốc ở giữa mép trước, mặt đất; X dọc mặt tiền, Z+ hướng ra hẻm (mặt tiền), thân nhà ở z ∈ [−sâu, 0].
 * Chi tiết kiến trúc Sài Gòn: nhà ống mặt tiền hẹp, tường hông trơ vữa, ban công + bông gió, "chuồng cọp", cửa cuốn,
 * cửa xếp, mái hiên tôn, bồn nước inox, máy lạnh treo, công tơ điện, bàn thờ ông Địa, lồng chim, đèn lồng.
 */
import { Rng } from '@vn/shared';
import { GeoBatch, hex, mix, type RGB } from './geo';
import type { MatKey } from './materials';
import type { House } from './layout';
import { PAVE_Y, STILT_FLOOR_Y } from './site';
import type { SignAtlas } from './signs';

export type Batches = Record<MatKey, GeoBatch>;
export interface Hole { x0: number; x1: number; y0: number; y1: number }
const WHITE: RGB = [1, 1, 1];
const STEEL = hex('#c9cfd3'), DARK_METAL = hex('#2b2f31'), RUST_METAL = hex('#5a3a2c'), GREEN_METAL = hex('#2f5a4a');
const CONCRETE = hex('#b7b2a8'), TERRACOTTA = hex('#a55a3a'), RED = hex('#b3261e'), GOLD = hex('#c9a227');
const FABRIC = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00', '#8e24aa', '#ffffff', '#212121', '#ec407a', '#26c6da', '#795548'].map(c => hex(c));
const GREENS = ['#3f6b2a', '#4d7f31', '#2f5a24', '#5e8c3a', '#6a9440'].map(c => hex(c));

/** Tường phẳng ở mặt z (mặt tiền: hướng +Z nếu out=1) trừ các ô khoét; ô khoét có má tường + lùi vào `depth`. */
export function wallWithHoles(b: GeoBatch, x0: number, x1: number, y0: number, y1: number, z: number, out: 1 | -1, holes: readonly Hole[], c: RGB, depth = .14, reveal: GeoBatch = b): void {
  const xs = [...new Set([x0, x1, ...holes.flatMap(h => [h.x0, h.x1])])].filter(x => x >= x0 && x <= x1).sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i]!, bx = xs[i + 1]!, mid = (a + bx) / 2;
    const cuts = holes.filter(h => mid > h.x0 && mid < h.x1).sort((p, q) => p.y0 - q.y0);
    let y = y0;
    for (const h of cuts) { if (h.y0 > y) quadZ(b, a, bx, y, h.y0, z, out, c); y = Math.max(y, h.y1); }
    if (y1 > y) quadZ(b, a, bx, y, y1, z, out, c);
  }
  for (const h of holes) {
    const zi = z - out * depth;
    // má trên, dưới, trái, phải
    reveal.quad(out > 0 ? [h.x0, h.y1, z] : [h.x1, h.y1, z], out > 0 ? [h.x1, h.y1, z] : [h.x0, h.y1, z], out > 0 ? [h.x1, h.y1, zi] : [h.x0, h.y1, zi], out > 0 ? [h.x0, h.y1, zi] : [h.x1, h.y1, zi], c);
    reveal.quad(out > 0 ? [h.x1, h.y0, z] : [h.x0, h.y0, z], out > 0 ? [h.x0, h.y0, z] : [h.x1, h.y0, z], out > 0 ? [h.x0, h.y0, zi] : [h.x1, h.y0, zi], out > 0 ? [h.x1, h.y0, zi] : [h.x0, h.y0, zi], mix(c, WHITE, .1));
    reveal.quad(out > 0 ? [h.x0, h.y0, zi] : [h.x0, h.y0, z], out > 0 ? [h.x0, h.y0, z] : [h.x0, h.y0, zi], out > 0 ? [h.x0, h.y1, z] : [h.x0, h.y1, zi], out > 0 ? [h.x0, h.y1, zi] : [h.x0, h.y1, z], c);
    reveal.quad(out > 0 ? [h.x1, h.y0, z] : [h.x1, h.y0, zi], out > 0 ? [h.x1, h.y0, zi] : [h.x1, h.y0, z], out > 0 ? [h.x1, h.y1, zi] : [h.x1, h.y1, z], out > 0 ? [h.x1, h.y1, z] : [h.x1, h.y1, zi], c);
  }
}
/** tứ giác đứng song song mặt XY ở độ sâu z, mặt hướng out */
export function quadZ(b: GeoBatch, x0: number, x1: number, y0: number, y1: number, z: number, out: 1 | -1, c: RGB, uv?: number[]): void {
  if (out > 0) b.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], c, uv);
  else b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], c, uv);
}
/** tứ giác đứng song song mặt ZY ở x, mặt hướng out (±X) */
export function quadX(b: GeoBatch, z0: number, z1: number, y0: number, y1: number, x: number, out: 1 | -1, c: RGB): void {
  if (out > 0) b.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], c);
  else b.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], c);
}
/** song sắt/bông gió trước ô cửa: thanh đứng + 2 thanh ngang (kiểu nhà phố Sài Gòn) */
export function grille(b: GeoBatch, h: Hole, z: number, c: RGB, spacing = .12): void {
  const n = Math.max(2, Math.round((h.x1 - h.x0) / spacing));
  for (let i = 1; i < n; i++) { const x = h.x0 + (h.x1 - h.x0) * i / n; b.box(x, h.y0, z, .016, h.y1 - h.y0, .016, c, { top: false }); }
  for (const t of [.12, .5, .88]) b.box((h.x0 + h.x1) / 2, h.y0 + (h.y1 - h.y0) * t, z, h.x1 - h.x0, .03, .02, c);
}
/** khung cửa sổ + kính (sáng/tối) lùi sau mặt tường */
function windowPane(B: Batches, h: Hole, z: number, lit: boolean): void {
  quadZ(lit ? B.glassLit : B.glassDark, h.x0, h.x1, h.y0, h.y1, z, 1, WHITE, [0, 0, 1, 0, 1, 1, 0, 1]);
  B.metal.box((h.x0 + h.x1) / 2, h.y0, z + .02, h.x1 - h.x0, .04, .05, DARK_METAL);
  B.metal.box((h.x0 + h.x1) / 2, h.y1 - .04, z + .02, h.x1 - h.x0, .04, .05, DARK_METAL);
}
function signQuad(B: Batches, x0: number, x1: number, y0: number, y1: number, z: number, r: { u0: number; v0: number; u1: number; v1: number }): void {
  // nhìn từ phía trước (hướng −Z), mép trái của bảng là x1 ⇒ x1 nhận u0 để chữ không bị lật gương
  B.signs.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], WHITE, [r.u0, r.v0, r.u1, r.v0, r.u1, r.v1, r.u0, r.v1]);
}
/** khối cầu méo (bụi cây, hoa giấy) — bát diện chia một lần, bán kính nhiễu theo seed */
export function blob(b: GeoBatch, x: number, y: number, z: number, r: number, c: RGB, rng: Rng, squash = .8): void {
  const V: number[][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const F = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
  const mid = (a: number[], c2: number[]) => { const m = [(a[0]! + c2[0]!) / 2, (a[1]! + c2[1]!) / 2, (a[2]! + c2[2]!) / 2], l = Math.hypot(m[0]!, m[1]!, m[2]!); return m.map(v => v / l); };
  for (const [ia, ib, ic] of F) {
    const a = V[ia!]!, bb = V[ib!]!, cc = V[ic!]!, ab = mid(a, bb), bc = mid(bb, cc), ca = mid(cc, a);
    for (const [p, q, s] of [[a, ab, ca], [ab, bb, bc], [ca, bc, cc], [ab, bc, ca]]) {
      const P = [p!, q!, s!].map(v => { const k = r * (.8 + rng.next() * .4); return [x + v[0]! * k, y + v[1]! * k * squash, z + v[2]! * k]; });
      b.triOut(P[0]!, P[1]!, P[2]!, [x, y, z], mix(c, WHITE, rng.range(-.08, .12)));
    }
  }
}

export interface HouseOut { top: number; floorY: number; lots: { x0: number; x1: number; z0: number; z1: number; top: number }[] }

/**
 * Dựng một căn. Trả chiều cao mái và các khối rắn (toạ độ khung căn nhà) cho lưới va chạm.
 */
export function buildHouse(B: Batches, h: House, signs: SignAtlas, seed: number): HouseOut {
  const r = new Rng(seed ^ (h.id * 2654435761));
  const W = h.width, D = h.vBack - h.vFront, hw = W / 2;
  const base = h.row === 'C' ? STILT_FLOOR_Y : PAVE_Y;
  const paint = hex(h.paint), paint2 = mix(hex(h.paint2), hex('#9c968c'), .55);
  const levels: number[] = [base]; for (let i = 0; i < h.floors; i++) levels.push(levels[i]! + (i === 0 ? h.groundH : h.floorH));
  const top = levels[h.floors]!;
  const wallB: GeoBatch = h.wall === 'brick' ? B.brick : h.wall === 'tin' ? B.tin : h.wall === 'wood' ? B.wood : B.plaster;
  const wallC: RGB = h.wall === 'plaster' ? paint : h.wall === 'tin' ? hex(h.roofColor) : h.wall === 'wood' ? mix(WHITE, hex('#8d6e63'), .25) : WHITE;
  const sideB: GeoBatch = h.wall === 'plaster' ? B.plaster : wallB, sideC: RGB = h.wall === 'plaster' ? paint2 : wallC;
  // AO giả: tường ẩm/tối dần ở 1 m dưới cùng và dưới mái hiên
  const shade = (y: number) => 1 - Math.max(0, 1 - (y - base) / 1.1) * .45 * h.grime;
  for (const k of ['plaster', 'brick', 'tin', 'wood', 'concrete'] as const) B[k].shade = shade;

  const stiltZ = h.stiltTo !== undefined ? -(h.stiltTo - h.vFront) : -D; // z nơi bắt đầu phần chìa ra nước
  const veranda = h.row === 'C' ? 1.6 : 0, backZ = -D + veranda;

  /* ---------------- mặt tiền ---------------- */
  for (let f = 0; f < h.floors; f++) {
    const y0 = levels[f]!, y1 = levels[f + 1]!, holes: Hole[] = [];
    if (f === 0) {
      if (h.row === 'A' && h.shop !== 'none') {
        const open: Hole = { x0: -hw + .28, x1: hw - .28, y0, y1: y0 + 2.75 };
        holes.push(open);
        wallWithHoles(wallB, -hw, hw, y0, y1, 0, 1, holes, wallC, .25);
        shopFront(B, h, open, r, signs);
        const sr = signs.shop(h.shop, r.int(0, 2));
        signQuad(B, -hw + .12, hw - .12, y0 + 2.82, Math.min(y1 - .08, y0 + 3.55), .07, sr);
        B.metal.box(0, y0 + 2.8, .04, W - .2, .04, .06, DARK_METAL);
      } else {
        const doorW = Math.min(1.25, W * .38), side = r.chance(.5) ? -1 : 1, dx = side * (hw - doorW / 2 - .35);
        const door: Hole = { x0: dx - doorW / 2, x1: dx + doorW / 2, y0, y1: y0 + 2.15 };
        holes.push(door);
        const wx = -side * Math.min(hw - .75, W * .22), win: Hole = { x0: wx - .5, x1: wx + .5, y0: y0 + 1, y1: y0 + 2.05 };
        if (W > 3.2) holes.push(win);
        wallWithHoles(wallB, -hw, hw, y0, y1, 0, 1, holes, wallC, .2);
        doorLeaf(B, h, door, r);
        if (W > 3.2) { windowPane(B, win, -.12, r.chance(.4)); grille(B.metal, win, -.02, r.chance(.6) ? DARK_METAL : GREEN_METAL); }
        if (h.altar) altar(B, door.x1 + .25 > hw - .1 ? door.x0 - .3 : door.x1 + .25, y0, r);
      }
    } else {
      const balc = h.balcony && h.row === 'A';
      if (balc) {
        const door: Hole = { x0: -Math.min(.95, hw - .3), x1: Math.min(.95, hw - .3), y0: y0 + .05, y1: y0 + 2.35 };
        holes.push(door);
        wallWithHoles(wallB, -hw, hw, y0, y1, 0, 1, holes, wallC, .18);
        windowPane(B, door, -.15, r.chance(.35));
        balcony(B, h, y0, W, r);
      } else {
        const n = W >= 4.3 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const cx = n === 1 ? 0 : (i ? 1 : -1) * W * .24, ww = n === 1 ? Math.min(1.4, W * .45) : Math.min(1.1, W * .32);
          holes.push({ x0: cx - ww / 2, x1: cx + ww / 2, y0: y0 + .95, y1: y0 + 2.25 });
        }
        wallWithHoles(wallB, -hw, hw, y0, y1, 0, 1, holes, wallC, .14);
        for (const w of holes) {
          windowPane(B, w, -.12, r.chance(.4));
          if (h.cage && f === 1) cage(B, w, y0, r); else grille(B.metal, w, -.02, r.pick([DARK_METAL, GREEN_METAL, RUST_METAL, hex('#1f4e79')]));
          if (r.chance(.35) && h.ac) acUnit(B, w.x1 + .5 < hw ? w.x1 + .5 : w.x0 - .5, w.y0 - .45, .02, r);
        }
      }
    }
    // gờ sàn (cornice) giữa các tầng
    if (f > 0) B.concrete.box(0, y0 - .08, .05, W + .02, .16, .14, mix(paint, CONCRETE, .4));
  }

  /* ---------------- tường hông, tường sau ---------------- */
  quadX(sideB, backZ, 0, base, top, -hw, -1, sideC);
  quadX(sideB, backZ, 0, base, top, hw, 1, sideC);
  for (let f = 0; f < h.floors; f++) {
    const y0 = levels[f]!, y1 = levels[f + 1]!, small: Hole = { x0: -.35 + r.range(-.4, .4), x1: .35, y0: y0 + 1.2, y1: y0 + 2.0 };
    small.x1 = small.x0 + .7;
    wallWithHoles(sideB, -hw, hw, y0, y1, backZ, -1, [small], sideC, .12);
    quadZ(r.chance(.4) ? B.glassLit : B.glassDark, small.x0, small.x1, small.y0, small.y1, backZ + .12, -1, WHITE, [0, 0, 1, 0, 1, 1, 0, 1]);
    grille(B.metal, small, backZ - .02, DARK_METAL);
    if (h.ac && r.chance(.6)) { B.props.pushFrame(0, 0, backZ, Math.PI); acUnit(B, r.range(-hw + .5, hw - .5), y0 + 2.2, 0, r, B.props); B.props.pop(); }
  }
  // ống thoát nước mưa ở góc trước
  B.props.cylinder([hw - .12, base, .08], [hw - .12, top, .08], .045, 6, hex('#d9d4c8'));

  /* ---------------- sàn nhà sàn / cột / hiên sau ---------------- */
  if (h.row === 'C') {
    B.wood.box(0, base - .18, -D / 2, W, .18, D, WHITE, { bottom: true });
    for (let z = Math.min(stiltZ + .2, -.4); z > -D; z -= 1.55) for (const x of [-hw + .15, 0, hw - .15]) {
      const wood = r.chance(.5);
      (wood ? B.wood : B.concrete).cylinder([x, -1.6, z], [x, base - .18, z], wood ? .085 : .1, 6, wood ? mix(WHITE, hex('#5d4037'), .4) : CONCRETE, false);
    }
    // bậc thềm trước (từ đường ven kênh lên sàn)
    B.concrete.box(0, PAVE_Y, .32, Math.min(1.6, W * .5), base - PAVE_Y - .02, .45, CONCRETE);
    // hiên sau: lan can + phơi đồ chìa ra mặt nước
    railing(B, -hw + .05, hw - .05, base, -D + .05, r);
    for (const s of [-1, 1] as const) railingX(B, -D, backZ, base, s * (hw - .05));
    if (h.laundry) laundryLine(B, -hw + .2, hw - .2, base + 1.9, -D + .55, r);
    for (let i = 0; i < h.plants; i++) pot(B, r.range(-hw + .3, hw - .3), base, -D + .35, r);
  } else {
    B.concrete.box(0, top - .02, -D / 2, W, .02, D, CONCRETE, {});
  }

  /* ---------------- mái ---------------- */
  roof(B, h, W, D, top, backZ, r);

  /* ---------------- mái hiên tôn trước ---------------- */
  const awY = levels[1]! - (h.row === 'A' ? .05 : .2);
  if (h.awning && !(h.row === 'A' && h.shop !== 'none' && r.chance(.3))) {
    const len = h.row === 'A' ? r.range(.9, 1.4) : r.range(1, 1.7), drop = len * .22;
    const fabricAwning = h.row === 'A' && h.shop !== 'none' && r.chance(.5);
    const ab = fabricAwning ? B.fabric : B.tin, ac = fabricAwning ? r.pick(FABRIC) : hex(r.chance(.5) ? h.roofColor : '#7d8b95');
    ab.quad([-hw + .05, awY - drop, len], [hw - .05, awY - drop, len], [hw - .05, awY, 0], [-hw + .05, awY, 0], ac);
    ab.quad([hw - .05, awY - drop - .02, len], [-hw + .05, awY - drop - .02, len], [-hw + .05, awY - .02, 0], [hw - .05, awY - .02, 0], mix(ac, [0, 0, 0], .3));
    for (const s of [-1, 1]) B.metal.cylinder([s * (hw - .2), awY - .5, 0], [s * (hw - .2), awY - drop, len * .9], .018, 5, DARK_METAL);
  }

  /* ---------------- chi tiết mặt tiền ---------------- */
  // công tơ điện + dây
  if (r.chance(.8)) { const mx = r.range(-hw + .3, hw - .3); B.props.box(mx, base + 2.0, .06, .32, .4, .12, hex('#9e9e9e')); B.wire.cylinder([mx, base + 2.4, .08], [mx + r.range(-.4, .4), awY + .6, .1], .012, 4, DARK_METAL, false); }
  // biển số nhà
  signQuad(B, hw - .55, hw - .25, base + 2.25, base + 2.45, .02, signs.plate(h.id));
  if (h.lantern) { B.props.cylinder([0, awY - .35, .55], [0, awY - .75, .55], .16, 8, RED); B.props.box(0, awY - .8, .55, .05, .12, .05, GOLD); }
  if (h.birdcage) { const bx = r.range(-hw + .4, hw - .4); B.props.cylinder([bx, awY - .65, .4], [bx, awY - .25, .4], .17, 10, hex('#8d6e63'), true, .14); B.wire.cylinder([bx, awY - .25, .4], [bx, awY, .4], .006, 3, DARK_METAL, false); }
  for (let i = 0; i < (h.row === 'C' ? 0 : h.plants); i++) pot(B, r.range(-hw + .3, hw - .3), base, r.range(.25, .55), r);

  for (const k of ['plaster', 'brick', 'tin', 'wood', 'concrete'] as const) B[k].shade = null;
  return { top: top + 1, floorY: base, lots: [{ x0: -hw, x1: hw, z0: -D, z1: 0, top: top + 1 }] };
}

function shopFront(B: Batches, h: House, open: Hole, r: Rng, _signs: SignAtlas): void {
  const depth = 3.2, y0 = open.y0, w = open.x1 - open.x0;
  // nội thất: tường sau/hông màu tối hơn, sàn gạch men, kệ hàng — chỉ đủ tạo chiều sâu nhìn từ hẻm
  const inner = mix(hex(h.paint2), hex('#e0dcd0'), .5);
  quadZ(B.plaster, open.x0, open.x1, y0, open.y1, -depth, 1, mix(inner, [0, 0, 0], .25));
  quadX(B.plaster, -depth, -.25, y0, open.y1, open.x0, 1, mix(inner, [0, 0, 0], .35));
  quadX(B.plaster, -depth, -.25, y0, open.y1, open.x1, -1, mix(inner, [0, 0, 0], .35));
  B.concrete.quad([open.x0, y0 + .01, -.25], [open.x1, y0 + .01, -.25], [open.x1, y0 + .01, -depth], [open.x0, y0 + .01, -depth], hex('#d8d2c4'));
  B.concrete.quad([open.x1, open.y1, -.25], [open.x0, open.y1, -.25], [open.x0, open.y1, -depth], [open.x1, open.y1, -depth], mix(inner, [0, 0, 0], .5));
  // kệ hàng / quầy theo loại quán
  if (h.shop === 'grocery' || h.shop === 'pharmacy' || h.shop === 'phone') {
    for (const x of [open.x0 + .35, open.x1 - .35]) for (let s = 0; s < 4; s++) {
      B.props.box(x, y0 + .3 + s * .5, -1.7, .5, .04, 2.6, hex('#e0e0e0'));
      for (let k = 0; k < 6; k++) B.props.box(x + r.range(-.12, .12), y0 + .34 + s * .5, -.6 - k * .38, .14, r.range(.12, .3), .14, r.pick(FABRIC));
    }
    B.props.box(0, y0, -1.1, w * .5, .9, .55, hex('#f5f5f5'));
  } else if (h.shop === 'cafe' || h.shop === 'rice' || h.shop === 'noodle') {
    B.props.box(open.x0 + .5, y0, -.9, .8, .95, .6, hex('#c0c4c8'));
    B.props.box(open.x0 + .5, y0 + .95, -.9, .3, .45, .3, hex('#e8e8e8')); // tủ kính xe đẩy
  } else if (h.shop === 'repair') {
    for (let k = 0; k < 5; k++) B.props.cylinder([open.x0 + .3 + k * .25, y0 + .3, -2.9], [open.x0 + .3 + k * .25, y0 + .3, -3.08], .28, 10, hex('#202020')); // lốp xe treo
  }
  // cửa cuốn / cửa xếp
  const box = .26;
  B.metal.box(0, open.y1 - .05, .02, w + .1, box, box, mix(hex('#8a9196'), [0, 0, 0], .2));
  if (h.shutter === 'half' || h.shutter === 'down') {
    const yb = h.shutter === 'down' ? y0 : open.y1 - 1.25;
    quadZ(B.shutter, open.x0, open.x1, yb, open.y1 - .05, -.04, 1, hex(r.pick(['#b0b7bb', '#8fa3ad', '#9e9e9e', '#7b8f6a'])));
  } else if (h.shutter === 'gate') grille(B.metal, { x0: open.x0, x1: open.x1, y0, y1: open.y1 - .2 }, -.05, DARK_METAL, .1);
}

function doorLeaf(B: Batches, h: House, door: Hole, r: Rng): void {
  const z = -.16;
  if (h.shutter === 'gate' || h.row !== 'A') {
    // cửa sắt hai cánh sơn xanh/nâu, nửa trên song sắt
    const c = hex(r.pick(['#2e5d4b', '#5d4037', '#37474f', '#1f4e79', '#6d2f2f']));
    quadZ(B.metal, door.x0, door.x1, door.y0, door.y0 + 1.1, z, 1, c);
    grille(B.metal, { x0: door.x0, x1: door.x1, y0: door.y0 + 1.1, y1: door.y1 }, z, c, .1);
    quadZ(B.glassDark, door.x0, door.x1, door.y0 + 1.1, door.y1, z - .25, 1, WHITE, [0, 0, 1, 0, 1, 1, 0, 1]);
    B.metal.box((door.x0 + door.x1) / 2, door.y0, z, .03, door.y1 - door.y0, .04, mix(c, [0, 0, 0], .4));
  } else quadZ(B.shutter, door.x0, door.x1, door.y0, door.y1, z, 1, hex('#9e9e9e'));
}

function balcony(B: Batches, h: House, y0: number, W: number, r: Rng): void {
  const hw = W / 2, depth = r.range(.7, 1.05);
  B.concrete.box(0, y0 - .12, depth / 2, W - .06, .14, depth, mix(hex(h.paint), [0, 0, 0], .1), { bottom: true });
  railing(B, -hw + .05, hw - .05, y0, depth - .04, r, true);
  for (const s of [-1, 1] as const) railingX(B, 0, depth - .04, y0, s * (hw - .05));
  for (let i = 0; i < 2 + r.int(0, 3); i++) pot(B, r.range(-hw + .3, hw - .3), y0, r.range(.25, depth - .2), r);
  if (h.laundry) laundryLine(B, -hw + .2, hw - .2, y0 + 1.95, depth - .25, r);
  // hoa giấy rủ xuống lan can — đặc trưng ban công Sài Gòn
  if (r.chance(.4)) for (let k = 0; k < 4; k++) blob(B.foliage, r.range(-hw + .3, hw - .3), y0 + r.range(.4, 1.1), depth + .05, r.range(.18, .32), hex(r.pick(['#d81b60', '#c2185b', '#e91e63', '#f06292'])), r, 1.2);
}
function railing(B: Batches, x0: number, x1: number, y: number, z: number, r: Rng, ornate = false): void {
  const c = r.pick([DARK_METAL, GREEN_METAL, hex('#1f4e79'), RUST_METAL]);
  B.metal.box((x0 + x1) / 2, y + .95, z, x1 - x0, .05, .05, c);
  B.metal.box((x0 + x1) / 2, y + .12, z, x1 - x0, .04, .04, c);
  const n = Math.round((x1 - x0) / (ornate ? .11 : .14));
  for (let i = 0; i <= n; i++) B.metal.box(x0 + (x1 - x0) * i / n, y + .12, z, .018, .83, .018, c, { top: false, bottom: false });
}
function railingX(B: Batches, z0: number, z1: number, y: number, x: number): void {
  B.metal.box(x, y + .95, (z0 + z1) / 2, .05, .05, Math.abs(z1 - z0), DARK_METAL);
  const n = Math.max(1, Math.round(Math.abs(z1 - z0) / .14));
  for (let i = 0; i <= n; i++) B.metal.box(x, y + .12, z0 + (z1 - z0) * i / n, .018, .83, .018, DARK_METAL, { top: false, bottom: false });
}
/** "chuồng cọp": lồng sắt chìa ra ngoài cửa sổ */
function cage(B: Batches, w: Hole, y0: number, r: Rng): void {
  const d = r.range(.45, .7), c = r.pick([DARK_METAL, GREEN_METAL, RUST_METAL]), x0 = w.x0 - .15, x1 = w.x1 + .15, ya = w.y0 - .35, yb = w.y1 + .2;
  void y0;
  for (let x = x0; x <= x1 + 1e-3; x += .12) { B.metal.box(x, ya, d, .02, yb - ya, .02, c, { top: false, bottom: false }); }
  for (const y of [ya, (ya + yb) / 2, yb]) { B.metal.box((x0 + x1) / 2, y, d, x1 - x0, .03, .03, c); B.metal.box(x0, y, d / 2, .03, .03, d, c); B.metal.box(x1, y, d / 2, .03, .03, d, c); }
  B.tin.quad([x0 - .05, yb + .05, d + .08], [x1 + .05, yb + .05, d + .08], [x1 + .05, yb + .2, -.02], [x0 - .05, yb + .2, -.02], hex('#7d8b95'));
  if (r.chance(.6)) pot(B, (x0 + x1) / 2, ya, d * .6, r);
}
function acUnit(B: Batches, x: number, y: number, z: number, r: Rng, b: GeoBatch = B.props): void {
  b.box(x, y, z + .18, .78, .55, .3, hex(r.pick(['#eceff1', '#e0e0e0', '#cfd8dc'])));
  b.cylinder([x - .12, y + .27, z + .33], [x - .12, y + .27, z + .345], .2, 12, hex('#37474f'));
  B.metal.box(x, y - .05, z + .18, .82, .04, .36, DARK_METAL);
}
function altar(B: Batches, x: number, y: number, r: Rng): void {
  B.props.box(x, y, .22, .42, .48, .32, RED);
  B.props.box(x, y + .48, .22, .46, .05, .36, GOLD);
  for (let i = 0; i < 3; i++) B.props.cylinder([x - .08 + i * .08, y + .5, .3], [x - .08 + i * .08, y + .72, .3], .004, 3, hex('#c62828'), false);
  if (r.chance(.6)) blob(B.foliage, x, y + .62, .2, .09, hex('#fbc02d'), r); // hoa vạn thọ
}
export function pot(B: Batches, x: number, y: number, z: number, r: Rng): void {
  const pr = r.range(.12, .22), ph = pr * 1.2;
  B.props.cylinder([x, y, z], [x, y + ph, z], pr * .75, 10, r.chance(.7) ? TERRACOTTA : hex('#455a64'), true, pr);
  // tán cây = cụm nhiều khối nhỏ lệch nhau (đọc như lá) thay vì một khối lớn
  const g = r.pick(GREENS), size = pr * r.range(1.1, 1.7);
  for (let k = 0; k < 4; k++) blob(B.foliage, x + r.range(-size, size) * .5, y + ph + size * r.range(.5, 1.2), z + r.range(-size, size) * .5, size * r.range(.45, .7), mix(g, WHITE, r.range(-.05, .1)), r, r.range(.8, 1.2));
}
export function laundryLine(B: Batches, x0: number, x1: number, y: number, z: number, r: Rng): void {
  B.wire.cylinder([x0, y, z], [x1, y, z], .006, 3, hex('#e0e0e0'), false);
  for (let x = x0 + .15; x < x1 - .25; x += r.range(.28, .55)) {
    const w = r.range(.25, .55), hh = r.range(.35, .9), c = r.pick(FABRIC), sway = r.range(-.06, .06);
    B.fabric.quad([x, y - hh, z + sway], [x + w, y - hh, z + sway], [x + w, y, z], [x, y, z], c);
  }
}

function roof(B: Batches, h: House, W: number, D: number, top: number, backZ: number, r: Rng): void {
  const hw = W / 2, tin = hex(h.roofColor), zMid = -D / 2;
  void backZ;
  if (h.roof === 'flat') {
    B.concrete.quad([-hw, top, 0], [hw, top, 0], [hw, top, -D], [-hw, top, -D], mix(CONCRETE, [0, 0, 0], .15));
    const pc = hex(h.paint);
    B.plaster.box(0, top, -.08, W, .75, .16, pc);                         // tường chắn mái trước
    B.plaster.box(-hw + .06, top, -D / 2, .12, .45, D, mix(pc, CONCRETE, .5));
    B.plaster.box(hw - .06, top, -D / 2, .12, .45, D, mix(pc, CONCRETE, .5));
    if (h.tank) waterTank(B, r.range(-hw + .7, hw - .7), top, -D * r.range(.55, .8), r);
    // tum thang + mái tôn che phía sau
    if (r.chance(.6)) {
      const tz = -D * .75, tw = Math.min(W - .4, 2.4), td = Math.min(D * .4, 3);
      B.plaster.box(0, top, tz, tw, 2.3, td, mix(pc, CONCRETE, .4));
      B.tin.shed(0, top + 2.3, tz, tw + .3, td + .3, .25, tin);
    }
    if (r.chance(.4)) B.props.cylinder([hw - .5, top, -1], [hw - .5, top + 2.4, -1], .02, 4, DARK_METAL); // ăng-ten
  } else {
    const rise = h.roof === 'tinLean' ? .35 : h.roof === 'tinShed' ? .7 : 1.1;
    const front = h.row === 'C' ? .45 : .35;
    if (h.roof === 'tinGable') {
      B.tin.gable(0, top, zMid, W, D + .2, rise, .25, tin);
      // tam giác hồi
      for (const s of [-1, 1] as const) {
        const b = h.wall === 'plaster' ? B.plaster : B.wood, x = s * hw;
        if (s > 0) b.quad([x, top, -D], [x, top, 0], [x, top + rise, zMid], [x, top + rise, zMid], mix(hex(h.paint), CONCRETE, .3));
        else b.quad([x, top, 0], [x, top, -D], [x, top + rise, zMid], [x, top + rise, zMid], mix(hex(h.paint), CONCRETE, .3));
      }
    } else {
      // mái một mái: cao ở trước, thấp dần ra sau (thoát nước về phía sau/kênh)
      const x0 = -hw - .12, x1 = hw + .12, zf = front, zb = -D - .25;
      B.tin.quad([x1, top + rise, zf], [x0, top + rise, zf], [x0, top, zb], [x1, top, zb], tin);
      B.tin.quad([x0, top + rise - .03, zf], [x1, top + rise - .03, zf], [x1, top - .03, zb], [x0, top - .03, zb], mix(tin, [0, 0, 0], .35));
      const side = h.wall === 'plaster' ? B.plaster : h.wall === 'brick' ? B.brick : B.wood;
      side.quad([hw, top, -D], [hw, top, 0], [hw, top + rise * (D / (D + .25 + front)), 0], [hw, top + rise * (D / (D + .25 + front)), 0], mix(hex(h.paint2), CONCRETE, .5));
      side.quad([-hw, top, 0], [-hw, top, -D], [-hw, top + rise * (D / (D + .25 + front)), 0], [-hw, top + rise * (D / (D + .25 + front)), 0], mix(hex(h.paint2), CONCRETE, .5));
      quadZ(side, -hw, hw, top, top + rise * (D / (D + .25 + front)), 0, 1, mix(hex(h.paint), CONCRETE, .3));
      // lốp xe, gạch chằng mái tôn (chống tốc mái khi mưa bão)
      if (h.roof === 'tinLean' || r.chance(.5)) for (let i = 0; i < r.int(2, 5); i++) {
        const t = r.range(.1, .9), x = r.range(x0 + .4, x1 - .4), z = zf + (zb - zf) * t, y = top + rise * (1 - t) + .08;
        if (r.chance(.5)) B.props.cylinder([x, y, z], [x, y + .16, z], .28, 10, hex('#1b1b1b'));
        else B.props.box(x, y - .04, z, .35, .1, .18, hex('#9a4a32'));
      }
    }
    if (h.tank && r.chance(.6)) waterTank(B, r.range(-hw + .6, hw - .6), top + rise * .5, -D * .5, r);
  }
}
function waterTank(B: Batches, x: number, y: number, z: number, r: Rng): void {
  const inox = r.chance(.6), rad = inox ? .48 : .55;
  const stand = .45;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.metal.box(x + dx! * rad * .6, y, z + dz! * rad * .6, .05, stand, .05, DARK_METAL);
  if (inox) {
    // bồn inox nằm ngang
    B.metal.cylinder([x - .75, y + stand + rad, z], [x + .75, y + stand + rad, z], rad, 16, STEEL);
  } else {
    B.props.cylinder([x, y + stand, z], [x, y + stand + 1.2, z], rad, 14, hex('#1565c0'));
    B.props.cylinder([x, y + stand + 1.2, z], [x, y + stand + 1.32, z], rad * .5, 10, hex('#0d47a1'));
  }
}

/**
 * Chia lô + đặc tả từng căn nhà (dữ liệu thuần, có seed → giống hệt trên mọi máy, test được, không phụ thuộc Babylon).
 * Mỗi căn quay mặt ra hẻm/đường; tầng, vật liệu, ban công, chuồng cọp, mái tôn… chọn theo kiểu dãy:
 *  A — nhà phố mặt tiền: 2–4 tầng, tầng trệt buôn bán, ban công, sơn màu, mái bằng + bồn nước.
 *  B — nhà trong hẻm: 1–3 tầng, tường gạch trần/vá tôn, cửa sắt, chuồng cọp, mái tôn chằng lốp xe.
 *  C — nhà sàn ven kênh: sàn gỗ trên cột, vách ván/tôn, hiên sau treo đồ ra mặt nước.
 */
import { Rng } from '@vn/shared';
import { ALLEYS, JETTY, LANE_1, LANE_2, ROW_A, ROW_B, ROW_C, SITE, STILT_REACH } from './site';

export type Row = 'A' | 'B' | 'C';
export type WallKind = 'plaster' | 'brick' | 'tin' | 'wood';
export type RoofKind = 'flat' | 'tinShed' | 'tinGable' | 'tinLean';
export type Shop = 'none' | 'grocery' | 'cafe' | 'rice' | 'repair' | 'barber' | 'noodle' | 'pharmacy' | 'phone' | 'tailor';

export interface House {
  id: number; row: Row;
  /** khung KHU: mép trước giữa nhà (u), độ sâu trước/sau theo v */
  u: number; width: number; vFront: number; vBack: number;
  /** +1: mặt tiền quay về phía bắc (v nhỏ), −1: quay về phía nam */
  facing: 1 | -1;
  floors: number; groundH: number; floorH: number;
  wall: WallKind; paint: string; paint2: string; grime: number;
  roof: RoofKind; roofColor: string;
  shop: Shop; shutter: 'up' | 'half' | 'down' | 'gate';
  balcony: boolean; cage: boolean; awning: boolean; tank: boolean; ac: number; plants: number; laundry: boolean;
  /** nhà sàn: phần sau chìa ra mặt nước tới v này */
  stiltTo?: number;
  /** nhà của nhân vật chính */
  home?: boolean;
  lantern: boolean; altar: boolean; birdcage: boolean;
}

const PAINTS = ['#e8d38a', '#d9c27a', '#9ec9c0', '#7fb2b5', '#e2a7a0', '#d98f6a', '#efe6cf', '#c8d4a0', '#a9c3d9', '#f0c37a', '#dcb7d6', '#bfc6c9'];
const TIN = ['#5f87a6', '#8a4a3c', '#9aa2a6', '#6b7a5f', '#a85a3c', '#7d8b95'];
const SHOPS: Shop[] = ['grocery', 'cafe', 'rice', 'repair', 'barber', 'noodle', 'pharmacy', 'phone', 'tailor'];

/** các đoạn u của một dãy, bỏ chỗ hẻm dọc cắt qua */
function segments(gaps: readonly { u: number; width: number }[], uMin: number, uMax: number): [number, number][] {
  const out: [number, number][] = []; let a = uMin;
  for (const g of [...gaps].sort((x, y) => x.u - y.u)) { const l = g.u - g.width / 2, r = g.u + g.width / 2; if (l > a + .5) out.push([a, l]); a = Math.max(a, r); }
  if (uMax > a + .5) out.push([a, uMax]);
  return out;
}
/** chia đoạn thành các mặt tiền 3–5,2 m (lô nhà ống Việt Nam) */
function frontages(rng: Rng, a: number, b: number, min: number, max: number): [number, number][] {
  const out: [number, number][] = []; let x = a;
  if (b - a < 2.6) return out; // khe đất quá hẹp: để trống (lối thoát hiểm/khe giữa hai nhà)
  // mỗi lô ∈ [min, max]; phần còn lại luôn ≥ min (nếu không đủ chỗ cho hai lô thì chia đôi phần cuối)
  while (b - x >= 2 * min) {
    let w = rng.range(min, max);
    if (b - x - w < min) w = (b - x) / 2;
    out.push([x, x + w]); x += w;
  }
  out.push([x, b]);
  return out;
}

export interface Layout { houses: House[]; spawn: { u: number; v: number; yaw: number } }

export function buildLayout(seed = SITE.seed): Layout {
  const rng = new Rng(seed), houses: House[] = [];
  let id = 0;
  const add = (h: Omit<House, 'id'>) => houses.push({ ...h, id: id++ });

  // Dãy A — nhà phố mặt tiền đường
  for (const [a, b] of segments(ALLEYS, SITE.uMin, SITE.uMax)) for (const [u0, u1] of frontages(rng.fork(Math.round(a * 10)), a, b, 3.4, 5.2)) {
    const r = rng.fork(id * 7919 + 1), floors = r.int(2, 4);
    add({ row: 'A', u: (u0 + u1) / 2, width: u1 - u0 - .04, vFront: ROW_A.v0, vBack: ROW_A.v1, facing: 1,
      floors, groundH: 3.7, floorH: 3.25, wall: 'plaster', paint: r.pick(PAINTS), paint2: r.pick(PAINTS), grime: r.range(.25, .7),
      roof: r.chance(.55) ? 'flat' : 'tinShed', roofColor: r.pick(TIN),
      shop: r.chance(.75) ? r.pick(SHOPS) : 'none', shutter: r.pick(['up', 'up', 'half', 'down'] as const),
      balcony: r.chance(.75), cage: r.chance(.25), awning: r.chance(.7), tank: r.chance(.8), ac: r.int(0, 3), plants: r.int(1, 5), laundry: r.chance(.5),
      lantern: r.chance(.25), altar: r.chance(.5), birdcage: r.chance(.15) });
  }
  // Dãy B — nhà trong hẻm, mặt tiền quay ra hẻm ngang 1 (phía bắc)
  for (const [a, b] of segments(ALLEYS, SITE.uMin, SITE.uMax)) for (const [u0, u1] of frontages(rng.fork(Math.round(a * 13) + 3), a, b, 3.0, 4.6)) {
    const r = rng.fork(id * 6007 + 2), floors = r.chance(.2) ? 1 : r.int(2, 3);
    const wall: House['wall'] = r.pick(['plaster', 'plaster', 'brick', 'brick', 'tin']);
    add({ row: 'B', u: (u0 + u1) / 2, width: u1 - u0 - .04, vFront: LANE_1.v + LANE_1.width / 2, vBack: ROW_B.v1, facing: 1,
      floors, groundH: 3.1, floorH: 2.9, wall, paint: r.pick(PAINTS), paint2: r.pick(PAINTS), grime: r.range(.5, .95),
      roof: r.pick(['tinShed', 'tinGable', 'tinLean', 'flat'] as const), roofColor: r.pick(TIN),
      shop: r.chance(.15) ? r.pick(['grocery', 'repair', 'cafe'] as const) : 'none', shutter: r.pick(['gate', 'gate', 'half', 'down'] as const),
      balcony: r.chance(.35), cage: r.chance(.5), awning: r.chance(.6), tank: r.chance(.5), ac: r.int(0, 1), plants: r.int(0, 4), laundry: r.chance(.7),
      lantern: r.chance(.2), altar: r.chance(.6), birdcage: r.chance(.25) });
  }
  // Dãy C — nhà sàn, mặt tiền quay ra đường ven kênh, phần sau trên cột chìa ra mặt nước
  const jetty = { u: JETTY.u, width: JETTY.width + 1.2 };
  for (const [a, b] of segments([jetty], SITE.uMin, SITE.uMax)) for (const [u0, u1] of frontages(rng.fork(Math.round(a * 17) + 5), a, b, 3.2, 5.0)) {
    const r = rng.fork(id * 4001 + 3), u = (u0 + u1) / 2, bank = SITE.bank(u);
    add({ row: 'C', u, width: u1 - u0 - .1, vFront: ROW_C.v0, vBack: bank + r.range(STILT_REACH * .55, STILT_REACH), facing: 1,
      floors: r.chance(.45) ? 2 : 1, groundH: 2.9, floorH: 2.6, wall: r.pick(['wood', 'wood', 'tin', 'plaster'] as const), paint: r.pick(PAINTS), paint2: r.pick(PAINTS), grime: r.range(.6, 1),
      roof: r.pick(['tinGable', 'tinShed', 'tinLean'] as const), roofColor: r.pick(TIN),
      shop: 'none', shutter: r.pick(['gate', 'down', 'half'] as const),
      balcony: false, cage: r.chance(.3), awning: r.chance(.75), tank: r.chance(.3), ac: 0, plants: r.int(0, 3), laundry: r.chance(.85),
      stiltTo: bank, lantern: r.chance(.3), altar: r.chance(.5), birdcage: r.chance(.2) });
  }
  // Nhà của nhân vật: căn nhà sàn sát phía đông cầu tàu
  const home = houses.filter(h => h.row === 'C' && h.u > JETTY.u).sort((x, y) => x.u - y.u)[0];
  if (home) Object.assign(home, { home: true, floors: 1, wall: 'wood', shutter: 'gate', laundry: true, plants: 2, lantern: true, altar: true });
  // Spawn: đứng trên cầu tàu, nhìn về phía hẻm chính (bắc)
  return { houses, spawn: { u: JETTY.u, v: JETTY.vFrom + 2.2, yaw: 0 } };
}

export { ALLEYS, LANE_1, LANE_2, JETTY };

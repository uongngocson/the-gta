import { describe, expect, it } from 'vitest';
import { buildLayout } from '../src/layout';
import { DistrictCollision } from '../src/collision';
import { ALLEYS, JETTY, LANE_1, LANE_2, PAVE_Y, SITE, localToSite, siteToLocal } from '../src/site';

describe('khung toạ độ khu', () => {
  it('khu ↔ cục bộ đảo ngược nhau', () => {
    for (const [u, v] of [[0, 0], [-40, 7], [43, 50], [12.3, -3]]) {
      const l = siteToLocal(u!, v!), s = localToSite(l.x, l.z);
      expect(s.u).toBeCloseTo(u!, 6); expect(s.v).toBeCloseTo(v!, 6);
    }
  });
  it('gốc khu nằm trên tim đường Tôn Thất Thuyết (dữ liệu roads-20261120)', () => {
    // đoạn (637,5; −2138,7) → (729,0; −2130,6): tim đường tại x = 683,25 có z ≈ −2134,65
    const t = (683.25 - 637.5) / (729 - 637.5), z = -2138.7 + t * (-2130.6 + 2138.7);
    expect(SITE.originZ).toBeCloseTo(z, 1);
  });
});

describe('bố cục có seed', () => {
  it('tất định: hai lần sinh giống hệt', () => {
    expect(JSON.stringify(buildLayout())).toBe(JSON.stringify(buildLayout()));
  });
  it('đủ ba dãy nhà, đúng một nhà của nhân vật, không lô nào chồng hẻm', () => {
    const { houses } = buildLayout();
    for (const row of ['A', 'B', 'C'] as const) expect(houses.filter(h => h.row === row).length).toBeGreaterThan(8);
    expect(houses.filter(h => h.home).length).toBe(1);
    for (const h of houses) {
      expect(h.width).toBeGreaterThan(2.1);
      if (h.row !== 'C') for (const a of ALLEYS) expect(Math.abs(h.u - a.u)).toBeGreaterThanOrEqual(h.width / 2 + a.width / 2 - .05);
    }
  });
  it('nhà sàn chìa ra quá bờ kênh', () => {
    for (const h of buildLayout().houses.filter(x => x.row === 'C')) expect(h.vBack).toBeGreaterThan(SITE.bank(h.u) + 4);
  });
});

describe('va chạm khu', () => {
  const { houses } = buildLayout();
  const col = new DistrictCollision(Math.max(...houses.map(h => h.vBack)) + 3);
  for (const h of houses) col.addSolid({ u0: h.u - h.width / 2, u1: h.u + h.width / 2, v0: h.vFront, v1: h.vBack }, 0, 10);
  col.addFloor({ u0: JETTY.u - 1.3, u1: JETTY.u + 1.3, v0: JETTY.vFrom, v1: SITE.bank(JETTY.u) + JETTY.reach }, JETTY.deckY);
  const at = (u: number, v: number) => siteToLocal(u, v);

  it('đứng được giữa hẻm chính và các hẻm ngang', () => {
    for (const [u, v] of [[ALLEYS[1]!.u, 12], [ALLEYS[1]!.u, 24], [0, LANE_1.v], [-30, LANE_2.v]]) {
      const p = at(u!, v!); expect(col.floor(p.x, p.z, PAVE_Y, .3)).toBeCloseTo(PAVE_Y, 3);
    }
  });
  it('không đi xuyên nhà', () => {
    const h = houses.find(x => x.row === 'B')!, p = at(h.u, (h.vFront + h.vBack) / 2);
    expect(col.floor(p.x, p.z, PAVE_Y, .3)).toBeNull();
  });
  it('không bước xuống kênh, nhưng đi được trên cầu tàu', () => {
    const water = at(JETTY.u + 5, SITE.bank(JETTY.u + 5) + 12);
    expect(col.floor(water.x, water.z, PAVE_Y, .3)).toBeNull();
    const deck = at(JETTY.u, SITE.bank(JETTY.u) + 3);
    expect(col.floor(deck.x, deck.z, JETTY.deckY, .3)).toBeCloseTo(JETTY.deckY, 3);
  });
  it('camera: trong nhà là khối rắn, giữa hẻm trên cao thì trống', () => {
    const h = houses.find(x => x.row === 'A')!, inside = at(h.u, (h.vFront + h.vBack) / 2);
    expect(col.solid(inside.x, 3, inside.z, .2)).toBe(true);
    const air = at(ALLEYS[1]!.u, 14);
    expect(col.solid(air.x, 2.5, air.z, .2)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { CollisionGrid, BuildingMasks, FloatingOrigin } from '../src/index';
import { geoProject, geoUnproject, HCM_FRAME } from '@vn/shared';

describe('hệ toạ độ', () => {
  it('Bến Thành là gốc khung cục bộ; project/unproject khứ hồi < 1 mm', () => {
    const p = geoProject(10.7725, 106.698);
    expect(p.x).toBeCloseTo(HCM_FRAME.x, 6);
    const g = geoUnproject(p.x + 1234.5, p.y - 987.6), q = geoProject(g.lat, g.lon);
    expect(q.x).toBeCloseTo(p.x + 1234.5, 3); expect(q.y).toBeCloseTo(p.y - 987.6, 3);
  });
});

describe('XCOL', () => {
  const index = { leaf: 8, minX: 0, minY: 0, nx: 2, ny: 1, res: 1, pattern: 'tiles/col/{x}_{y}.bin' };
  const cell = (x0: number, h: number) => {
    const buf = new ArrayBuffer(32 + 2 * 64), dv = new DataView(buf);
    dv.setUint32(0, 0x4C4F4358, true); dv.setUint8(4, 1); dv.setFloat64(8, x0, true); dv.setFloat64(16, 0, true); dv.setFloat32(24, 1, true); dv.setUint16(28, 8, true); dv.setUint16(30, 8, true);
    new Uint16Array(buf, 32).fill(h * 10); return buf;
  };
  it('ô chưa tải là UNKNOWN (∞), sau khi tải trả chiều cao', async () => {
    const grid = new CollisionGrid(index, async p => (p.includes('0_0') ? cell(0, 0) : cell(8, 12)));
    expect(grid.footprint(4, 4, .3)).toBe(Infinity);
    grid.want(8, 4, 8); await new Promise(r => setTimeout(r, 10));
    expect(grid.footprint(4, 4, .3)).toBe(0);
    expect(grid.footprint(12, 4, .3)).toBeCloseTo(12);
  });
});

describe('mask & floating origin', () => {
  it('mask trừ origin, giữ hướng', () => {
    const m = new BuildingMasks(); m.set([{ x: 100, z: 50, ux: 1, uz: 0, w: 10, d: 4 }]); m.setOrigin(60, 20);
    expect([...m.a.slice(0, 4)]).toEqual([40, 30, 1, 0]); expect(m.b[0]).toBe(5); expect(m.count).toBe(1);
  });
  it('origin dời theo bước lưới khi vượt ngưỡng', () => {
    const o = new FloatingOrigin(1000, 500); const shifts: number[] = [];
    o.onShift((x, z) => shifts.push(x, z));
    o.update(900, 0); expect(shifts).toEqual([]);
    o.update(1200, -2600); expect(shifts).toEqual([1000, -2500]);
  });
});

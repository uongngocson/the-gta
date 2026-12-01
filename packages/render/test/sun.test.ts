import { describe, expect, it } from 'vitest';
import { sunPosition } from '../src/sun';

const deg = (r: number) => r * 180 / Math.PI;
describe('mặt trời TP.HCM', () => {
  it('trưa 21/3: gần thiên đỉnh (≈ 79° = 90 − 10,77)', () => {
    const s = sunPosition(80, 12.1);
    expect(deg(s.elevation)).toBeGreaterThan(75); expect(deg(s.elevation)).toBeLessThan(81);
  });
  it('cuối tháng 11: mọc hướng đông nam, lặn hướng tây nam', () => {
    const am = sunPosition(333, 7.5), pm = sunPosition(333, 16.5);
    expect(deg(am.azimuth)).toBeGreaterThan(100); expect(deg(am.azimuth)).toBeLessThan(140);
    expect(deg(pm.azimuth)).toBeGreaterThan(220); expect(deg(pm.azimuth)).toBeLessThan(260);
    expect(am.dir.x).toBeGreaterThan(0); expect(pm.dir.x).toBeLessThan(0);
  });
  it('nửa đêm dưới đường chân trời', () => { expect(sunPosition(333, 0).elevation).toBeLessThan(0); });
});

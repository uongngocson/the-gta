/**
 * Lưới va chạm 0,25 m của khu (khung KHU u, v): sàn đứng được + đỉnh khối rắn. Truy vấn O(ô dưới đĩa), không
 * cấp phát — cùng triết lý với XCOL của atlas, nhưng chi tiết hơn 16 lần (hẻm 1,5 m vẫn đi lọt).
 * Cài đặt WalkOverride: trong vùng khu, voxel nhà atlas (đã ẩn) và polygon nước được thay bằng dữ liệu này.
 */
import type { WalkOverride } from '@vn/world';
import { localToSite, PAVE_Y, SITE, WATER_Y } from './site';

const RES = 0.25;
export interface Rect { u0: number; u1: number; v0: number; v1: number }

export class DistrictCollision implements WalkOverride {
  readonly u0 = SITE.uMin - 1; readonly v0 = 3.4; readonly u1: number; readonly v1: number;
  readonly nu: number; readonly nv: number;
  /** sàn (NaN = không đứng được: nước, khoảng trống) */
  readonly floorY: Float32Array;
  /** đỉnh khối rắn trong ô (0 = không có) và đáy khối (để camera đi dưới mái hiên/sàn nhà sàn) */
  readonly solidTop: Float32Array; readonly solidBottom: Float32Array;

  constructor(vMax: number, readonly step = 0.4) {
    this.u1 = SITE.uMax + 1; this.v1 = vMax;
    this.nu = Math.ceil((this.u1 - this.u0) / RES); this.nv = Math.ceil((this.v1 - this.v0) / RES);
    const n = this.nu * this.nv;
    this.floorY = new Float32Array(n).fill(NaN); this.solidTop = new Float32Array(n); this.solidBottom = new Float32Array(n).fill(Infinity);
    // mặc định: đất liền có sàn PAVE_Y; từ bờ kênh trở ra là nước
    for (let j = 0; j < this.nv; j++) for (let i = 0; i < this.nu; i++) {
      const u = this.u0 + (i + .5) * RES, v = this.v0 + (j + .5) * RES;
      if (v < SITE.bank(u) - .1) this.floorY[j * this.nu + i] = PAVE_Y;
    }
  }
  private each(r: Rect, fn: (k: number) => void): void {
    const i0 = Math.max(0, Math.floor((Math.min(r.u0, r.u1) - this.u0) / RES)), i1 = Math.min(this.nu - 1, Math.floor((Math.max(r.u0, r.u1) - this.u0) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(r.v0, r.v1) - this.v0) / RES)), j1 = Math.min(this.nv - 1, Math.floor((Math.max(r.v0, r.v1) - this.v0) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * this.nu + i);
  }
  /** khối rắn (nhà, cột, xe đậu…): không đứng/xuyên được từ y0 tới y1 */
  addSolid(r: Rect, y0: number, y1: number): void {
    this.each(r, k => { if (y1 > this.solidTop[k]!) this.solidTop[k] = y1; if (y0 < this.solidBottom[k]!) this.solidBottom[k] = y0; });
  }
  /** sàn đi lại (cầu tàu, bậc thềm…) */
  addFloor(r: Rect, y: number): void { this.each(r, k => { const f = this.floorY[k]!; this.floorY[k] = Number.isNaN(f) ? y : Math.max(f, y); }); }

  covers(x: number, z: number, r: number): boolean {
    const { u, v } = localToSite(x, z);
    return u + r > this.u0 && u - r < this.u1 && v + r > this.v0 && v - r < this.v1;
  }
  floor(x: number, z: number, y: number, r: number): number | null {
    const { u, v } = localToSite(x, z);
    let best = -Infinity;
    const i0 = Math.floor((u - r - this.u0) / RES), i1 = Math.floor((u + r - this.u0) / RES);
    const j0 = Math.floor((v - r - this.v0) / RES), j1 = Math.floor((v + r - this.v0) / RES);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      // ô ngoài lưới: phía đường (v nhỏ) là vỉa hè atlas phẳng; phía khác coi như chặn
      if (i < 0 || i >= this.nu || j >= this.nv) return null;
      if (j < 0) { best = Math.max(best, PAVE_Y); continue; }
      const cu = this.u0 + (i + .5) * RES, cv = this.v0 + (j + .5) * RES, du = Math.max(Math.abs(cu - u) - RES / 2, 0), dv = Math.max(Math.abs(cv - v) - RES / 2, 0);
      if (du * du + dv * dv > r * r) continue;
      const k = j * this.nu + i, top = this.solidTop[k]!;
      if (top > 0 && top > y + this.step && this.solidBottom[k]! < y + 1.7) return null; // va vào khối rắn (trừ khi chui dưới được)
      const f = this.floorY[k]!;
      if (Number.isNaN(f)) return null;
      if (f > y + this.step) return null;
      if (f > best) best = f;
    }
    return best === -Infinity ? null : best;
  }
  solid(x: number, y: number, z: number, r: number): boolean {
    const { u, v } = localToSite(x, z);
    const i0 = Math.floor((u - r - this.u0) / RES), i1 = Math.floor((u + r - this.u0) / RES);
    const j0 = Math.floor((v - r - this.v0) / RES), j1 = Math.floor((v + r - this.v0) / RES);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i < 0 || i >= this.nu || j < 0 || j >= this.nv) continue;
      const k = j * this.nu + i;
      if (this.solidTop[k]! > y && this.solidBottom[k]! < y) return true;
      const f = this.floorY[k]!;
      if (y < (Number.isNaN(f) ? WATER_Y : f) - .02) return true;
    }
    return false;
  }
  get cells(): number { return this.nu * this.nv; }
}

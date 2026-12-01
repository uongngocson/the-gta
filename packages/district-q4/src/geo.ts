/**
 * Bộ dựng hình học gộp (một batch = một vật liệu = một draw call). Mọi khối của cả khu được gộp vào ~12 batch
 * thay vì hàng nghìn mesh → hiệu năng ổn định kể cả trên GPU tầm trung.
 *
 * Toạ độ: không gian KHU (X dọc đường Tôn Thất Thuyết, Y lên, Z hướng bắc = −v). UV theo mét thế giới (texel density
 * đồng đều, không giãn texture) — mỗi vật liệu tự định nghĩa bao nhiêu mét ứng với một lần lặp texture.
 * Có ngăn xếp phép biến đổi (đặt chi tiết theo khung cục bộ của từng căn nhà).
 */
import { Matrix, Mesh, Vector3, VertexData, type Scene } from '@babylonjs/core';

export type RGB = readonly [number, number, number];
const T = Vector3.Zero(), N = Vector3.Zero();

export class GeoBatch {
  readonly pos: number[] = []; readonly nrm: number[] = []; readonly uv: number[] = []; readonly col: number[] = []; readonly idx: number[] = [];
  private stack: Matrix[] = [Matrix.Identity()];
  /** số mét ứng với 1 lần lặp texture */
  /** hệ số sáng theo độ cao thế giới của đỉnh (AO/ẩm chân tường giả, gần như miễn phí) — null = tắt */
  shade: ((y: number) => number) | null = null;
  constructor(readonly name: string, readonly texMeters = 2) {}
  get m(): Matrix { return this.stack[this.stack.length - 1]!; }
  push(local: Matrix): void { this.stack.push(local.multiply(this.m)); }
  pop(): void { if (this.stack.length > 1) this.stack.pop(); }
  /** đặt khung: tịnh tiến (x, y, z) + xoay yaw quanh trục đứng */
  pushFrame(x: number, y: number, z: number, yaw = 0): void { this.push(Matrix.RotationY(yaw).multiply(Matrix.Translation(x, y, z))); }
  get vertexCount(): number { return this.pos.length / 3; }
  /** tam giác (i, j, k) tự đảo chiều để mặt trước quay theo pháp tuyến đỉnh i (quy ước mặt trước của Babylon) */
  tri(i: number, j: number, k: number): void {
    const P = this.pos, ax = P[j * 3]! - P[i * 3]!, ay = P[j * 3 + 1]! - P[i * 3 + 1]!, az = P[j * 3 + 2]! - P[i * 3 + 2]!;
    const bx = P[k * 3]! - P[i * 3]!, by = P[k * 3 + 1]! - P[i * 3 + 1]!, bz = P[k * 3 + 2]! - P[i * 3 + 2]!;
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const nn = this.nrm, d = cx * nn[i * 3]! + cy * nn[i * 3 + 1]! + cz * nn[i * 3 + 2]!;
    // quy ước Babylon (xem MeshBuilder.CreatePlane): mặt trước khi tích có hướng (j−i)×(k−i) NGƯỢC pháp tuyến
    if (d <= 0) this.idx.push(i, j, k); else this.idx.push(i, k, j);
  }
  get triangleCount(): number { return this.idx.length / 3; }
  /** tam giác phẳng có pháp tuyến hướng RA XA điểm tâm (cx, cy, cz) — dùng cho khối tròn (bụi cây, đá) */
  triOut(a: readonly number[], b: readonly number[], c: readonly number[], center: readonly number[], col: RGB): void {
    let nx = (b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!);
    let ny = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!);
    let nz = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    const mx = (a[0]! + b[0]! + c[0]!) / 3 - center[0]!, my = (a[1]! + b[1]! + c[1]!) / 3 - center[1]!, mz = (a[2]! + b[2]! + c[2]!) / 3 - center[2]!;
    if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const s = 1 / this.texMeters;
    const i = this.vertex(a[0]!, a[1]!, a[2]!, nx, ny, nz, a[0]! * s, a[1]! * s, col), j = this.vertex(b[0]!, b[1]!, b[2]!, nx, ny, nz, b[0]! * s, b[1]! * s, col), k = this.vertex(c[0]!, c[1]!, c[2]!, nx, ny, nz, c[0]! * s, c[1]! * s, col);
    this.tri(i, j, k);
  }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: RGB, a = 1): number {
    Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, this.m, T);
    Vector3.TransformNormalFromFloatsToRef(nx, ny, nz, this.m, N); N.normalize();
    const k = this.shade ? this.shade(T.y) : 1;
    this.pos.push(T.x, T.y, T.z); this.nrm.push(N.x, N.y, N.z); this.uv.push(u, v); this.col.push(c[0] * k, c[1] * k, c[2] * k, a);
    return this.pos.length / 3 - 1;
  }
  /**
   * Tứ giác phẳng p0→p1→p2→p3 (ngược kim đồng hồ khi nhìn từ phía pháp tuyến). UV tính theo mét trong mặt phẳng:
   * u dọc cạnh p0→p1, v dọc p0→p3 (hoặc truyền uv tuỳ chỉnh).
   */
  quad(p0: readonly number[], p1: readonly number[], p2: readonly number[], p3: readonly number[], c: RGB, uvs?: readonly number[], a = 1): void {
    const ex = [p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!], ey = [p3[0]! - p0[0]!, p3[1]! - p0[1]!, p3[2]! - p0[2]!];
    // đỉnh liệt kê NGƯỢC chiều kim đồng hồ khi nhìn từ phía ngoài ⇒ pháp tuyến ngoài = ey × ex (hệ tay trái của Babylon)
    let nx = ey[1]! * ex[2]! - ey[2]! * ex[1]!, ny = ey[2]! * ex[0]! - ey[0]! * ex[2]!, nz = ey[0]! * ex[1]! - ey[1]! * ex[0]!;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const s = 1 / this.texMeters, lu = Math.hypot(ex[0]!, ex[1]!, ex[2]!) * s, lv = Math.hypot(ey[0]!, ey[1]!, ey[2]!) * s;
    // gốc UV theo vị trí thế giới để các mặt kề nhau không lặp cùng một vùng texture
    const ou = (p0[0]! + p0[2]!) * s * .37, ov = p0[1]! * s;
    const uv = uvs ?? [ou, ov, ou + lu, ov, ou + lu, ov + lv, ou, ov + lv];
    const i0 = this.vertex(p0[0]!, p0[1]!, p0[2]!, nx, ny, nz, uv[0]!, uv[1]!, c, a), i1 = this.vertex(p1[0]!, p1[1]!, p1[2]!, nx, ny, nz, uv[2]!, uv[3]!, c, a);
    const i2 = this.vertex(p2[0]!, p2[1]!, p2[2]!, nx, ny, nz, uv[4]!, uv[5]!, c, a), i3 = this.vertex(p3[0]!, p3[1]!, p3[2]!, nx, ny, nz, uv[6]!, uv[7]!, c, a);
    this.idx.push(i0, i1, i2, i0, i2, i3); // cùng quy ước với MeshBuilder.CreatePlane
  }
  /** hộp căn theo trục (khung hiện tại), tâm đáy (x, y0, z), kích thước sx × sy × sz; faces: bỏ mặt bằng cờ */
  box(x: number, y0: number, z: number, sx: number, sy: number, sz: number, c: RGB, faces: Partial<Record<'top' | 'bottom' | 'px' | 'nx' | 'pz' | 'nz', boolean>> = {}): void {
    const x0 = x - sx / 2, x1 = x + sx / 2, z0 = z - sz / 2, z1 = z + sz / 2, y1 = y0 + sy;
    if (faces.pz !== false) this.quad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], c);
    if (faces.nz !== false) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], c);
    if (faces.px !== false) this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], c);
    if (faces.nx !== false) this.quad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], c);
    if (faces.top !== false) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], c);
    if (faces.bottom === true) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], c);
  }
  /** trụ tròn từ a → b, bán kính r, n cạnh (không nắp nếu caps=false) */
  cylinder(a: readonly number[], b: readonly number[], r: number, n: number, c: RGB, caps = true, r2 = r): void {
    const d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
    const w = [d[0]! / len, d[1]! / len, d[2]! / len];
    const up = Math.abs(w[1]!) < .95 ? [0, 1, 0] : [1, 0, 0];
    let u = [up[1]! * w[2]! - up[2]! * w[1]!, up[2]! * w[0]! - up[0]! * w[2]!, up[0]! * w[1]! - up[1]! * w[0]!];
    const ul = Math.hypot(u[0]!, u[1]!, u[2]!); u = u.map(x => x / ul);
    const v = [w[1]! * u[2]! - w[2]! * u[1]!, w[2]! * u[0]! - w[0]! * u[2]!, w[0]! * u[1]! - w[1]! * u[0]!];
    const base = this.vertexCount, s = 1 / this.texMeters;
    for (let i = 0; i <= n; i++) {
      const t = i / n * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
      const nx = u[0]! * cs + v[0]! * sn, ny = u[1]! * cs + v[1]! * sn, nz = u[2]! * cs + v[2]! * sn;
      this.vertex(a[0]! + nx * r, a[1]! + ny * r, a[2]! + nz * r, nx, ny, nz, i / n * Math.PI * 2 * r * s, 0, c);
      this.vertex(b[0]! + nx * r2, b[1]! + ny * r2, b[2]! + nz * r2, nx, ny, nz, i / n * Math.PI * 2 * r * s, len * s, c);
    }
    for (let i = 0; i < n; i++) { const k = base + i * 2; this.tri(k, k + 1, k + 3); this.tri(k, k + 3, k + 2); }
    if (caps) for (const [p, rr, sign] of [[a, r, -1], [b, r2, 1]] as const) {
      const center = this.vertex(p[0]!, p[1]!, p[2]!, w[0]! * sign, w[1]! * sign, w[2]! * sign, .5, .5, c), first = this.vertexCount;
      for (let i = 0; i <= n; i++) {
        const t = i / n * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
        this.vertex(p[0]! + (u[0]! * cs + v[0]! * sn) * rr, p[1]! + (u[1]! * cs + v[1]! * sn) * rr, p[2]! + (u[2]! * cs + v[2]! * sn) * rr, w[0]! * sign, w[1]! * sign, w[2]! * sign, .5 + cs * .5, .5 + sn * .5, c);
      }
      for (let i = 0; i < n; i++) this.tri(center, first + i, first + i + 1);
    }
  }
  /** ống mảnh dọc polyline (dây điện, ống nước) — mặt cắt n cạnh, không nắp */
  tube(points: readonly (readonly number[])[], r: number, n: number, c: RGB): void {
    for (let i = 0; i + 1 < points.length; i++) this.cylinder(points[i]!, points[i + 1]!, r, n, c, false);
  }
  /** mái dốc hai mái (gable) trên hộp sx × sz, sống mái dọc trục X, cao thêm rise */
  gable(x: number, y0: number, z: number, sx: number, sz: number, rise: number, overhang: number, c: RGB): void {
    const x0 = x - sx / 2 - overhang, x1 = x + sx / 2 + overhang, z0 = z - sz / 2 - overhang, z1 = z + sz / 2 + overhang, yr = y0 + rise;
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, yr, z], [x0, yr, z], c);
    this.quad([x1, y0, z1], [x0, y0, z1], [x0, yr, z], [x1, yr, z], c);
  }
  /** mái dốc một phía (mái tôn chái): cao ở cạnh z1, thấp ở z0 */
  shed(x: number, yLow: number, z: number, sx: number, sz: number, rise: number, c: RGB, overhang = .15): void {
    const x0 = x - sx / 2 - overhang, x1 = x + sx / 2 + overhang, z0 = z - sz / 2 - overhang, z1 = z + sz / 2;
    this.quad([x0, yLow, z0], [x1, yLow, z0], [x1, yLow + rise, z1], [x0, yLow + rise, z1], c);
    this.quad([x1, yLow - .03, z0], [x0, yLow - .03, z0], [x0, yLow + rise - .03, z1], [x1, yLow + rise - .03, z1], c); // mặt dưới
  }
  toMesh(scene: Scene, name = this.name): Mesh | null {
    if (!this.idx.length) return null;
    const mesh = new Mesh(name, scene), vd = new VertexData();
    vd.positions = this.pos; vd.normals = this.nrm; vd.uvs = this.uv; vd.colors = this.col;
    vd.indices = this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx);
    vd.applyToMesh(mesh, false);
    mesh.isPickable = false;
    return mesh;
  }
}

/** Màu sRGB hex → tuyến tính (vertex color nhân với albedo trong không gian tuyến tính của PBR) */
export function hex(h: string, mul = 1): RGB {
  const n = parseInt(h.replace('#', ''), 16), f = (v: number) => { const c = v / 255; return Math.pow(c, 2.2) * mul; };
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
}
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

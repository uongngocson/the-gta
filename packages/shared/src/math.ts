export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Chuẩn hoá góc về (−π, π]. */
export const wrapAngle = (a: number): number => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
/** Hệ số nội suy độc lập frame-rate: tiến về đích với "thời gian bán rã" halfLife (giây). */
export const damp = (halfLife: number, dt: number): number => (halfLife <= 0 ? 1 : 1 - Math.pow(2, -dt / halfLife));
/** Lò xo tới hạn (critically damped) — mượt, không vọt lố; dùng cho camera/tốc độ. Trả [giá trị, vận tốc]. */
export function springDamp(x: number, v: number, target: number, halfLife: number, dt: number, out: [number, number]): [number, number] {
  const y = (4 * 0.69314718056) / (halfLife + 1e-5) / 2, j0 = x - target, j1 = v + j0 * y, e = Math.exp(-y * dt);
  out[0] = e * (j0 + j1 * dt) + target; out[1] = e * (v - j1 * y * dt);
  return out;
}
export const dampAngle = (a: number, b: number, t: number): number => a + wrapAngle(b - a) * t;

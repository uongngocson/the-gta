import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '@vn/world';
import { PedestrianSim } from '@vn/npc';
import { KIND_CAR, KIND_SCOOTER, TrafficSim, type VehicleType } from '../src/sim';

/** lưới 6×6 ô phố 120 m: trục chính (primary) mỗi 3 đường, còn lại residential; đều có vỉa hè */
function gridNetwork(): RoadNetwork {
  const net = new RoadNetwork('http://x/', 0, 0);
  const raw: unknown[] = [];
  const N = 6, S = 120;
  for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
    const main = i % 3 === 0, base = { halfWidth: main ? 7 : 3.5, sidewalkWidth: main ? 4 : 2.5, surfaceY: .12, sidewalkY: .06, drivable: true, class: main ? 'primary' : 'residential' };
    raw.push({ ...base, a: [i * S, j * S], b: [i * S, (j + 1) * S] }, { ...base, a: [j * S, i * S], b: [(j + 1) * S, i * S] });
  }
  (net as unknown as { addCell(k: string, r: unknown[]): void }).addCell('0_0', raw);
  return net;
}
const TYPES: VehicleType[] = [{ kind: KIND_CAR, model: 0, length: 4.5, width: 1.9 }, { kind: KIND_SCOOTER, model: 1, length: 1.9, width: .7 }];

describe('mô phỏng giao thông', () => {
  it('3 phút: đủ xe, không NaN, không kẹt cứng, không chồng xe cùng làn', () => {
    const net = gridNetwork(), sim = new TrafficSim(net, TYPES, { cap: 120, rMin: 30, rMax: 330, rDespawn: 420, density: 1 }, 42);
    const px = 360, pz = 360;
    let stoppedSamples = 0, samples = 0, distance = 0;
    for (let t = 0; t < 180; t += 1 / 30) {
      sim.update(1 / 30, px, pz);
      for (let i = 0; i < sim.count; i++) {
        expect(Number.isFinite(sim.x[i]!) && Number.isFinite(sim.z[i]!) && Number.isFinite(sim.v[i]!)).toBe(true);
        if (t > 60) { samples++; if (sim.v[i]! < .3) stoppedSamples++; distance += sim.v[i]! / 30; }
      }
    }
    expect(sim.count).toBeGreaterThan(90);
    expect(stoppedSamples / samples).toBeLessThan(.35); // không ùn tắc vĩnh viễn ở nút giao
    expect(distance / samples * 30).toBeGreaterThan(3); // tốc độ trung bình > 3 m/s
    // không có hai ô tô cùng đoạn, cùng chiều, cùng dải làn chồng lên nhau
    for (let i = 0; i < sim.count; i++) for (let j = i + 1; j < sim.count; j++) {
      if (sim.seg[i] !== sim.seg[j] || sim.dir[i] !== sim.dir[j] || sim.kind[i] !== KIND_CAR || sim.kind[j] !== KIND_CAR) continue;
      expect(Math.abs(sim.s[i]! - sim.s[j]!)).toBeGreaterThan(2);
    }
  });
  it('lưới phố dày (đoạn 30 m, mật độ cao): không có vòng chờ vĩnh viễn ở nút giao (N2N 29/11)', () => {
    const net = new RoadNetwork('http://x/', 0, 0), raw: unknown[] = [], N = 10, S = 30;
    for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
      const base = { halfWidth: 3.5, sidewalkWidth: 2, surfaceY: .12, sidewalkY: .06, drivable: true, class: 'residential' };
      raw.push({ ...base, a: [i * S, j * S], b: [i * S, (j + 1) * S] }, { ...base, a: [j * S, i * S], b: [(j + 1) * S, i * S] });
    }
    (net as unknown as { addCell(k: string, r: unknown[]): void }).addCell('0_0', raw);
    const sim = new TrafficSim(net, TYPES, { cap: 140, rMin: 0, rMax: 200, rDespawn: 1000, density: 1 }, 1234);
    let long = 0, stopped = 0, samples = 0;
    for (let t = 0; t < 240; t += 1 / 30) {
      sim.update(1 / 30, 150, 150);
      if (t > 60) for (let i = 0; i < sim.count; i++) { samples++; if (sim.v[i]! < .3) stopped++; if (sim.still[i]! > 8) long++; }
    }
    expect(sim.count).toBeGreaterThan(100);
    // ít xe chờ > 8 s liên tục (trước khi sửa: vòng chờ lẫn nhau giữ xe đứng yên vô thời hạn)
    expect(long / samples).toBeLessThan(.05);
    expect(stopped / samples).toBeLessThan(.5);
  });
  it('chuyển động liên tục: không nhảy vị trí, không bẻ hướng tức thời qua nút giao/quay đầu (cung Bezier)', () => {
    const net = gridNetwork(), sim = new TrafficSim(net, TYPES, { cap: 80, rMin: 30, rMax: 330, rDespawn: 420, density: 1 }, 99);
    const prev = new Map<number, { x: number; z: number; yaw: number; v: number }>();
    let worstJump = 0, worstTurn = 0, frames = 0;
    const dt = 1 / 30;
    for (let t = 0; t < 120; t += dt) {
      sim.update(dt, 360, 360); frames++;
      const seen = new Map<number, { x: number; z: number; yaw: number; v: number }>();
      for (let i = 0; i < sim.count; i++) {
        const id = sim.id[i]!, cur = { x: sim.x[i]!, z: sim.z[i]!, yaw: sim.yaw[i]!, v: sim.v[i]! }, p = prev.get(id);
        seen.set(id, cur);
        if (!p || t < 2) continue;
        const step = Math.hypot(cur.x - p.x, cur.z - p.z), allowed = Math.max(cur.v, p.v) * dt * 1.6 + .06;
        worstJump = Math.max(worstJump, step - allowed);
        worstTurn = Math.max(worstTurn, Math.abs(Math.atan2(Math.sin(cur.yaw - p.yaw), Math.cos(cur.yaw - p.yaw))));
      }
      prev.clear(); for (const [k, v] of seen) prev.set(k, v);
    }
    expect(frames).toBeGreaterThan(3000);
    expect(worstJump).toBeLessThan(.25); // không dịch chuyển tức thời
    expect(worstTurn).toBeLessThan(.6); // ≤ 0,6 rad/frame kể cả khi quay đầu ở ngõ cụt (trước: bẻ 90–180° trong 1 frame)
  });
  it('xe dừng trước người đứng giữa làn', () => {
    const net = gridNetwork(), sim = new TrafficSim(net, [TYPES[0]!], { cap: 1, rMin: 0, rMax: 2000, rDespawn: 5000, density: 1 }, 7);
    sim.update(1 / 30, 0, 0);
    expect(sim.count).toBe(1);
    // đặt người 15 m phía trước mũi xe
    const fx = Math.sin(sim.yaw[0]!), fz = Math.cos(sim.yaw[0]!), x0 = sim.x[0]!, z0 = sim.z[0]!;
    sim.obstacles = [{ x: x0 + fx * 15, z: z0 + fz * 15, r: .4 }];
    for (let t = 0; t < 10; t += 1 / 30) { sim.obstacles[0]!.x = x0 + fx * 15; sim.update(1 / 30, 0, 0); }
    const ahead = (sim.obstacles[0]!.x - sim.x[0]!) * fx + (sim.obstacles[0]!.z - sim.z[0]!) * fz;
    expect(ahead).toBeGreaterThan(2.25 + .4); // không đâm vào người
    expect(sim.v[0]!).toBeLessThan(.5);
  });
});

describe('người đi bộ', () => {
  it('đi trên vỉa hè, qua giao lộ, không NaN, phần lớn đang di chuyển', () => {
    const net = gridNetwork(), sim = new PedestrianSim(net, { cap: 50, rMin: 10, rMax: 90, rDespawn: 110 }, 4, 9);
    let moving = 0, total = 0, junctions = 0;
    const lastLine = new Map<string, number>();
    for (let t = 0; t < 120; t += 1 / 30) {
      sim.update(1 / 30, 360, 360);
      for (const p of sim.peds) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
        const prev = lastLine.get(p.key); if (prev !== undefined && prev !== p.line) junctions++; lastLine.set(p.key, p.line);
        if (t > 20) { total++; if (p.state === 'walk') moving++; }
      }
    }
    expect(sim.peds.length).toBeGreaterThan(40);
    expect(moving / total).toBeGreaterThan(.6);
    expect(junctions).toBeGreaterThan(30);
    // người ở trên vỉa hè (cách tim đường ≥ nửa lòng đường) — trừ người đang băng qua đường trên đoạn nối
    expect(sim.lines.some(l => l.cross)).toBe(true);
    for (const p of sim.peds) {
      if (sim.lines[p.line]?.cross) continue;
      const dx = Math.min(...[0, 120, 240, 360, 480, 600, 720].map(c => Math.abs(p.x - c))), dz = Math.min(...[0, 120, 240, 360, 480, 600, 720].map(c => Math.abs(p.z - c)));
      expect(Math.min(dx, dz)).toBeGreaterThan(3);
    }
  });
  it('người chơi đứng chắn trên vỉa hè: NPC vòng qua, không ai "đi" mà đứng một chỗ > 7 s (N2N 29/11)', () => {
    const net = gridNetwork(), sim = new PedestrianSim(net, { cap: 60, rMin: 2, rMax: 40, rDespawn: 60 }, 4, 3);
    // đứng giữa vỉa hè của trục chính x = 360 (lòng đường 7 m + vỉa hè 4 m ⇒ tim vỉa hè ≈ x 369)
    const px = 369, pz = 300;
    const anchor = new Map<string, { x: number; z: number; t: number }>();
    let worst = 0, passed = 0;
    for (let t = 0; t < 120; t += 1 / 30) {
      sim.update(1 / 30, px, pz);
      for (const p of sim.peds) {
        if (Math.hypot(p.x - px, p.z - pz) < 1.2) passed++;
        const a = anchor.get(p.key);
        if (!a || p.state !== 'walk' || Math.hypot(p.x - a.x, p.z - a.z) > 1) { anchor.set(p.key, { x: p.x, z: p.z, t }); continue; }
        worst = Math.max(worst, t - a.t);
      }
    }
    expect(worst).toBeLessThan(7);
    expect(passed).toBeGreaterThan(0); // có người thực sự đi ngang qua chỗ người chơi đứng
  });
});

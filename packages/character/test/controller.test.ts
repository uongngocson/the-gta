import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PlayerController, type GroundQuery } from '../src/controller';

/** sân phẳng có một bức tường x ∈ [5, 6] và một hố nước z > 20 */
const world: GroundQuery = {
  ready: () => true,
  floor: (x, z, _y, r) => (x + r > 5 && x - r < 6) || z + r > 20 ? null : 0,
};
const gait = { walk: 1.37, jog: 3, sprint: 4.6 };
const run = (c: PlayerController, seconds: number, input: { x: number; y: number; walk?: boolean; sprint?: boolean }, cam = 0) => {
  for (let t = 0; t < seconds; t += 1 / 60) c.update(1 / 60, { walk: false, sprint: false, ...input }, cam, world);
};

describe('controller đi bộ', () => {
  it('tăng tốc tới tốc độ chạy bộ và đi theo hướng camera', () => {
    const c = new PlayerController(gait); c.place(0, 0, 0, 0);
    run(c, 2, { x: 0, y: 1 });
    expect(c.speed).toBeCloseTo(gait.jog, 1);
    expect(c.z).toBeGreaterThan(3); expect(Math.abs(c.x)).toBeLessThan(.05);
  });
  it('không xuyên tường, trượt dọc tường khi đi xiên', () => {
    const c = new PlayerController(gait); c.place(0, 0, 0, Math.PI / 4);
    run(c, 4, { x: 0, y: 1 }, Math.PI / 4);
    expect(c.x).toBeLessThan(5 - .29);
    expect(c.z).toBeGreaterThan(5); // vẫn tiến theo trục z
  });
  it('dừng trước mép nước', () => {
    const c = new PlayerController(gait); c.place(0, 0, 15, 0);
    run(c, 5, { x: 0, y: 1, sprint: true });
    expect(c.z).toBeLessThan(20 - .29);
  });
  it('chờ khi dữ liệu va chạm chưa sẵn sàng', () => {
    const c = new PlayerController(gait); c.place(0, 0, 0, 0);
    c.update(1 / 60, { x: 0, y: 1, walk: false, sprint: false }, 0, { ...world, ready: () => false });
    expect(c.waiting).toBe(true); expect(c.z).toBe(0);
  });
});

describe('file animation retarget', () => {
  const file = JSON.parse(readFileSync(new URL('../../../apps/web/public/assets/generated/anim/male-adult-10.anim.json', import.meta.url), 'utf8'));
  it('có idle/walk/run, quaternion chuẩn hoá, tốc độ gốc hợp lý', () => {
    for (const k of ['idle', 'walk', 'run']) {
      const c = file.clips[k];
      expect(c.frames).toBeGreaterThan(10);
      for (const track of Object.values(c.tracks) as number[][]) {
        expect(track.length).toBe(c.frames * 4);
        for (let i = 0; i < track.length; i += 4) expect(Math.hypot(track[i]!, track[i + 1]!, track[i + 2]!, track[i + 3]!)).toBeCloseTo(1, 2);
      }
    }
    expect(file.clips.walk.nativeSpeed).toBeGreaterThan(1); expect(file.clips.walk.nativeSpeed).toBeLessThan(2);
    expect(file.clips.run.nativeSpeed).toBeGreaterThan(file.clips.walk.nativeSpeed);
  });
});

describe('chống kẹt (N2N 29/11: kẹt giữa hai xe máy đậu sát tường)', () => {
  it('đi gần song song trục, vật cản ngay trước: né sang bên và tiến tiếp', () => {
    // tường dọc x < 0, xe đậu chắn x ∈ [0, .6], z ∈ [2, 3.9]; người chơi đi về +z sát tường
    const w: GroundQuery = { ready: () => true, floor: (x, z, _y, r) => (x - r < 0 || (x + r > 0 && x - r < .6 && z + r > 2 && z - r < 3.9) ? null : 0) };
    const c = new PlayerController(gait); c.place(.33, 0, 1.4, -.0882);
    for (let t = 0; t < 4; t += 1 / 60) c.update(1 / 60, { x: 0, y: 1, walk: false, sprint: false }, -.0882, w);
    expect(c.z).toBeGreaterThan(5); // đã vượt qua xe đậu
  });
});

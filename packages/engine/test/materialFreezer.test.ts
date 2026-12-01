import { describe, expect, it } from 'vitest';
import { NullEngine, Scene, StandardMaterial } from '@babylonjs/core';
import { MaterialFreezer } from '../src/materialFreezer';

describe('MaterialFreezer', () => {
  const setup = () => { const scene = new Scene(new NullEngine()); return { scene, f: new MaterialFreezer(scene, 2, 1) }; };
  it('đóng băng vật liệu sau thời gian chờ, bỏ qua vật liệu dynamic', () => {
    const { scene, f } = setup();
    const a = new StandardMaterial('a', scene), b = new StandardMaterial('b', scene); b.metadata = { dynamic: true };
    for (let t = 0; t < 1.5; t += .1) f.update(.1);
    expect(a.isFrozen).toBe(false); // chưa đủ 2 s
    for (let t = 0; t < 3; t += .1) f.update(.1);
    expect(a.isFrozen).toBe(true); expect(b.isFrozen).toBe(false);
  });
  it('thawAll mở băng rồi tự đóng lại; vật liệu bị mở tay cũng được đóng lại', () => {
    const { scene, f } = setup();
    const a = new StandardMaterial('a', scene);
    for (let t = 0; t < 4; t += .1) f.update(.1);
    expect(a.isFrozen).toBe(true);
    f.thawAll(); expect(a.isFrozen).toBe(false);
    for (let t = 0; t < 4; t += .1) f.update(.1);
    expect(a.isFrozen).toBe(true);
    a.unfreeze(); for (let t = 0; t < 4; t += .1) f.update(.1);
    expect(a.isFrozen).toBe(true);
  });
});

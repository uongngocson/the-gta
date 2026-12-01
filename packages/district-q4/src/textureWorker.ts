/** Worker sinh texture thủ tục (song song nhiều worker, không chặn luồng render/UI). */
import { brick, concrete, corrugated, planks, plaster, shutter, windowGlass } from './textures';

const GEN = { plaster, brick, corrugated, concrete, planks, shutter } as const;
export type TextureKind = keyof typeof GEN | 'window';
const scope = globalThis as unknown as { onmessage: (e: MessageEvent<{ id: number; kind: TextureKind; size: number; seed: number }>) => void; postMessage(v: unknown, t: ArrayBuffer[]): void };
scope.onmessage = ({ data }) => {
  try {
    if (data.kind === 'window') {
      const w = windowGlass(data.size, data.seed);
      scope.postMessage({ id: data.id, albedo: w.albedo, emissive: w.emissive, size: w.size }, [w.albedo.buffer as ArrayBuffer, w.emissive.buffer as ArrayBuffer]);
      return;
    }
    const p = GEN[data.kind](data.size, data.seed);
    const transfer = [p.albedo.buffer as ArrayBuffer, p.normal.buffer as ArrayBuffer]; if (p.roughness) transfer.push(p.roughness.buffer as ArrayBuffer);
    scope.postMessage({ id: data.id, ...p }, transfer);
  } catch (e) { scope.postMessage({ id: data.id, error: (e as Error).message }, []); }
};

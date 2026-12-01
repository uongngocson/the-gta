import { atlasTransfers, prepareAtlasTile } from './prepare';
const worker = globalThis as unknown as { onmessage: (event: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => void; postMessage(value: unknown, transfer: ArrayBuffer[]): void };
worker.onmessage = ({ data }) => {
  try {
    const start = performance.now(), atlas = prepareAtlasTile(data.buffer);
    worker.postMessage({ id: data.id, atlas, decodeMs: performance.now() - start }, atlasTransfers(atlas));
  } catch (error) { worker.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'ATLAS_DECODE' }, []); }
};

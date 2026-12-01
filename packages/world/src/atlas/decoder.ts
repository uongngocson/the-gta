/** One bounded decoder per streaming world; transferred buffers never stay duplicated on the UI thread. */
import type { PreparedAtlas } from './prepare';
export interface AtlasDecodeResult { atlas: PreparedAtlas; decodeMs: number }
export class AtlasDecoder {
  private worker: Worker | null = null; private serial = 0; private dead = false;
  private pending = new Map<number, { resolve: (value: AtlasDecodeResult) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  constructor() {
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<AtlasDecodeResult & { id: number; error?: string }>) => {
        const p = this.pending.get(data.id); if (!p) return;
        this.pending.delete(data.id); clearTimeout(p.timer);
        if (data.error) p.reject(Error(data.error)); else p.resolve(data);
      };
      this.worker.onerror = () => this.fail('ATLAS_WORKER_FAILED');
      this.worker.onmessageerror = () => this.fail('ATLAS_WORKER_MESSAGE');
    } catch { this.worker = null; }
  }
  private fail(message: string): void {
    this.worker?.terminate(); this.worker = null;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(Error(message)); } this.pending.clear();
  }
  async decode(buffer: ArrayBuffer): Promise<AtlasDecodeResult> {
    if (this.dead) throw Error('ATLAS_DECODER_DISPOSED');
    if (!this.worker) {
      // CSP/older browser fallback: defer work out of the render callback; quality stays identical.
      await new Promise<void>(resolve => setTimeout(resolve, 0)); if (this.dead) throw Error('ATLAS_DECODER_DISPOSED');
      const { prepareAtlasTile } = await import('./prepare'), start = performance.now();
      return { atlas: prepareAtlasTile(buffer), decodeMs: performance.now() - start };
    }
    if (this.pending.size >= 2) throw Error('ATLAS_DECODER_BUSY');
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail('ATLAS_WORKER_TIMEOUT'), 30000);
      this.pending.set(id, { resolve, reject, timer });
      try { this.worker!.postMessage({ id, buffer }, [buffer]); } catch { this.fail('ATLAS_WORKER_TRANSFER'); }
    });
  }
  dispose(): void { this.dead = true; this.fail('ATLAS_DECODER_DISPOSED'); }
}

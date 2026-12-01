/**
 * Ngân sách chất lượng theo tier + bộ tự điều chỉnh độ phân giải. Thuật toán giữ nguyên tinh thần shipper
 * (src/presentation/view.ts:226-325): đo thời gian GPU thật, hạ độ phân giải từng nấc 0,1 TRƯỚC khi rớt frame,
 * nâng chậm (45 s ổn định), không dao động; CPU quá tải → khuyên hạ tier.
 */
import { EngineInstrumentation, type AbstractEngine } from '@babylonjs/core';
import type { QualityTier } from './gpuTier';

export interface TierConfig {
  /** ngân sách điểm ảnh nội bộ (megapixel) */ mpx: number; dpr: number; minScale: number;
  shadowSize: number; cascades: number; shadowMaxZ: number;
  ssao: boolean; ssr: boolean; bloom: boolean; taa: boolean; volumetric: boolean;
  /** khoảng cách xa camera (m) */ maxZ: number;
  /** ngưỡng sai số màn hình của atlas (nhỏ = chi tiết hơn) */ atlasSse: number;
  /** khoảng cách chi tiết khu nhà thủ tục */ detailDist: number;
}
export const TIERS: Record<QualityTier, TierConfig> = {
  low: { mpx: 1.0, dpr: 1, minScale: .5, shadowSize: 1024, cascades: 2, shadowMaxZ: 90, ssao: false, ssr: false, bloom: true, taa: false, volumetric: false, maxZ: 2500, atlasSse: 20, detailDist: 120 },
  medium: { mpx: 1.6, dpr: 1, minScale: .55, shadowSize: 2048, cascades: 2, shadowMaxZ: 110, ssao: false, ssr: false, bloom: true, taa: false, volumetric: false, maxZ: 3500, atlasSse: 18, detailDist: 180 },
  high: { mpx: 2.4, dpr: 1.25, minScale: .6, shadowSize: 2048, cascades: 3, shadowMaxZ: 150, ssao: false, ssr: false, bloom: true, taa: true, volumetric: true, maxZ: 4500, atlasSse: 16, detailDist: 260 },
  ultra: { mpx: 4.2, dpr: 2, minScale: .65, shadowSize: 4096, cascades: 4, shadowMaxZ: 220, ssao: true, ssr: true, bloom: true, taa: true, volumetric: true, maxZ: 6000, atlasSse: 13, detailDist: 340 },
};

export class QualityManager {
  tier: QualityTier;
  config: TierConfig;
  renderScale = 1;
  private readonly inst: EngineInstrumentation;
  private ewma = 8; private cpuEwma = 4; private clock = 0;
  private overSince = -1; private underSince = -1; private lastChange = -1e9; private upBlockedUntil = 0;
  targetFps = 60;
  /** gọi khi tier được khuyên đổi (−1 hạ, +1 nâng); app quyết định có áp dụng không */
  onTierAdvice: ((dir: -1 | 1) => void) | null = null;

  constructor(private readonly engine: AbstractEngine, tier: QualityTier, private readonly canvas: HTMLCanvasElement) {
    this.tier = tier; this.config = TIERS[tier];
    this.inst = new EngineInstrumentation(engine);
    this.inst.captureGPUFrameTime = true;
    this.applyScaling();
  }
  setTier(t: QualityTier): void { this.tier = t; this.config = TIERS[t]; this.renderScale = 1; this.applyScaling(); }
  applyScaling(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.config.dpr);
    const cssPx = Math.max(1, this.canvas.clientWidth * this.canvas.clientHeight);
    const density = Math.min(dpr, Math.sqrt((this.config.mpx * 1e6) / cssPx));
    this.engine.setHardwareScalingLevel(1 / Math.max(0.35, density * this.renderScale));
  }
  /** gọi mỗi frame: deltaMs = khoảng giữa hai frame, cpuMs = thời gian JS của frame */
  update(deltaMs: number, cpuMs: number): void {
    this.clock += deltaMs / 1000;
    if (this.clock < 3) return;
    const budget = 1000 / this.targetFps;
    const gpuMs = (this.inst.gpuFrameTimeCounter?.lastSecAverage ?? 0) * 1e-6, useGpu = gpuMs > 0.05;
    this.ewma += ((useGpu ? gpuMs / 0.9 : Math.min(deltaMs, 100)) - this.ewma) * (useGpu ? 0.1 : 0.05);
    this.cpuEwma += (Math.min(cpuMs, 100) - this.cpuEwma) * 0.05;
    const gpuOver = useGpu ? this.ewma > budget : this.ewma > budget * 1.2, cpuOver = this.cpuEwma > budget * 0.85;
    const under = (useGpu ? this.ewma < budget * 0.65 : this.ewma < budget * 1.08) && this.cpuEwma < budget * 0.55;
    if (gpuOver || cpuOver) { if (this.overSince < 0) this.overSince = this.clock; this.underSince = -1; }
    else if (under) { if (this.underSince < 0) this.underSince = this.clock; this.overSince = -1; }
    else { this.overSince = -1; this.underSince = -1; }
    const cooldown = this.clock < 40 ? 4 : 15, overHold = this.clock < 40 ? 1.5 : 5;
    if (this.clock - this.lastChange < cooldown) return;
    if (this.overSince >= 0 && this.clock - this.overSince > overHold) {
      if (gpuOver && !cpuOver && this.renderScale > this.config.minScale + 1e-3) {
        this.renderScale = Math.max(this.config.minScale, +(this.renderScale - 0.1).toFixed(2)); this.upBlockedUntil = this.clock + 90; this.applyScaling();
      } else this.onTierAdvice?.(-1);
      this.lastChange = this.clock; this.overSince = -1;
    } else if (this.underSince >= 0 && this.clock > this.upBlockedUntil && this.renderScale < 1 && this.clock - this.underSince > 45) {
      this.renderScale = Math.min(1, +(this.renderScale + 0.1).toFixed(2)); this.lastChange = this.clock; this.underSince = -1; this.applyScaling();
    }
  }
  get gpuMs(): number { return (this.inst.gpuFrameTimeCounter?.lastSecAverage ?? 0) * 1e-6; }
  dispose(): void { this.inst.dispose(); }
}

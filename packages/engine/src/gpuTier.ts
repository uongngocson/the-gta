/**
 * Phân loại GPU → trần chất lượng cho chế độ Tự động. Port từ shipper (src/app/gpuTier.ts) — bảng đã được đo trên
 * máy thật (RX 570 ~130 FPS ở mức cao…), bỏ nhánh điện thoại vì game chỉ chạy desktop.
 */
export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';
export const TIER_ORDER: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra'];

export function classifyGpu(renderer: string): QualityTier | null {
  const r = renderer.toLowerCase();
  if (!r) return null;
  // WebGPU báo "vendor architecture" (vd. "amd gcn-4", "nvidia ampere", "intel gen-12lp") thay vì tên card.
  // Ngưỡng theo số đo thực tế: RX 570 (gcn-4) ≈ 50 FPS ở medium / 40 ở high tại 1600×900 (tools/qa/perf.mjs).
  const arch = /(gcn-\d|rdna-\d|pascal|turing|ampere|lovelace|ada|blackwell|maxwell|gen-\d+\w*|xe-\w+|metal-\d)/.exec(r)?.[1];
  if (arch) {
    if (/^gcn|^maxwell|^gen-(9|11)/.test(arch)) return 'medium';
    if (/^gen-12|^xe-lp/.test(arch)) return 'low';
    if (/^rdna-1|^pascal|^xe-hpg/.test(arch)) return 'high';
    if (/^rdna-[2-9]|^turing|^ampere|^lovelace|^ada|^blackwell/.test(arch)) return 'ultra';
    if (/^metal/.test(arch)) return 'high';
  }
  if (/swiftshader|llvmpipe|softpipe|basic render|software|mesa offscreen/.test(r)) return 'low';
  if (/apple m\d/.test(r)) return /pro|max|ultra/.test(r) ? 'ultra' : 'high';
  if (/apple/.test(r)) return 'high';
  if (/intel/.test(r)) return /\barc\b/.test(r) ? 'high' : /iris|xe/.test(r) ? 'medium' : 'low';
  if (/nvidia|geforce|quadro|rtx|gtx/.test(r)) {
    if (/\bmx\s?\d/.test(r)) return 'medium';
    if (/rtx/.test(r)) return 'ultra';
    return 'high';
  }
  if (/radeon|amd|ati/.test(r)) {
    const rx = /\brx\s?(\d{3,4})/.exec(r);
    if (rx) { const n = Number(rx[1]); return n >= 5000 ? 'ultra' : n >= 460 ? 'high' : 'medium'; }
    if (/vega|radeon\(tm\) graphics|radeon graphics|\br[4-7]\b/.test(r)) return 'medium';
    return 'high';
  }
  return null;
}

export function autoTier(renderer: string): QualityTier {
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8, cores = navigator.hardwareConcurrency ?? 4;
  let tier = classifyGpu(renderer) ?? (mem >= 8 && cores >= 8 ? 'high' : 'medium');
  if (mem <= 4 && TIER_ORDER.indexOf(tier) > 1) tier = 'medium';
  return tier;
}

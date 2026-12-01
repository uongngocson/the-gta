/**
 * Chương 1 — "Xóm Kênh Tẻ": khởi đầu ở xóm nhà sàn ven Kênh Tẻ (Quận 4), tự do đi khắp TP.HCM.
 * Milestone 1: chưa có nhiệm vụ/thoại (sẽ làm ở các chương sau) — chapter dựng khu khởi đầu và đặt nhân vật.
 */
import type { Chapter, ChapterContext, SpawnPoint } from '@vn/chapter-sdk';
import { buildDistrict, type District } from '@vn/district-q4';

let district: District | null = null;

const chapter: Chapter = {
  manifest: {
    id: 'kenh-te', order: 1, title: 'Xóm Kênh Tẻ', subtitle: 'Chương 1 · Quận 4',
    summary: 'Lớn lên trong xóm nhà sàn ven Kênh Tẻ. Bước ra khỏi con hẻm và tự do khám phá toàn bộ TP.HCM.',
    status: 'playable', startHour: 16.6,
  },
  async load(ctx: ChapterContext, signal: AbortSignal): Promise<SpawnPoint> {
    district = await buildDistrict(ctx.scene, {
      textureSize: ctx.textureSize,
      scooterUrl: ctx.assetUrl('models/vehicles-200/sim-sim-models-pack1-id-honda-vario.glb'),
      onProgress: (l, f) => ctx.progress(`Xóm Kênh Tẻ — ${l}`, f),
    });
    if (signal.aborted) { district.dispose(); district = null; throw Error('ABORTED'); }
    ctx.registerDistrict(district);
    const s = district.spawn;
    return { ...s, label: 'Cầu tàu cuối Hẻm 183 Tôn Thất Thuyết, Quận 4' };
  },
  objective: () => 'Ra khỏi xóm và khám phá thành phố',
  unload() { district?.dispose(); district = null; },
};
export default chapter;

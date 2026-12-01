/**
 * Hợp đồng plugin của một Chapter. Runtime giữ engine/scene/atlas/nhân vật/camera xuyên suốt; chapter chỉ khai báo
 * vùng cần dựng chi tiết, điểm vào, và gắn gameplay của mình. Chapter KHÔNG import chapter khác và không tự tạo Engine.
 * (Thiết kế: docs/ARCHITECTURE_PLAN.md mục B.3.)
 */
import type { Scene } from '@babylonjs/core';

export interface SpawnPoint { x: number; y: number; z: number; yaw: number; label: string }
export interface ChapterManifest {
  id: string;
  /** số thứ tự hiển thị 1..5 */
  order: number;
  title: string;
  subtitle: string;
  /** mô tả ngắn cho màn chọn chapter */
  summary: string;
  status: 'playable' | 'coming-soon';
  /** ảnh bìa (đường dẫn trong public) */
  cover?: string;
  /** giờ trong ngày khi vào chapter (giờ địa phương) */
  startHour: number;
}
export interface PlayerView { x: number; y: number; z: number; yaw: number; speed: number }
export interface ChapterContext {
  scene: Scene;
  /** báo tiến độ tải thật (0..1) */
  progress(label: string, fraction: number): void;
  /** đăng ký vùng thay thế atlas (mask + va chạm) do chapter dựng */
  registerDistrict(d: {
    masks: { x: number; z: number; ux: number; uz: number; w: number; d: number }[];
    collision: { covers(x: number, z: number, r: number): boolean; floor(x: number, z: number, y: number, r: number): number | null; solid(x: number, y: number, z: number, r: number): boolean };
    setOrigin(x: number, z: number): void; setNight(n: number): void; updateDetail(cx: number, cz: number, dist: number): void;
    addShadowCasters(gen: unknown): void;
    /** lối đi bộ riêng của khu cho NPC (khung cục bộ) */
    paths?: { ax: number; az: number; bx: number; bz: number; y: number }[];
  }): void;
  textureSize: number;
  detailDistance: number;
  /** URL tài nguyên dùng chung (model…) */
  assetUrl(path: string): string;
}
export interface Chapter {
  manifest: ChapterManifest;
  /** dựng nội dung chapter, trả điểm bắt đầu */
  load(ctx: ChapterContext, signal: AbortSignal): Promise<SpawnPoint>;
  /** mỗi frame (sau khi người chơi di chuyển) */
  update?(dt: number, player: PlayerView): void;
  /** dòng chữ mục tiêu trên HUD */
  objective?(): string;
  unload(): void;
}
export type ChapterModule = { default: Chapter };

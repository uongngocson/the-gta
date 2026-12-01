/**
 * Ẩn nhà/cây của atlas trong vùng được thay bằng mô hình chi tiết (ví dụ khu ổ chuột Quận 4). Port từ shipper
 * (src/drone/map/buildingMask.ts) và BỔ SUNG bản WGSL để chạy WebGPU gốc (bản cũ chỉ có GLSL).
 *
 * Vùng là hình chữ nhật xoay (toạ độ CẢNH). Uniform cố định, không đổi define → đổi vùng hay dịch floating origin
 * không biên dịch lại shader. Uniform rời (không mảng) để tương thích chắc chắn với bộ xử lý WGSL của Babylon.
 */
import { MaterialPluginBase, type AbstractEngine, type Material, type Scene, type SubMesh, type UniformBuffer } from '@babylonjs/core';

export const MAX_BUILDING_MASKS = 8;

/** tâm (x, z), hướng trục rộng (ux, uz đơn vị), rộng theo trục u, sâu theo trục vuông góc */
export interface MaskBox { x: number; z: number; ux: number; uz: number; w: number; d: number }

export class BuildingMasks {
  /** a = (tâm x, tâm z, ux, uz), b = (nửa rộng, nửa sâu, 0, 0) — đã trừ floating origin */
  readonly a = new Float32Array(MAX_BUILDING_MASKS * 4);
  readonly b = new Float32Array(MAX_BUILDING_MASKS * 4);
  count = 0;
  private boxes: MaskBox[] = [];
  private ox = 0; private oz = 0;
  /** hộp theo toạ độ KHUNG CỤC BỘ (không phụ thuộc origin) */
  set(boxes: readonly MaskBox[]): void { this.boxes = boxes.slice(0, MAX_BUILDING_MASKS); this.refresh(); }
  setOrigin(x: number, z: number): void { this.ox = x; this.oz = z; this.refresh(); }
  private refresh(): void {
    this.a.fill(0); this.b.fill(0);
    this.boxes.forEach((m, i) => {
      this.a.set([m.x - this.ox, m.z - this.oz, m.ux, m.uz], i * 4);
      this.b.set([m.w / 2, m.d / 2, 0, 0], i * 4);
    });
    this.count = this.boxes.length;
  }
}

const N = MAX_BUILDING_MASKS;
const names = (p: string) => Array.from({ length: N }, (_, i) => `${p}${i}`);
const A = names('bmA'), B = names('bmB');

export class BuildingMaskPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly masks: BuildingMasks) {
    super(material, 'BuildingMask', 210, { BUILDING_MASK: false });
    // Babylon 9 chỉ gọi hardBindForSubMesh cho plugin đăng ký "extra events" (xem MaterialPluginManager) —
    // thiếu cờ này uniform vùng ẩn không bao giờ được gửi lên GPU (bmCount = 0 ⇒ nhà atlas vẫn hiện trong khu).
    this.registerForExtraEvents = true;
    this._enable(true);
  }
  override isCompatible(): boolean { return true; }
  override prepareDefines(defines: Record<string, unknown>): void { defines.BUILDING_MASK = true; }
  override getUniforms() { return { externalUniforms: [...A, ...B, 'bmCount'] }; }
  override hardBindForSubMesh(_u: UniformBuffer, _s: Scene, _e: AbstractEngine, subMesh: SubMesh): void {
    const fx = subMesh.effect; if (!fx) return;
    const a = this.masks.a, b = this.masks.b;
    for (let i = 0; i < N; i++) {
      fx.setFloat4(A[i]!, a[i * 4]!, a[i * 4 + 1]!, a[i * 4 + 2]!, a[i * 4 + 3]!);
      fx.setFloat4(B[i]!, b[i * 4]!, b[i * 4 + 1]!, 0, 0);
    }
    fx.setFloat('bmCount', this.masks.count);
  }
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [point: string]: string } | null {
    if (shaderType !== 'fragment') return null;
    if (shaderLanguage === 1) {
      const tests = A.map((a, i) => `if (${i}.0 < uniforms.bmCount && bmInside(fragmentInputs.vPositionW.xz, uniforms.${a}, uniforms.${B[i]}.xy)) { discard; }`).join('\n');
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef BUILDING_MASK
${A.map(a => `uniform ${a}: vec4f;`).join('\n')}
${B.map(b => `uniform ${b}: vec4f;`).join('\n')}
uniform bmCount: f32;
fn bmInside(p: vec2f, a: vec4f, h: vec2f) -> bool { let d = p - a.xy; return abs(dot(d, a.zw)) < h.x && abs(dot(d, vec2f(-a.w, a.z))) < h.y; }
#endif`,
        CUSTOM_FRAGMENT_MAIN_BEGIN: `#ifdef BUILDING_MASK
${tests}
#endif`,
      };
    }
    const tests = A.map((a, i) => `if (${i}.0 < bmCount && bmInside(vPositionW.xz, ${a}, ${B[i]}.xy)) discard;`).join('\n');
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef BUILDING_MASK
${A.map(a => `uniform vec4 ${a};`).join('\n')}
${B.map(b => `uniform vec4 ${b};`).join('\n')}
uniform float bmCount;
bool bmInside(vec2 p, vec4 a, vec2 h) { vec2 d = p - a.xy; return abs(dot(d, a.zw)) < h.x && abs(dot(d, vec2(-a.w, a.z))) < h.y; }
#endif`,
      CUSTOM_FRAGMENT_MAIN_BEGIN: `#ifdef BUILDING_MASK
${tests}
#endif`,
    };
  }
  override getClassName(): string { return 'BuildingMaskPlugin'; }
}

/**
 * Ánh sáng & hậu kỳ dùng chung cho mọi chapter:
 *  - Mặt trời DirectionalLight theo vị trí thiên văn thật (sun.ts) + Atmosphere vật lý của Babylon 9 (bầu trời tán xạ,
 *    chiếu sáng bầu trời cho PBR, phối cảnh không khí — độ ẩm/mù xa đặc trưng Sài Gòn). Không hỗ trợ → bầu trời màu.
 *  - Bóng đổ CascadedShadowGenerator ổn định (không "bơi" khi xoay camera), PCF, số tầng theo tier.
 *  - Hậu kỳ HDR: MSAA, bloom nhẹ, SSAO2 (từ medium), tone-map Khronos PBR Neutral, vignette/grain/sắc sai rất nhẹ.
 * Mọi thông số đổi theo tier trong một lần "dirty" (học từ shipper view.ts:265-271: tránh quét vật liệu nhiều lần).
 */
import {
  CascadedShadowGenerator, Color3, Color4, DefaultRenderingPipeline, DirectionalLight, HemisphericLight, ImageProcessingConfiguration,
  SSAO2RenderingPipeline, Vector3, type AbstractMesh, type Camera, type Scene,
} from '@babylonjs/core';
import { installShadowReadyCache } from './shadowReadyCache';
import { Atmosphere } from '@babylonjs/addons/atmosphere';
import type { TierConfig } from '@vn/engine';
import { sunPosition } from './sun';

export interface Environment {
  sun: DirectionalLight;
  shadows: CascadedShadowGenerator;
  atmosphere: Atmosphere | null;
  pipeline: DefaultRenderingPipeline;
  /** 0 ngày … 1 đêm (đèn cửa sổ, bảng hiệu) */
  night: number;
  hour: number;
  setTime(dayOfYear: number, hour: number): void;
  applyTier(cfg: TierConfig): void;
  addCaster(m: AbstractMesh): void;
  removeCaster(m: AbstractMesh): void;
  dispose(): void;
}

export function createEnvironment(scene: Scene, camera: Camera, cfg: TierConfig): Environment {
  scene.clearColor = new Color4(.55, .66, .78, 1);
  const sun = new DirectionalLight('sun', new Vector3(-.4, -1, .3), scene);
  sun.intensity = 1; sun.shadowMinZ = 0; sun.position.set(0, 200, 0);
  // ánh sáng lấp (skylight): ban ngày là bầu trời tán xạ chiếu vào hẻm khuất nắng (atmosphere chỉ cấp phần nhỏ
  // cho vật liệu PBR — hẻm 1,5 m giữa nhà 3 tầng gần như đen nếu thiếu), ban đêm là ánh trăng/đèn đô thị xanh lạnh
  const fill = new HemisphericLight('skyFill', new Vector3(0, 1, 0), scene);
  fill.diffuse = new Color3(.62, .72, .9); fill.groundColor = new Color3(.32, .27, .22); fill.intensity = 0; fill.specular = Color3.Black();

  let atmosphere: Atmosphere | null = null;
  try {
    if (Atmosphere.IsSupported(scene.getEngine())) {
      atmosphere = new Atmosphere('atmosphere', scene, [sun], {
        isLinearSpaceLight: true, isLinearSpaceComposition: true,
        aerialPerspectiveIntensity: 1.6, aerialPerspectiveSaturation: .9, aerialPerspectiveTransmittanceScale: 1.4,
        diffuseSkyIrradianceIntensity: 1.1, exposure: 1, originHeight: 0.005,
        groundAlbedo: { r: .25, g: .24, b: .22 },
      });
    }
  } catch (e) { console.warn('[render] Atmosphere không khả dụng, dùng bầu trời màu:', (e as Error).message); atmosphere = null; }
  if (!atmosphere) {
    const sky = new HemisphericLight('skyFallback', new Vector3(0, 1, 0), scene);
    sky.intensity = .7; sky.diffuse = new Color3(.85, .9, 1); sky.groundColor = new Color3(.3, .28, .25);
  }

  const shadows = new CascadedShadowGenerator(cfg.shadowSize, sun);
  installShadowReadyCache(shadows);
  const pipeline = new DefaultRenderingPipeline('pp', true, scene, [camera]);
  let ssao: SSAO2RenderingPipeline | null = null;

  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  ip.exposure = 1; ip.contrast = 1.12;

  const env: Environment = {
    sun, shadows, atmosphere, pipeline, night: 0, hour: 16.5,
    setTime(doy, hour) {
      env.hour = hour;
      const s = sunPosition(doy, hour);
      const d = s.dir;
      // dưới chân trời: giữ mặt trời ngay dưới đường chân trời để atmosphere tạo hoàng hôn/đêm
      sun.direction.set(-d.x, -Math.max(d.y, -0.2), -d.z);
      const day = Math.max(0, Math.min(1, (s.elevation * 180 / Math.PI + 4) / 10));
      env.night = 1 - day;
      sun.shadowEnabled = s.elevation > 0.02;
      // trời ban ngày: lấp mạnh, ấm dần lúc hoàng hôn; đêm: yếu, lạnh
      const golden = Math.max(0, 1 - s.elevation * 180 / Math.PI / 25);
      fill.intensity = day * (.75 - golden * .2) + env.night * .22;
      fill.diffuse.set(.62 + golden * .25 * day, .72 + golden * .05 * day, .9 - golden * .25 * day);
      if (env.night > .5) fill.diffuse.set(.45, .55, .8);
      if (!atmosphere) { sun.intensity = 2.2 * day; sun.diffuse = Color3.Lerp(new Color3(1, .55, .3), new Color3(1, .96, .9), Math.min(1, s.elevation * 3)); }
      // phơi sáng: ban ngày đủ sáng cho vùng bóng, ban đêm mở thêm vừa phải để đèn bảng hiệu/cửa sổ "ăn" ảnh
      ip.exposure = 1.45 + env.night * .35;
    },
    applyTier(c) {
      scene.blockMaterialDirtyMechanism = true;
      try {
        shadows.mapSize = c.shadowSize;
        shadows.numCascades = c.cascades; shadows.shadowMaxZ = c.shadowMaxZ; shadows.lambda = .88;
        shadows.stabilizeCascades = true; shadows.autoCalcDepthBounds = false; shadows.cascadeBlendPercentage = .1;
        shadows.usePercentageCloserFiltering = true; shadows.filteringQuality = c.shadowSize >= 4096 ? CascadedShadowGenerator.QUALITY_HIGH : CascadedShadowGenerator.QUALITY_MEDIUM;
        shadows.bias = .0008; shadows.normalBias = .02; shadows.darkness = 0; shadows.depthClamp = true;
        // MSAA: 4× chỉ ở cực cao (băng thông lớn ở độ phân giải đầy đủ trên GPU tầm trung như RX 570)
        pipeline.samples = c.mpx >= 4 ? 4 : 2;
        pipeline.fxaaEnabled = false;
        pipeline.bloomEnabled = c.bloom; pipeline.bloomThreshold = .95; pipeline.bloomWeight = .22; pipeline.bloomKernel = 64; pipeline.bloomScale = .5;
        pipeline.imageProcessingEnabled = true;
        pipeline.imageProcessing.vignetteEnabled = true; pipeline.imageProcessing.vignetteWeight = 1.4; pipeline.imageProcessing.vignetteColor = new Color4(0, 0, 0, 0);
        pipeline.chromaticAberrationEnabled = c.taa; pipeline.chromaticAberration.aberrationAmount = 6;
        pipeline.grainEnabled = true; pipeline.grain.intensity = 4; pipeline.grain.animated = true;
        pipeline.sharpenEnabled = true; pipeline.sharpen.edgeAmount = .18;
        if (c.ssao && !ssao) {
          try {
            ssao = new SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: .5, blurRatio: 1 }, [camera], true);
            const hq = c.mpx >= 4;
            ssao.radius = 1.4; ssao.totalStrength = 1.1; ssao.samples = hq ? 16 : 8; ssao.expensiveBlur = hq; ssao.maxZ = 160; ssao.minZAspect = .3; ssao.base = .1;
          } catch (e) { console.warn('[render] SSAO2 không khả dụng:', (e as Error).message); }
        } else if (!c.ssao && ssao) { ssao.dispose(); ssao = null; }
        camera.maxZ = c.maxZ;
      } finally { scene.blockMaterialDirtyMechanism = false; }
    },
    addCaster(m) { shadows.addShadowCaster(m, false); },
    removeCaster(m) { shadows.removeShadowCaster(m, false); },
    dispose() { ssao?.dispose(); pipeline.dispose(); shadows.dispose(); atmosphere?.dispose(); sun.dispose(); fill.dispose(); },
  };
  env.applyTier(cfg);
  return env;
}

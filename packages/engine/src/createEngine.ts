/**
 * Khởi tạo engine: WebGPU trước (render bundle, compute, WGSL gốc), lỗi/không hỗ trợ → WebGL2.
 * Mọi decoder/transcoder chạy từ /babylon/ (tự host, pin version — tools/fetch-babylon-decoders.mjs), không CDN.
 */
import { DracoDecoder, Engine, KhronosTextureContainer2, MeshoptCompression, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';

export type Backend = 'webgpu' | 'webgl2';
export interface EngineResult { engine: AbstractEngine; backend: Backend; adapter: string; fallbackReason?: string }

let decodersConfigured = false;
/** Trỏ decoder của Babylon về bản tự host. Gọi một lần trước khi nạp GLB nén. */
export function configureDecoders(base = '/babylon/'): void {
  if (decodersConfigured) return;
  decodersConfigured = true;
  DracoDecoder.DefaultConfiguration = {
    ...DracoDecoder.DefaultConfiguration,
    wasmUrl: `${base}draco_wasm_wrapper_gltf.js`,
    wasmBinaryUrl: `${base}draco_decoder_gltf.wasm`,
    fallbackUrl: `${base}draco_decoder_gltf.js`,
  };
  const k = `${base}ktx2Transcoders/1/`;
  KhronosTextureContainer2.URLConfig = {
    jsDecoderModule: `${base}babylon.ktx2Decoder.js`,
    wasmUASTCToASTC: `${k}uastc_astc.wasm`,
    wasmUASTCToBC7: `${k}uastc_bc7.wasm`,
    wasmUASTCToRGBA_UNORM: `${k}uastc_rgba8_unorm_v2.wasm`,
    wasmUASTCToRGBA_SRGB: `${k}uastc_rgba8_srgb_v2.wasm`,
    wasmUASTCToR8_UNORM: `${k}uastc_r8_unorm.wasm`,
    wasmUASTCToRG8_UNORM: `${k}uastc_rg8_unorm.wasm`,
    jsMSCTranscoder: `${k}msc_basis_transcoder.js`,
    wasmMSCTranscoder: `${k}msc_basis_transcoder.wasm`,
    wasmZSTDDecoder: `${base}zstddec.wasm`,
  };
  MeshoptCompression.Configuration = { decoder: { url: `${base}meshopt_decoder.js` } };
}

export interface CreateEngineOptions {
  /** ép backend (Cài đặt, hoặc ?backend=webgl2 để so sánh) */
  prefer?: Backend | 'auto';
  decoderBase?: string;
}

/**
 * Backend cho chế độ "Tự động". Đo 29/11/2026 (tools/qa/perf.mjs, RX 570, 1600×900, cùng cảnh/tier "high", ~950 lượt
 * vẽ): WebGL2 86–88 FPS, WebGPU 38–47 FPS — chi phí CPU mỗi lượt vẽ của đường WebGPU (chưa dùng render bundle) cao
 * hơn. Hình ảnh hai backend như nhau. Đổi về 'webgpu' khi bật snapshot rendering/render bundle cho tile tĩnh
 * (docs/ARCHITECTURE_PLAN.md — mục tối ưu WebGPU) và số đo vượt WebGL2.
 */
export const AUTO_BACKEND: Backend = 'webgl2';

export async function createEngine(canvas: HTMLCanvasElement, opts: CreateEngineOptions = {}): Promise<EngineResult> {
  const base = opts.decoderBase ?? '/babylon/';
  configureDecoders(base);
  const prefer = opts.prefer === 'auto' || !opts.prefer ? AUTO_BACKEND : opts.prefer;
  let fallbackReason: string | undefined;
  if (prefer !== 'webgl2') {
    try {
      if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, {
          // Khử răng cưa do hậu kỳ (TAA/FXAA) đảm nhiệm; MSAA của canvas tốn băng thông ở độ phân giải cao.
          antialias: false, stencil: true, powerPreference: 'high-performance',
          adaptToDeviceRatio: false,
          // bật mọi tính năng adapter hỗ trợ (timestamp-query để đo thời gian GPU thật, nén texture BC/ASTC…)
          enableAllFeatures: true,
          setMaximumLimits: true,
        });
        await engine.initAsync({ jsPath: `${base}glslang/glslang.js`, wasmPath: `${base}glslang/glslang.wasm` },
          { jsPath: `${base}twgsl/twgsl.js`, wasmPath: `${base}twgsl/twgsl.wasm` });
        const info = await adapterInfo();
        return { engine, backend: 'webgpu', adapter: info };
      }
      fallbackReason = 'Trình duyệt không hỗ trợ WebGPU';
    } catch (e) {
      fallbackReason = `WebGPU lỗi khi khởi tạo: ${(e as Error).message}`;
    }
  } else fallbackReason = opts.prefer === 'webgl2' ? 'Người chơi chọn WebGL2' : 'Tự động: WebGL2 đang nhanh hơn trên đường render hiện tại';
  const engine = new Engine(canvas, false, { stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: false, doNotHandleContextLost: false, adaptToDeviceRatio: false }, false);
  if (engine.webGLVersion < 2) throw Error('WEBGL2_REQUIRED');
  return { engine, backend: 'webgl2', adapter: webglRenderer(), fallbackReason };
}

async function adapterInfo(): Promise<string> {
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    const a = await gpu?.requestAdapter({ powerPreference: 'high-performance' });
    const i = a?.info;
    return i ? [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' ') : '';
  } catch { return ''; }
}

function webglRenderer(): string {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return r;
  } catch { return ''; }
}

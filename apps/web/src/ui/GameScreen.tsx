import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { CHAPTERS } from './chapters';
import { ChapterLoading } from './ChapterLoading';
import type { GameRuntime, RuntimeStats } from '../runtime/GameRuntime';
import type { Subtitle } from '../runtime/WorldLife';

const NavigationHud = lazy(() => import('./navigation/NavigationHud').then(module => ({ default: module.NavigationHud })));

const TIPS = [
  'Giữ Shift để chạy nước rút, Caps Lock để đi bộ chậm.',
  'Nhấn V để đổi vai camera khi đi trong hẻm hẹp.',
  'Nhấn M để mở bản đồ thành phố và tìm điểm đến.',
  'Đến gần người dân và nhấn E để trò chuyện.',
  'Nhấn Esc để tạm dừng và điều chỉnh thiết lập.',
];

export function GameScreen() {
  const { chapterId, settings, go, setSettings } = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<GameRuntime | null>(null);
  const wasLocked = useRef(false);
  const [progress, setProgress] = useState({ label: 'Chuẩn bị', f: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const mapOpenRef = useRef(false), mapHadPointer = useRef(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [stats, setStats] = useState<RuntimeStats | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState<Subtitle | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]!);
  const entry = CHAPTERS.find(c => c.id === chapterId) ?? CHAPTERS[0]!;

  useEffect(() => {
    let cancelled = false, rt: GameRuntime | null = null;
    (async () => {
      const [{ GameRuntime: RT }, chapter] = await Promise.all([import('../runtime/GameRuntime'), entry.load!()]);
      if (cancelled) return;
      rt = new RT({
        canvas: canvas.current!, chapter, backend: settings.backend, tier: settings.tier, settings,
        onProgress: (label, f) => !cancelled && setProgress({ label, f }),
        onStats: s => !cancelled && setStats(s),
        onPause: () => !cancelled && setPaused(true),
        onSubtitle: s => !cancelled && setSubtitle(s),
        onPrompt: t => !cancelled && setPrompt(t),
      });
      runtime.current = rt;
      await rt.start();
      if (!cancelled) setReady(true);
    })().catch(e => { if (!cancelled) { console.error(e); setError((e as Error).message); } });
    const onResize = () => runtime.current?.resize();
    window.addEventListener('resize', onResize);
    return () => { cancelled = true; window.removeEventListener('resize', onResize); rt?.dispose(); runtime.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id]);

  // phím ngoài gameplay: dịch chuyển nhanh, bảng thông số
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      const rt = runtime.current; if (!rt || !ready || paused || mapOpenRef.current) return;
      if (e.code === 'F3') { e.preventDefault(); setShowDiagnostics(value => !value); }
      const { TELEPORTS } = await import('../runtime/GameRuntime');
      const t = TELEPORTS.find(x => x.key === e.code);
      if (t) { setToast(`Dịch chuyển: ${t.name}…`); await rt.teleport(t.lat, t.lon); setToast(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, paused, setSettings]);

  // Esc khi đang khoá chuột: trình duyệt tự mở khoá và có thể không gửi keydown ⇒ mất khoá = tạm dừng
  useEffect(() => {
    const onLock = () => {
      const rt = runtime.current;
      if (!rt || !ready || paused || mapOpenRef.current || document.pointerLockElement === canvas.current) return;
      if (wasLocked.current) { rt.setPaused(true); setPaused(true); }
    };
    const track = () => { wasLocked.current = document.pointerLockElement === canvas.current; };
    document.addEventListener('pointerlockchange', onLock);
    document.addEventListener('pointerlockchange', track);
    return () => { document.removeEventListener('pointerlockchange', onLock); document.removeEventListener('pointerlockchange', track); };
  }, [ready, paused]);

  const changeMap = useCallback((open: boolean) => {
    // Set the ref before releasing pointer lock: its event must not open the pause menu over the atlas.
    mapOpenRef.current = open;
    if (open) mapHadPointer.current = document.pointerLockElement === canvas.current;
    setMapOpen(open);
    runtime.current?.setPaused(open);
    if (!open) {
      canvas.current?.focus();
      if (mapHadPointer.current) void canvas.current?.requestPointerLock?.()?.catch(() => {});
    }
  }, []);
  const resume = () => { setPaused(false); runtime.current?.setPaused(false); canvas.current?.requestPointerLock?.(); };
  const hour = stats ? `${String(Math.floor(stats.hour)).padStart(2, '0')}:${String(Math.floor((stats.hour % 1) * 60)).padStart(2, '0')}` : '';

  return (
    <div className="game">
      <canvas ref={canvas} className="game-canvas" tabIndex={0} />
      {(!ready || error) && <ChapterLoading entry={entry} progress={progress} tip={tip} error={error} onBack={() => go('chapters')} />}
      {ready && !paused && (
        <div className="hud">
          <div className="hud-top-left">
            <div className="objective"><b>Mục tiêu</b><span>Ra khỏi xóm và khám phá thành phố</span></div>
          </div>
          <div className="hud-top-right"><span className="clock">{hour}</span>{stats?.waiting && <span className="warn">Đang tải dữ liệu khu vực…</span>}</div>
          <div className="hud-bottom-left">
            <span className="loc">{stats ? `${stats.lat.toFixed(5)}°N  ${stats.lon.toFixed(5)}°E` : ''}</span>
            <span className="keys">WASD di chuyển · Shift chạy · E nói chuyện · Caps đi chậm · V đổi vai · Esc tạm dừng · M bản đồ · F3 thông số</span>
          </div>

          {showDiagnostics && stats && (
            <pre className="stats hud-diagnostics">{[
              `${stats.backend.toUpperCase()}  ${stats.adapter}`,
              `FPS ${stats.fps.toFixed(0)}  frame ${stats.frameMs.toFixed(1)} ms  GPU ${stats.gpuMs.toFixed(1)} ms`,
              `tier ${stats.tier}  scale ${stats.renderScale.toFixed(2)}`,
              `draw ${stats.drawCalls}  mesh ${stats.activeMeshes}  tris ${(stats.triangles / 1e6).toFixed(2)} M`,
              `tile ${stats.tilesVisible}/${stats.tilesLoaded}  chờ ${stats.tilesPending}  commit ${stats.lastCommitMs.toFixed(1)} ms`,
              `XCOL ${stats.xcolCells} ô  heap ${stats.heapMb.toFixed(0)} MB`,
              `xe ${stats.vehicles}  người ${stats.pedsVisible}/${stats.peds}`,
              `x ${stats.x.toFixed(1)}  z ${stats.z.toFixed(1)}  v ${stats.speed.toFixed(2)} m/s`,
            ].join('\n')}</pre>
          )}
          {toast && <div className="toast">{toast}</div>}
          {prompt && !subtitle && <div className="prompt">{prompt}</div>}
          {subtitle && <div className="npc-subtitle"><b>{subtitle.name}</b><small>{subtitle.occupation}</small><span>{subtitle.text}</span></div>}
          {!document.pointerLockElement && <div className="click-hint">Nhấp vào màn hình để điều khiển camera</div>}
        </div>
      )}
      {ready && runtime.current && <Suspense fallback={null}><NavigationHud source={runtime.current} expanded={mapOpen} active={!paused} onExpandedChange={changeMap} /></Suspense>}
      {paused && (
        <div className="pause">
          <div className="pause-card">
            <h2>Tạm dừng</h2>
            <button className="cta small" onClick={resume}><span>Tiếp tục</span></button>
            <label>Độ nhạy chuột <input type="range" min=".3" max="2.5" step=".05" value={settings.sensitivity}
              onChange={e => { setSettings({ sensitivity: +e.target.value }); runtime.current?.updateSettings({ ...useStore.getState().settings }); }} /></label>
            <label><input type="checkbox" checked={settings.invertY} onChange={e => { setSettings({ invertY: e.target.checked }); runtime.current?.updateSettings({ ...useStore.getState().settings }); }} /> Đảo trục dọc</label>
            <label><input type="checkbox" checked={settings.cameraShake} onChange={e => { setSettings({ cameraShake: e.target.checked }); runtime.current?.updateSettings({ ...useStore.getState().settings }); }} /> Rung camera nhẹ</label>
            <label>Chất lượng đồ hoạ
              <select value={settings.tier} onChange={e => { const t = e.target.value as typeof settings.tier; setSettings({ tier: t }); if (t !== 'auto') runtime.current?.setTier(t); }}>
                <option value="auto">Tự động</option><option value="low">Thấp</option><option value="medium">Trung bình</option><option value="high">Cao</option><option value="ultra">Cực cao</option>
              </select></label>
            <label>Backend đồ hoạ (áp dụng khi vào lại chương)
              <select value={settings.backend} onChange={e => setSettings({ backend: e.target.value as typeof settings.backend })}>
                <option value="auto">Tự động</option><option value="webgpu">WebGPU</option><option value="webgl2">WebGL2</option>
              </select></label>
            <label><input type="checkbox" checked={settings.npcVoice} onChange={e => setSettings({ npcVoice: e.target.checked })} /> Giọng nói NPC (thử nghiệm, áp dụng khi vào lại)</label>
            <label><input type="checkbox" checked={showDiagnostics} onChange={e => setShowDiagnostics(e.target.checked)} /> Hiện thông số hiệu năng (F3)</label>
            <button className="ghost" onClick={() => go('chapters')}>Thoát về chọn chương</button>
          </div>
        </div>
      )}
    </div>
  );
}

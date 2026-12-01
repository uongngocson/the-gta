import { useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import './title-screen.css';

/** Artwork is decorative; game actions remain native, keyboard-accessible controls. */
export function Home() {
  const go = useStore(state => state.go);
  const settings = useStore(state => state.settings);
  const setSettings = useStore(state => state.setSettings);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement);
    const key = (event: KeyboardEvent) => {
      if (event.code !== 'Enter' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || settingsDialog.current?.open) return;
      if (event.target instanceof HTMLElement && event.target.closest('button,input,select,textarea,a,[contenteditable="true"]')) return;
      event.preventDefault(); go('chapters');
    };
    document.addEventListener('fullscreenchange', changed); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', changed); window.removeEventListener('keydown', key); };
  }, [go]);
  const toggleFullscreen = async () => {
    setFullscreenError(null);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setFullscreenError('Nhấn F11 để mở chế độ toàn màn hình.'); }
  };
  return (
    <main className="title-screen" aria-labelledby="game-title">
      <img className="title-screen-art" src="/assets/title-screen/saigon-keyart.webp"
        srcSet="/assets/title-screen/saigon-keyart-1280.webp 1280w, /assets/title-screen/saigon-keyart.webp 1672w"
        sizes="100vw" width="1672" height="941" alt="" aria-hidden="true" fetchPriority="high" decoding="async" draggable={false} />
      <div className="title-screen-shade" aria-hidden="true" />
      <div className="title-screen-edition"><span />BẢN THỬ NGHIỆM</div>
      <section className="title-screen-content" aria-label="Menu chính">
        <h1 className="title-screen-logo" id="game-title">
          {logoFailed ? <span className="title-screen-logo-fallback">VIỆT NAM<small>OPEN WORLD</small></span>
            : <img src="/assets/title-screen/vietnam-open-world-logo.webp" width="1100" height="576" alt="Việt Nam Open World" draggable={false} onError={() => setLogoFailed(true)} />}
        </h1>
        <div className="title-screen-menu">
          <button type="button" className="title-screen-play" onClick={() => go('chapters')} aria-keyshortcuts="Enter"><span>CHƠI NGAY</span><i aria-hidden="true" /></button>
          <div className="title-screen-options">
            <button type="button" onClick={() => settingsDialog.current?.showModal()}>THIẾT LẬP</button><span aria-hidden="true" />
            <button type="button" onClick={() => void toggleFullscreen()} aria-pressed={fullscreen}>{fullscreen ? 'THOÁT TOÀN MÀN HÌNH' : 'TOÀN MÀN HÌNH'}</button>
          </div>
          {fullscreenError && <p className="title-screen-notice" role="status">{fullscreenError}</p>}
        </div>
      </section>
      <footer className="title-screen-footer"><span><kbd>ENTER</kbd> BẮT ĐẦU</span><span>TP. HỒ CHÍ MINH · VIỆT NAM</span></footer>
      <dialog ref={settingsDialog} className="title-settings" aria-labelledby="title-settings-heading" onClick={event => { if (event.target === event.currentTarget) settingsDialog.current?.close(); }}>
        <section>
          <p className="title-settings-eyebrow">VIỆT NAM · OPEN WORLD</p><h2 id="title-settings-heading">THIẾT LẬP</h2>
          <p className="title-settings-description">Thiết lập được lưu tự động và áp dụng khi vào game.</p>
          <div className="title-settings-row"><label htmlFor="title-quality">Chất lượng đồ họa</label><select id="title-quality" value={settings.tier} onChange={event => setSettings({ tier: event.target.value as typeof settings.tier })}>
            <option value="auto">Tự động</option><option value="low">Thấp</option><option value="medium">Cân bằng</option><option value="high">Cao</option><option value="ultra">Cực cao</option>
          </select></div>
          <div className="title-settings-row"><label htmlFor="title-sensitivity">Độ nhạy camera</label><input id="title-sensitivity" type="range" min=".3" max="2.5" step=".05" value={settings.sensitivity} onChange={event => setSettings({ sensitivity: Number(event.target.value) })} /></div>
          <div className="title-settings-row"><label htmlFor="title-shake">Rung camera</label><input id="title-shake" type="checkbox" checked={settings.cameraShake} onChange={event => setSettings({ cameraShake: event.target.checked })} /></div>
          <div className="title-settings-row"><label htmlFor="title-invert">Đảo trục camera dọc</label><input id="title-invert" type="checkbox" checked={settings.invertY} onChange={event => setSettings({ invertY: event.target.checked })} /></div>
          <button type="button" className="title-settings-done" onClick={() => settingsDialog.current?.close()}>XONG <kbd>ESC</kbd></button>
        </section>
      </dialog>
    </main>
  );
}

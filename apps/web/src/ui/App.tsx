import { useEffect, useState } from 'react';
import { useStore } from './store';
import { Home } from './Home';
import { ChapterSelect } from './ChapterSelect';
import { GameScreen } from './GameScreen';

/**
 * Hiện chỉ hỗ trợ máy tính (desktop/laptop) có chuột + bàn phím hoặc tay cầm. Máy tính bảng, điện thoại bị chặn
 * (quyết định 29/11/2026): con trỏ thô, chỉ cảm ứng, hoặc cạnh ngắn màn hình < 720 px CSS.
 */
function isUnsupportedDevice(): boolean {
  const ua = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (ua?.mobile) return true;
  const fine = matchMedia('(any-pointer: fine)').matches, coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse && !fine) return true;
  if (/iPad|iPhone|Android|Mobile|Tablet/i.test(navigator.userAgent)) return true;
  // iPadOS báo là Mac nhưng có cảm ứng nhiều điểm
  if (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) return true;
  return Math.min(screen.width, screen.height) < 720;
}

export function App() {
  const screen = useStore(s => s.screen);
  const [blocked] = useState(isUnsupportedDevice);
  useEffect(() => { document.body.dataset.screen = screen; }, [screen]);
  if (blocked) return (
    <div className="gate">
      <div className="gate-card">
        <div className="brand-mark">VN</div>
        <h1>Hiện chỉ hỗ trợ máy tính</h1>
        <p>Việt Nam Open World là game 3D thế giới mở, cần máy tính (desktop/laptop) với bàn phím + chuột hoặc tay cầm, và trình duyệt Chrome/Edge mới.</p>
        <p className="muted">Máy tính bảng và điện thoại chưa được hỗ trợ trong phiên bản này.</p>
      </div>
    </div>
  );
  return screen === 'home' ? <Home /> : screen === 'chapters' ? <ChapterSelect /> : <GameScreen />;
}

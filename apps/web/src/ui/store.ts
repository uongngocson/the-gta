import { create } from 'zustand';
import type { QualityTier, Backend } from '@vn/engine';

export type Screen = 'home' | 'chapters' | 'game';
export interface Settings { sensitivity: number; invertY: boolean; cameraShake: boolean; tier: QualityTier | 'auto'; backend: Backend | 'auto'; showStats: boolean; npcVoice: boolean }
const DEFAULTS: Settings = { sensitivity: 1, invertY: false, cameraShake: true, tier: 'auto', backend: 'auto', showStats: false, npcVoice: false };

function loadSettings(): Settings {
  try { const s = localStorage.getItem('vn.settings'); return s ? { ...DEFAULTS, ...JSON.parse(s) as Partial<Settings> } : DEFAULTS; } catch { return DEFAULTS; }
}
interface Store {
  screen: Screen; chapterId: string | null; settings: Settings;
  go(screen: Screen, chapterId?: string): void;
  setSettings(p: Partial<Settings>): void;
}
export const useStore = create<Store>((set, get) => ({
  screen: 'home', chapterId: null, settings: loadSettings(),
  go: (screen, chapterId) => set({ screen, chapterId: chapterId ?? get().chapterId }),
  setSettings: p => {
    const settings = { ...get().settings, ...p };
    try { localStorage.setItem('vn.settings', JSON.stringify(settings)); } catch { /* chế độ riêng tư: chỉ giữ trong phiên */ }
    set({ settings });
  },
}));

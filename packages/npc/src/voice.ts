/**
 * Lớp GIỌNG NÓI cắm-rút cho NPC. Gameplay chỉ gọi VoiceProvider.speak(); việc đổi sang TTS đám mây, giọng thu sẵn hay
 * mô hình giọng tự host sau này không chạm code gameplay. Mỗi lần nói trả `envelope(t)` 0..1 để nhép miệng.
 */
import type { VoiceSpec } from './profile';

export interface Utterance { text: string; voice: VoiceSpec; emotion?: 'neutral' | 'happy' | 'annoyed' | 'sad' | 'surprised' }
export interface SpeechHandle {
  /** thời lượng dự kiến (ms) — phụ đề và hội thoại dùng */
  durationMs: number;
  /** độ mở miệng 0..1 tại thời điểm t (ms từ lúc bắt đầu) */
  envelope(t: number): number;
  done: Promise<void>;
  cancel(): void;
}
export interface VoiceProvider { readonly id: string; speak(u: Utterance): SpeechHandle }

/** nhịp âm tiết tiếng Việt: mỗi từ ≈ một âm tiết; ~4,2 âm tiết/giây ở tốc độ 1 */
export function estimateDurationMs(text: string, rate = 1): number {
  const syllables = text.trim().split(/\s+/).filter(Boolean).length, pauses = (text.match(/[,.!?…]/g) ?? []).length;
  return Math.max(900, (syllables / (4.2 * rate)) * 1000 + pauses * 180);
}
/** đường bao nhép miệng tổng hợp theo âm tiết (dùng khi nhà cung cấp không có viseme) */
export function syllableEnvelope(text: string, durationMs: number): (t: number) => number {
  const n = Math.max(1, text.trim().split(/\s+/).length), per = durationMs / n;
  return t => { if (t < 0 || t > durationMs) return 0; const ph = (t % per) / per; return Math.sin(ph * Math.PI) * (.55 + .45 * Math.sin(t * .013)); };
}

/** Không phát âm — phụ đề + nhép miệng theo thời gian ước tính (mặc định, chạy mọi nơi). */
export class SilentVoiceProvider implements VoiceProvider {
  readonly id = 'silent';
  speak(u: Utterance): SpeechHandle {
    const durationMs = estimateDurationMs(u.text, u.voice.rate); let cancel = () => {};
    const done = new Promise<void>(res => { const t = setTimeout(res, durationMs); cancel = () => { clearTimeout(t); res(); }; });
    return { durationMs, envelope: syllableEnvelope(u.text, durationMs), done, cancel };
  }
}

/** Web Speech API (giọng vi-VN của hệ điều hành/trình duyệt nếu có) — thử nghiệm; không có giọng Việt ⇒ im lặng. */
export class WebSpeechVoiceProvider implements VoiceProvider {
  readonly id = 'webspeech';
  private fallback = new SilentVoiceProvider();
  static available(): boolean { return typeof speechSynthesis !== 'undefined' && speechSynthesis.getVoices().some(v => /^vi/i.test(v.lang)); }
  speak(u: Utterance): SpeechHandle {
    const voices = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices().filter(v => /^vi/i.test(v.lang)) : [];
    if (!voices.length) return this.fallback.speak(u);
    const utt = new SpeechSynthesisUtterance(u.text);
    utt.lang = 'vi-VN'; utt.pitch = Math.max(0, Math.min(2, u.voice.pitch)); utt.rate = Math.max(.5, Math.min(2, u.voice.rate));
    utt.voice = voices.find(v => (u.voice.gender === 'female' ? /female|nữ|hoaimy|an/i : /male|nam/i).test(v.name)) ?? voices[0]!;
    const durationMs = estimateDurationMs(u.text, u.voice.rate);
    let boundaryAt = -1e9; const start = performance.now();
    utt.onboundary = () => { boundaryAt = performance.now() - start; };
    const done = new Promise<void>(res => { utt.onend = () => res(); utt.onerror = () => res(); });
    speechSynthesis.speak(utt);
    return { durationMs, envelope: t => Math.max(0, 1 - Math.abs(t - boundaryAt - 90) / 160), done, cancel: () => speechSynthesis.cancel() };
  }
}

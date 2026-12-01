/**
 * Điều phối hội thoại: khoá NPC (dừng, quay mặt về người chơi), lấy câu từ DialogueSource, phát qua VoiceProvider,
 * phát sự kiện phụ đề, cấp độ mở miệng cho nhép môi. Một hội thoại tại một thời điểm; huỷ được (đi xa, mở menu).
 */
import { EventBus } from '@vn/shared';
import type { DialogueContext, DialogueSource } from './dialogue';
import type { NpcProfile } from './profile';
import type { SpeechHandle, VoiceProvider } from './voice';

export interface ConversationEvents extends Record<string, unknown> {
  start: { npc: NpcProfile };
  say: { npc: NpcProfile; text: string; durationMs: number };
  end: { npc: NpcProfile };
}

export class ConversationService {
  readonly events = new EventBus<ConversationEvents>();
  private active: { npc: NpcProfile; handle: SpeechHandle | null; started: number; cancelled: boolean } | null = null;
  private talks = new Map<string, number>();
  constructor(public voice: VoiceProvider, public dialogue: DialogueSource) {}

  get current(): NpcProfile | null { return this.active?.npc ?? null; }
  /** độ mở miệng 0..1 của NPC đang nói (gọi mỗi frame) */
  mouth(npcId: string): number {
    const a = this.active; if (!a || a.npc.id !== npcId || !a.handle) return 0;
    return a.handle.envelope(performance.now() - a.started);
  }
  async start(npc: NpcProfile, ctx: Omit<DialogueContext, 'times'>): Promise<void> {
    if (this.active) return;
    const times = (this.talks.get(npc.id) ?? 0); this.talks.set(npc.id, times + 1);
    const state = this.active = { npc, handle: null as SpeechHandle | null, started: 0, cancelled: false };
    this.events.emit('start', { npc });
    for (const line of this.dialogue.lines(npc, { ...ctx, times })) {
      if (state.cancelled) break;
      const h = this.voice.speak({ text: line.text, voice: npc.voice, emotion: line.emotion });
      state.handle = h; state.started = performance.now();
      this.events.emit('say', { npc, text: line.text, durationMs: h.durationMs });
      await h.done;
      await new Promise(r => setTimeout(r, 250));
    }
    this.active = null;
    this.events.emit('end', { npc });
  }
  cancel(): void { const a = this.active; if (!a) return; a.cancelled = true; a.handle?.cancel(); }
}

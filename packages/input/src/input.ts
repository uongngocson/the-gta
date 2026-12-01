/**
 * Lớp input ngữ nghĩa (port ý tưởng từ shipper src/input/input.ts): bàn phím, chuột (pointer lock), tay cầm cùng
 * một tập hành động. Ngữ cảnh 'ui' chặn điều khiển nhân vật (menu, chat…); mất focus/ẩn tab xoá phím đang giữ.
 * Không phụ thuộc Babylon — test được headless.
 */
export type Action = 'interact' | 'jump' | 'shoulder' | 'pause' | 'map' | 'phone' | 'walkToggle' | 'photo' | 'debug' | 'timeForward' | 'timeBack';
export type InputContext = 'gameplay' | 'ui';

const KEYMAP: Record<string, Action> = {
  KeyE: 'interact', Space: 'jump', KeyV: 'shoulder', Escape: 'pause', KeyM: 'map', Tab: 'phone', CapsLock: 'walkToggle',
  F2: 'photo', F3: 'debug', BracketRight: 'timeForward', BracketLeft: 'timeBack',
};
export const MOUSE_RADIANS_PER_PIXEL = 0.0022;

export class InputSystem {
  context: InputContext = 'gameplay';
  private keys = new Set<string>();
  private edges: Action[] = [];
  private lookX = 0; private lookY = 0;
  private walkLatched = false;
  private gamepadPrev = new Map<number, boolean>();
  private disposers: (() => void)[] = [];
  /** phần tử canvas để khoá chuột */
  private target: HTMLElement | null = null;

  attach(target: HTMLElement): void {
    this.target = target;
    const on = <K extends keyof WindowEventMap | 'visibilitychange'>(t: Window | HTMLElement | Document, type: K, fn: (e: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts); this.disposers.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, 'keydown', e => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const a = KEYMAP[e.code];
      if (this.context === 'gameplay' && (e.code.startsWith('Key') || e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Shift'))) e.preventDefault();
      if (!e.repeat && a) { this.edges.push(a); if (a === 'walkToggle') this.walkLatched = !this.walkLatched; }
      this.keys.add(e.code);
    });
    on(window, 'keyup', e => this.keys.delete(e.code));
    on(window, 'blur', () => this.keys.clear());
    on(document, 'visibilitychange', () => { if (document.hidden) this.keys.clear(); });
    on(target, 'click', () => { if (this.context === 'gameplay' && document.pointerLockElement !== target) void target.requestPointerLock?.({ unadjustedMovement: true })?.catch?.(() => target.requestPointerLock()); });
    on(window, 'mousemove', e => {
      if (this.context !== 'gameplay' || document.pointerLockElement !== target) return;
      this.lookX += e.movementX; this.lookY += e.movementY;
    });
    on(target, 'contextmenu', e => e.preventDefault());
  }
  get pointerLocked(): boolean { return !!this.target && document.pointerLockElement === this.target; }
  releasePointer(): void { if (this.pointerLocked) document.exitPointerLock(); }
  private down(...codes: string[]): boolean { return codes.some(c => this.keys.has(c)); }

  /** đọc trạng thái trong frame; gọi đúng một lần mỗi frame */
  poll(): { moveX: number; moveY: number; lookX: number; lookY: number; sprint: boolean; walk: boolean; actions: Action[] } {
    let mx = 0, my = 0, lx = this.lookX * MOUSE_RADIANS_PER_PIXEL, ly = this.lookY * MOUSE_RADIANS_PER_PIXEL;
    this.lookX = this.lookY = 0;
    const actions = this.edges.splice(0);
    let sprint = false;
    if (this.context === 'gameplay') {
      mx = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
      my = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
      sprint = this.down('ShiftLeft', 'ShiftRight');
      // tay cầm: cần trái di chuyển (vùng chết tròn), cần phải nhìn, A nhảy, nhấn cần trái = chạy nước rút
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        const dz = (x: number, y: number) => { const m = Math.hypot(x, y); return m < .18 ? [0, 0] : [x / m * (m - .18) / .82, y / m * (m - .18) / .82]; };
        const [ax, ay] = dz(pad.axes[0] ?? 0, pad.axes[1] ?? 0), [bx, by] = dz(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
        if (Math.abs(ax!) + Math.abs(ay!) > 0) { mx = ax!; my = -ay!; }
        lx += bx! * .045; ly += by! * .035;
        if (pad.buttons[10]?.pressed || pad.buttons[5]?.pressed) sprint = true;
        const edge = (i: number, a: Action) => { const p = !!pad.buttons[i]?.pressed, k = pad.index * 100 + i; if (p && !this.gamepadPrev.get(k)) actions.push(a); this.gamepadPrev.set(k, p); };
        edge(0, 'jump'); edge(2, 'interact'); edge(9, 'pause'); edge(11, 'shoulder');
      }
    } else { lx = ly = 0; }
    return { moveX: mx, moveY: my, lookX: lx, lookY: ly, sprint, walk: this.walkLatched || this.down('ControlLeft', 'AltLeft'), actions };
  }
  dispose(): void { for (const d of this.disposers) d(); this.disposers = []; this.keys.clear(); }
}

/** Event bus có kiểu, đồng bộ, không cấp phát khi phát (listener lưu trong mảng). Mỗi subscribe trả hàm huỷ. */
export class EventBus<Events extends Record<string, unknown>> {
  private readonly map = new Map<keyof Events, ((payload: never) => void)[]>();
  on<K extends keyof Events>(type: K, fn: (payload: Events[K]) => void): () => void {
    let list = this.map.get(type);
    if (!list) this.map.set(type, (list = []));
    list.push(fn as (payload: never) => void);
    return () => { const l = this.map.get(type); if (l) { const i = l.indexOf(fn as (payload: never) => void); if (i >= 0) l.splice(i, 1); } };
  }
  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const list = this.map.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) (list[i] as (p: Events[K]) => void)(payload);
  }
  /** số listener còn sống — dùng trong test rò rỉ khi chuyển chapter */
  count(): number { let n = 0; for (const l of this.map.values()) n += l.length; return n; }
  clear(): void { this.map.clear(); }
}

/**
 * Bộ phát animation tự viết (thay AnimationGroup) cho nhân vật người chơi:
 *  - clip đã retarget offline (tools/retarget) nạp thành Float32Array, lấy mẫu nội suy nlerp — không cấp phát mỗi frame;
 *  - trộn idle ↔ walk ↔ run theo tốc độ thật, PHA bước chân dùng chung (walk/run luôn cùng nhịp → không "trượt" khi
 *    chuyển), tốc độ phát = tốc độ di chuyển / tốc độ gốc của clip (đo từ bàn chân chạm đất) → chân không trượt;
 *  - lớp cộng thủ tục: nghiêng người vào cua, ngả trước khi tăng tốc, quay đầu nhẹ theo hướng camera.
 */
import { Quaternion, Vector3, type TransformNode } from '@babylonjs/core';

export interface AnimFile {
  version: 1; fps: number; forward: number[]; hipHeight: number;
  clips: Record<string, { duration: number; frames: number; loop: boolean; nativeSpeed: number; tracks: Record<string, number[]>; hips: number[] }>;
}
interface Clip { frames: number; duration: number; nativeSpeed: number; rot: Float32Array[]; hips: Float32Array }

const tmpA = new Quaternion(), tmpB = new Quaternion(), tmpC = new Quaternion(), tmpD = new Quaternion();

export class LocomotionAnimator {
  private readonly bones: TransformNode[];
  private readonly clips: Record<'idle' | 'walk' | 'run', Clip>;
  private readonly pelvis: TransformNode | null;
  private readonly spine: TransformNode[]; private readonly neck: TransformNode | null; private readonly head: TransformNode | null;
  private phase = 0; private idleTime = 0;
  private wWalk = 0; private wRun = 0; private wIdle = 1;
  /** góc nghiêng (rad) hiện tại — làm mượt */
  private lean = 0; private pitch = 0;
  private readonly hipOut = new Float32Array(3);
  /** clip phụ (tư thế tĩnh ride/sit, cử chỉ…) */
  private readonly extra = new Map<string, Clip>();
  /** thông tin clip (số frame, thời lượng, tốc độ gốc) — cho việc nướng VAT */
  clipInfo(clip: string): { frames: number; duration: number; nativeSpeed: number } | null {
    const c = this.extra.get(clip) ?? this.clips[clip as 'idle']; return c ? { frames: c.frames, duration: c.duration, nativeSpeed: c.nativeSpeed } : null;
  }
  /** đặt toàn thân theo clip tại thời điểm t (giây) — dùng khi nướng animation vào texture */
  poseAt(clip: string, t: number): void {
    const c = this.extra.get(clip) ?? this.clips[clip as 'idle']; if (!c) return;
    for (let b = 0; b < this.bones.length; b++) this.sample(c, t, b, this.bones[b]!.rotationQuaternion!);
    if (this.pelvis) { const a = this.hipOut; a.fill(0); this.sampleHips(c, t, 1, a); this.pelvis.position.set(a[0]!, a[1]!, a[2]!); }
  }
  has(clip: string): boolean { return this.extra.has(clip) || clip in this.clips; }
  /** đặt toàn thân theo frame đầu của một clip (tư thế tĩnh: ngồi xe máy, ngồi ghế) */
  applyPose(clip: string): void {
    const c = this.extra.get(clip) ?? this.clips[clip as 'idle']; if (!c) return;
    for (let b = 0; b < this.bones.length; b++) this.sample(c, 0, b, this.bones[b]!.rotationQuaternion!);
    if (this.pelvis) this.pelvis.position.set(c.hips[0]!, c.hips[1]!, c.hips[2]!);
  }
  /** xương hàm (nhép miệng khi nói) nếu rig có */
  jaw: TransformNode | null = null;
  private jawRest: Quaternion | null = null;
  /** độ mở miệng 0..1 (gọi sau update) */
  setMouth(open: number): void {
    if (!this.jaw) return;
    this.jawRest ??= this.jaw.rotationQuaternion!.clone();
    Quaternion.RotationAxisToRef(AXIS_Z, -open * .32, tmpA);
    this.jawRest.multiplyToRef(tmpA, this.jaw.rotationQuaternion!);
  }

  constructor(file: AnimFile, find: (name: string) => TransformNode | null) {
    const names = Object.keys(file.clips.walk!.tracks);
    this.bones = names.map(n => { const t = find(n); if (!t) throw Error(`ANIM_BONE_MISSING:${n}`); t.rotationQuaternion ??= Quaternion.Identity(); return t; });
    const load = (k: string): Clip => {
      const c = file.clips[k]; if (!c) throw Error(`ANIM_CLIP_MISSING:${k}`);
      return { frames: c.frames, duration: c.duration, nativeSpeed: c.nativeSpeed, rot: names.map(n => Float32Array.from(c.tracks[n]!)), hips: Float32Array.from(c.hips) };
    };
    this.clips = { idle: load('idle'), walk: load('walk'), run: load('run') };
    for (const k of Object.keys(file.clips)) if (!(k in this.clips)) this.extra.set(k, load(k));
    this.pelvis = find('Bip01 Pelvis');
    this.spine = ['Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2'].map(find).filter((t): t is TransformNode => !!t);
    this.neck = find('Bip01 Neck'); this.head = find('Bip01 Head');
    this.jaw = find('Bip01 MJaw'); if (this.jaw) this.jaw.rotationQuaternion ??= Quaternion.Identity();
  }
  /** tốc độ gốc của bước đi/chạy (m/s) — controller dùng để chọn tốc độ tự nhiên */
  get walkSpeed(): number { return this.clips.walk.nativeSpeed; }
  get runSpeed(): number { return this.clips.run.nativeSpeed; }

  private sample(c: Clip, t: number, bone: number, out: Quaternion): Quaternion {
    const f = (t / c.duration) * (c.frames - 1), i = Math.floor(f) % (c.frames - 1), u = f - Math.floor(f), d = c.rot[bone]!;
    const a = i * 4, b = (i + 1) * 4;
    tmpC.set(d[a]!, d[a + 1]!, d[a + 2]!, d[a + 3]!); tmpD.set(d[b]!, d[b + 1]!, d[b + 2]!, d[b + 3]!);
    return Quaternion.SlerpToRef(tmpC, tmpD, u, out);
  }
  private sampleHips(c: Clip, t: number, w: number, acc: Float32Array): void {
    const f = (t / c.duration) * (c.frames - 1), i = Math.floor(f) % (c.frames - 1), u = f - Math.floor(f), h = c.hips;
    for (let k = 0; k < 3; k++) acc[k] = acc[k]! + w * (h[i * 3 + k]! * (1 - u) + h[(i + 1) * 3 + k]! * u);
  }

  /**
   * speed: m/s thực tế; turnRate: rad/s (dương = rẽ trái); accel: m/s²; lookYaw: góc camera so với thân (rad)
   */
  update(dt: number, speed: number, turnRate: number, accel: number, lookYaw: number): void {
    const { idle, walk, run } = this.clips;
    // trọng số mục tiêu theo tốc độ: 0 → idle, tốc độ đi → walk, tốc độ chạy → run
    const sW = walk.nativeSpeed, sR = run.nativeSpeed;
    let tIdle = 0, tWalk = 0, tRun = 0;
    if (speed < .08) tIdle = 1;
    else if (speed < sW) { const k = speed / sW; tWalk = k; tIdle = 1 - k; }
    else if (speed < sR) { const k = (speed - sW) / (sR - sW); tWalk = 1 - k; tRun = k; }
    else tRun = 1;
    const blend = 1 - Math.exp(-dt * 10);
    this.wIdle += (tIdle - this.wIdle) * blend; this.wWalk += (tWalk - this.wWalk) * blend; this.wRun += (tRun - this.wRun) * blend;
    const sum = this.wIdle + this.wWalk + this.wRun || 1; this.wIdle /= sum; this.wWalk /= sum; this.wRun /= sum;

    // pha chung: quãng đường một chu kỳ nội suy giữa walk và run → nhịp chân khớp tốc độ di chuyển
    const loco = this.wWalk + this.wRun;
    const cycleDist = loco > 1e-3 ? (this.wWalk * sW * walk.duration + this.wRun * sR * run.duration) / loco : sW * walk.duration;
    if (speed > .05) this.phase = (this.phase + speed * dt / Math.max(.3, cycleDist)) % 1;
    else if (this.wIdle > .98) this.phase = 0;
    this.idleTime = (this.idleTime + dt) % idle.duration;

    const tw = this.phase * walk.duration, tr = this.phase * run.duration;
    for (let b = 0; b < this.bones.length; b++) {
      const q = this.bones[b]!.rotationQuaternion!;
      this.sample(idle, this.idleTime, b, tmpA);
      if (this.wWalk + this.wRun > 1e-3) {
        this.sample(walk, tw, b, tmpB); this.sample(run, tr, b, q);
        Quaternion.SlerpToRef(tmpB, q, this.wRun / (this.wWalk + this.wRun), tmpB);
        Quaternion.SlerpToRef(tmpA, tmpB, 1 - this.wIdle, q);
      } else q.copyFrom(tmpA);
    }
    if (this.pelvis) {
      const acc = this.hipOut; acc.fill(0);
      this.sampleHips(idle, this.idleTime, this.wIdle, acc); this.sampleHips(walk, tw, this.wWalk, acc); this.sampleHips(run, tr, this.wRun, acc);
      this.pelvis.position.set(acc[0]!, acc[1]!, acc[2]!);
    }
    // lớp cộng: nghiêng vào cua (tỉ lệ lực hướng tâm v·ω), ngả trước khi tăng tốc — chia đều cho các đốt sống
    const leanT = Math.max(-.22, Math.min(.22, turnRate * speed * .045)), pitchT = Math.max(-.08, Math.min(.12, accel * .025));
    this.lean += (leanT - this.lean) * (1 - Math.exp(-dt * 6)); this.pitch += (pitchT - this.pitch) * (1 - Math.exp(-dt * 4));
    if (this.spine.length) {
      // trục xương Bip01: X dọc thân, Z ngang (cúi/ngửa), Y trước-sau (nghiêng trái/phải)
      Quaternion.RotationYawPitchRollToRef(this.lean / this.spine.length, 0, -this.pitch / this.spine.length, tmpA);
      for (const s of this.spine) s.rotationQuaternion!.multiplyInPlace(tmpA);
    }
    // quay đầu theo camera (giới hạn ±50°, phần lớn ở đầu, phần nhỏ ở cổ)
    const look = Math.max(-.85, Math.min(.85, lookYaw)) * (1 - this.wRun * .6);
    if (this.neck) { Quaternion.RotationAxisToRef(AXIS_X, look * .35, tmpA); this.neck.rotationQuaternion!.multiplyInPlace(tmpA); }
    if (this.head) { Quaternion.RotationAxisToRef(AXIS_X, look * .5, tmpA); this.head.rotationQuaternion!.multiplyInPlace(tmpA); }
  }
}
const AXIS_X = new Vector3(1, 0, 0), AXIS_Z = new Vector3(0, 0, 1);

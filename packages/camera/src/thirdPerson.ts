/**
 * Camera góc thứ ba cho nhân vật đi bộ — theo các nguyên tắc thiết kế camera đã được kiểm chứng trong game thế giới
 * mở (camera "lò xo" + chống che khuất, xem "50 Camera Mistakes", Unreal "Six ingredients for a dynamic third person
 * camera"):
 *  1. Điểm tựa (pivot) bám nhân vật bằng lò xo tới hạn riêng cho ngang/dọc → không rung theo nhịp bước chân.
 *  2. Lệch vai phải (đổi vai bằng phím), khoảng cách + FOV tăng khi chạy nhanh (cảm giác tốc độ), giảm khi đứng yên.
 *  3. Chuột/cần phải điều khiển trực tiếp; không chạm chuột ~1,6 s khi đang di chuyển ⇒ camera tự quay dần ra sau lưng.
 *  4. Va chạm: quét hình cầu dọc tay đòn từ pivot; bị chắn thì kéo vào NGAY (không xuyên tường), hết chắn thì nhả ra
 *     CHẬM (không giật). Trong hẻm hẹp camera tự nâng cao và thu ngắn.
 *  5. Rung tay nhẹ (handheld) theo tốc độ — rất nhỏ, tắt được trong cài đặt.
 * Toạ độ đầu vào: khung cục bộ; camera đặt trong toạ độ CẢNH (trừ floating origin).
 */
import { UniversalCamera, Vector3, type Scene } from '@babylonjs/core';
import { clamp, wrapAngle, springDamp } from '@vn/shared';

export interface SolidQuery { solid(x: number, y: number, z: number, r: number): boolean }
export interface CameraTarget { x: number; y: number; z: number; yaw: number; speed: number; sprinting: boolean }

const PROBE_R = 0.22;
const LOOK_AT = new Vector3();

export class ThirdPersonCamera {
  readonly camera: UniversalCamera;
  yaw = 0; pitch = 0.18;
  sensitivity = 1; invertY = false; shake = true;
  shoulder: 1 | -1 = 1;
  private px = 0; private py = 0; private pz = 0; private vx = 0; private vy = 0; private vz = 0;
  private dist = 3.2; private distV = 0; private block = 99; private fov = 1.0; private shoulderX = .42;
  private idle = 0; private t = 0; private init = false;
  private readonly sp: [number, number] = [0, 0];

  constructor(scene: Scene) {
    this.camera = new UniversalCamera('playerCam', new Vector3(0, 2, -4), scene);
    this.camera.minZ = 0.08; this.camera.maxZ = 4500; this.camera.fov = this.fov;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;
  }
  /** chuột/cần phải: dx, dy theo radian */
  look(dx: number, dy: number): void {
    this.yaw = wrapAngle(this.yaw + dx * this.sensitivity);
    this.pitch = clamp(this.pitch + (this.invertY ? -dy : dy) * this.sensitivity, -1.15, 1.05);
    if (dx * dx + dy * dy > 1e-8) this.idle = 0;
  }
  swapShoulder(): void { this.shoulder = this.shoulder > 0 ? -1 : 1; }
  snapBehind(yaw: number): void { this.yaw = yaw; this.pitch = .18; this.init = false; }

  update(dt: number, t: CameraTarget, world: SolidQuery, originX: number, originZ: number): void {
    dt = Math.min(dt, 1 / 20); this.t += dt; this.idle += dt;
    // 1. pivot: ngang bám nhanh, dọc mềm (lọc nhấp nhô bước chân)
    const tx = t.x, ty = t.y + 1.55, tz = t.z;
    if (!this.init) { this.px = tx; this.py = ty; this.pz = tz; this.vx = this.vy = this.vz = 0; this.init = true; this.block = 99; }
    springDamp(this.px, this.vx, tx, .06, dt, this.sp); this.px = this.sp[0]; this.vx = this.sp[1];
    springDamp(this.pz, this.vz, tz, .06, dt, this.sp); this.pz = this.sp[0]; this.vz = this.sp[1];
    springDamp(this.py, this.vy, ty, .16, dt, this.sp); this.py = this.sp[0]; this.vy = this.sp[1];
    // 3. tự quay ra sau lưng khi đang chạy và người chơi không xoay chuột
    if (this.idle > 1.6 && t.speed > 1.2) {
      const k = 1 - Math.exp(-dt * (t.sprinting ? 1.6 : .9));
      this.yaw = wrapAngle(this.yaw + wrapAngle(t.yaw - this.yaw) * k);
      this.pitch += (.16 - this.pitch) * k * .6;
    }
    // 2. khoảng cách & FOV động
    const want = 2.9 + clamp(t.speed / 5, 0, 1) * .8 + (t.sprinting ? .35 : 0);
    springDamp(this.dist, this.distV, want, .35, dt, this.sp); this.dist = this.sp[0]; this.distV = this.sp[1];
    const fovT = (t.sprinting ? 1.12 : 1.0) + clamp(t.speed / 6, 0, 1) * .04;
    this.fov += (fovT - this.fov) * (1 - Math.exp(-dt * 3));
    this.shoulderX += (this.shoulder * .42 - this.shoulderX) * (1 - Math.exp(-dt * 6));

    // hướng nhìn: yaw quanh trục đứng, pitch dương = nhìn từ trên xuống
    const cp = Math.cos(this.pitch), sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    const back = { x: -sx * cp, y: Math.sin(this.pitch), z: -cz * cp };
    const right = { x: cz, z: -sx };
    // điểm tựa vai (lệch phải) — kiểm tra vai có bị tường chắn không, nếu có thì thu về giữa
    let sh = this.shoulderX;
    for (let s = 1; s >= 0; s -= .25) { if (!world.solid(this.px + right.x * sh * s, this.py, this.pz + right.z * sh * s, PROBE_R)) { sh *= s; break; } if (s === 0) sh = 0; }
    const ax = this.px + right.x * sh, ay = this.py, az = this.pz + right.z * sh;
    // 4. quét hình cầu dọc tay đòn
    let hit = this.dist;
    const steps = 18;
    for (let i = 1; i <= steps; i++) {
      const d = this.dist * i / steps;
      if (world.solid(ax + back.x * d, ay + back.y * d, az + back.z * d, PROBE_R)) { hit = Math.max(.35, d - this.dist / steps); break; }
    }
    if (hit < this.block) this.block = hit; else this.block += (hit - this.block) * (1 - Math.exp(-dt * 2.2));
    const d = Math.min(this.dist, this.block);
    // hẻm hẹp: khi bị kéo gần, nâng camera một chút để vẫn thấy đường phía trước
    const tight = clamp(1 - d / this.dist, 0, 1);
    let cx = ax + back.x * d, cy = ay + back.y * d + tight * .25, cz2 = az + back.z * d;
    // 5. rung tay rất nhẹ
    if (this.shake) {
      const k = .006 + clamp(t.speed / 6, 0, 1) * .012;
      cx += Math.sin(this.t * 1.7) * k; cy += Math.sin(this.t * 2.3 + 1) * k * .8; cz2 += Math.cos(this.t * 1.3) * k;
    }
    const cam = this.camera;
    cam.fov = this.fov;
    cam.position.set(cx - originX, cy, cz2 - originZ);
    const lookY = ay - .05 + Math.sin(this.pitch) * .2;
    cam.setTarget(LOOK_AT.set(ax - originX - back.x * 4, lookY - back.y * 4, az - originZ - back.z * 4)); // không cấp phát mỗi frame
  }
  /** vị trí camera (khung cục bộ) — cho streaming/âm thanh */
  worldPosition(originX: number, originZ: number): { x: number; y: number; z: number } {
    const p = this.camera.position; return { x: p.x + originX, y: p.y, z: p.z + originZ };
  }
}

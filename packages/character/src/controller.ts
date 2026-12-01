/**
 * Điều khiển nhân vật đi bộ (kinematic, tất định, chạy được headless để test):
 * - hướng di chuyển theo camera (third-person), tăng/giảm tốc có quán tính (cảm giác "có trọng lượng");
 * - xoay thân giới hạn tốc độ góc theo tốc độ chạy, quay gấp khi đảo chiều;
 * - va chạm/sàn hỏi WalkWorld (atlas XCOL + mặt nước + khu chi tiết), trượt dọc tường, bước lên bậc ≤ 0,4 m,
 *   rơi tự do khi hụt chân; dữ liệu va chạm chưa sẵn sàng ⇒ đứng chờ (không bao giờ rơi xuyên thế giới).
 * Toạ độ khung cục bộ (mét, gốc Bến Thành).
 */
import { clamp, wrapAngle } from '@vn/shared';

export interface GroundQuery { floor(x: number, z: number, y: number, r: number): number | null; ready(x: number, z: number, r?: number): boolean }
export interface MoveInput { x: number; y: number; walk: boolean; sprint: boolean }
export interface Gait { walk: number; jog: number; sprint: number }

const RADIUS = 0.3, GRAVITY = 22, SUBSTEP = 0.12;

export class PlayerController {
  x = 0; y = 0; z = 0; yaw = 0;
  speed = 0; vy = 0; grounded = true;
  /** đầu ra cho animator */
  turnRate = 0; accel = 0;
  /** độ cao hiển thị (làm mượt bước lên/xuống bậc) */
  visualY = 0;
  waiting = false;
  /** phía né vật cản gần nhất (+1/−1) — giữ ổn định, không lắc trái/phải */
  private slideSide: 1 | -1 = 1;
  /** giây còn nhớ phía né; hết thì cho chọn lại tự do */
  private slideMemory = 0;
  constructor(public gait: Gait) {}

  place(x: number, y: number, z: number, yaw: number): void { this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.speed = 0; this.vy = 0; this.visualY = y; }

  update(dt: number, input: MoveInput, cameraYaw: number, world: GroundQuery): void {
    dt = Math.min(dt, 1 / 20);
    if (!world.ready(this.x, this.z, 1.5)) { this.waiting = true; this.speed = 0; this.turnRate = 0; return; }
    this.waiting = false;
    // hướng mong muốn: input xoay theo camera (yaw Babylon: hướng (sin, cos) trên (x, z))
    const mag = Math.min(1, Math.hypot(input.x, input.y));
    const target = mag < .12 ? 0 : mag * (input.sprint ? this.gait.sprint : input.walk ? this.gait.walk : this.gait.jog);
    let desiredYaw = this.yaw;
    if (mag >= .12) desiredYaw = cameraYaw + Math.atan2(input.x, input.y);
    // quán tính: tăng tốc 7 m/s², phanh 11 m/s²
    const prev = this.speed, rate = target > this.speed ? 7 : 11;
    this.speed += clamp(target - this.speed, -rate * dt, rate * dt);
    if (!this.grounded) this.speed = prev; // trên không giữ đà
    this.accel = (this.speed - prev) / dt;
    // xoay thân: nhanh khi đi chậm, chậm hơn khi chạy nước rút; đảo chiều gấp thì quay tại chỗ nhanh
    const diff = wrapAngle(desiredYaw - this.yaw);
    const maxTurn = (Math.abs(diff) > 2.4 && this.speed < this.gait.jog ? 16 : this.speed > this.gait.jog + .3 ? 6 : 11) * dt;
    const turn = clamp(diff, -maxTurn, maxTurn);
    this.yaw = wrapAngle(this.yaw + turn);
    this.turnRate = turn / dt;
    // đi theo hướng thân (cung tròn tự nhiên), giảm tốc khi đang quay gấp
    const align = Math.max(0, Math.cos(diff));
    const v = this.speed * (.35 + .65 * align);
    let dist = v * dt;
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    this.slideMemory -= dt;
    while (dist > 1e-5) {
      const s = Math.min(SUBSTEP, dist); dist -= s;
      if (!this.tryMove(dx * s, dz * s, world)) {
        // Trượt/né vật cản: thử các hướng lệch dần ±30°, ±60°, ±90° với ĐỦ độ dài bước (bước theo trục X/Z kiểu cũ
        // có thể "thành công" với độ dài gần 0 khi đi gần song song trục ⇒ dậm chân tại chỗ giữa hai xe đậu — lỗi N2N).
        // Bước lệch được nhân cos(góc) để tốc độ tiến dọc vật cản tự nhiên; ưu tiên phía lần trước đã né (không lắc).
        // Chọn trong 16 hướng quanh thân hướng TRỐNG có tiến triển tốt nhất (cos với hướng muốn đi, cho phép lùi nhẹ
        // tới ~120°), cộng ưu tiên nhỏ cho phía đã né lần trước để không lắc. Không phụ thuộc thứ tự thử ⇒ không kẹt.
        // Hướng được chấm theo cos với hướng muốn đi; phía đang né (slideSide) được cộng 1 ⇒ giữ phía tới khi phía đó
        // hết đường (trễ/hysteresis) — tránh dao động trái↔phải giữa hai vật cản (lỗi N2N trong hẻm có xe đậu).
        let best = -9, bx = 0, bz = 0, bestSide: 1 | -1 = this.slideSide;
        for (let k = 1; k < 16; k++) {
          const ang = (k <= 8 ? k : k - 16) * Math.PI / 8, c = Math.cos(ang);
          if (c < -.5) continue;
          const sn = Math.sin(ang), mx = dx * c + dz * sn, mz = dz * c - dx * sn, len = s * Math.max(.4, c);
          if (world.floor(this.x + mx * len, this.z + mz * len, this.y, RADIUS) === null) continue;
          const side: 1 | -1 = ang > 0 ? 1 : -1, score = c + (side === this.slideSide ? (this.slideMemory > 0 ? 1 : .1) : 0);
          if (score > best) { best = score; bx = mx * len; bz = mz * len; bestSide = side; }
        }
        if (best === -9 || !this.tryMove(bx, bz, world)) { this.speed *= .5; break; }
        this.slideSide = bestSide; this.slideMemory = .6;
      }
    }
    // trọng lực / bám sàn
    const f = world.floor(this.x, this.z, this.y, RADIUS);
    if (f === null) { this.vy = 0; }
    else if (f < this.y - .05) { this.grounded = false; this.vy -= GRAVITY * dt; this.y = Math.max(f, this.y + this.vy * dt); if (this.y <= f + 1e-3) { this.y = f; this.vy = 0; this.grounded = true; } }
    else { this.y = f; this.vy = 0; this.grounded = true; }
    // làm mượt hiển thị khi bước lên/xuống bậc (không ảnh hưởng va chạm)
    this.visualY += (this.y - this.visualY) * (1 - Math.exp(-dt * (this.grounded ? 18 : 60)));
  }
  private tryMove(mx: number, mz: number, world: GroundQuery): boolean {
    const nx = this.x + mx, nz = this.z + mz, f = world.floor(nx, nz, this.y, RADIUS);
    if (f === null) return false;
    this.x = nx; this.z = nz;
    if (f > this.y) this.y = f; // bước lên bậc
    return true;
  }
}

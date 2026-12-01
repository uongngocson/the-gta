/**
 * Hồ sơ NPC — nền cho thoại và GIỌNG NÓI ở các chương sau. Mỗi NPC có danh tính ổn định (cùng khoá ⇒ cùng người),
 * tên tiếng Việt theo giới/tuổi, nghề theo trang phục model, tính cách, và tham số giọng (bộ đọc TTS sẽ dùng).
 * Hư cấu; không mô tả người thật.
 */
import { Rng, hashSeed } from '@vn/shared';

export type AgeGroup = 'child' | 'young' | 'adult' | 'senior';
export interface VoiceSpec {
  /** id giọng của nhà cung cấp TTS (null = chọn theo giới/tuổi) */
  voiceId: string | null;
  gender: 'male' | 'female';
  age: AgeGroup;
  /** 0.5–2, 1 = trung tính */
  pitch: number; rate: number;
  /** phương ngữ — TP.HCM mặc định giọng Nam Bộ */
  dialect: 'vi-VN-south' | 'vi-VN-north' | 'vi-VN-central';
}
export interface NpcProfile {
  id: string; name: string; gender: 'male' | 'female'; age: AgeGroup; occupation: string;
  /** 0..1 */ friendliness: number; busy: number; humor: number;
  modelId: string;
  voice: VoiceSpec;
  /** NPC cốt truyện (chương đăng ký) — không bị xoá khi đi khỏi khu vực */
  story?: boolean;
}

const HO = [['Nguyễn', 38], ['Trần', 11], ['Lê', 9.5], ['Phạm', 7], ['Huỳnh', 5], ['Hoàng', 3], ['Phan', 4.5], ['Võ', 4], ['Vũ', 2], ['Đặng', 2], ['Bùi', 2], ['Đỗ', 1.5], ['Hồ', 1.5], ['Ngô', 1.3], ['Dương', 1], ['Lý', .7]] as const;
const LOT = { male: ['Văn', 'Hữu', 'Đức', 'Minh', 'Quốc', 'Thanh', 'Công', 'Hoàng'], female: ['Thị', 'Ngọc', 'Thu', 'Thanh', 'Kim', 'Mỹ', 'Bích', 'Thúy'] };
const TEN = {
  male: ['Hùng', 'Dũng', 'Tuấn', 'Phúc', 'Long', 'Nam', 'Sơn', 'Tài', 'Lộc', 'Khang', 'Bảo', 'Tín', 'Thắng', 'Hiếu', 'Trí', 'Nhân', 'Tâm', 'Hải'],
  female: ['Lan', 'Hoa', 'Hương', 'Mai', 'Trang', 'Thảo', 'Ngân', 'Vy', 'Linh', 'Nhung', 'Hạnh', 'Diễm', 'Yến', 'Tuyết', 'Loan', 'Phượng', 'Hằng', 'Châu'],
};
const JOBS: Record<string, string[]> = {
  police: ['Công an phường', 'Cảnh sát giao thông'], medical: ['Y tá trạm y tế', 'Bác sĩ'], chef: ['Đầu bếp quán cơm'], delivery: ['Shipper'],
  child: ['Học sinh'], senior: ['Bán vé số', 'Ông/bà về hưu', 'Bán xôi sáng'],
  general: ['Xe ôm', 'Thợ hồ', 'Bán nước mía', 'Sinh viên', 'Nhân viên văn phòng', 'Tiểu thương chợ Xóm Chiếu', 'Thợ sửa xe', 'Công nhân cảng Khánh Hội', 'Bán hủ tiếu', 'Thợ may'],
};

function pickWeighted<T>(r: Rng, items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0); let x = r.next() * total;
  for (const [v, w] of items) { x -= w; if (x <= 0) return v; }
  return items[0]![0];
}

/** model → giới/tuổi/nhóm nghề (từ manifest thư viện người) */
export function modelTraits(m: { id: string; gender?: string; age?: string }): { gender: 'male' | 'female'; age: AgeGroup; group: string } {
  const gender = m.gender === 'Nữ' || /female/.test(m.id) ? 'female' : 'male';
  const age: AgeGroup = m.age === 'Trẻ em' || /child/.test(m.id) ? 'child' : /Trung niên|Lớn tuổi/.test(m.age ?? '') ? 'adult' : 'young';
  const group = /police/.test(m.id) ? 'police' : /medical/.test(m.id) ? 'medical' : /chef/.test(m.id) ? 'chef' : /delivery/.test(m.id) ? 'delivery' : age === 'child' ? 'child' : 'general';
  return { gender, age, group };
}

/** tạo hồ sơ tất định từ khoá ổn định (vd. "amb:<ô>:<slot>") và model */
export function generateProfile(key: string, model: { id: string; gender?: string; age?: string }): NpcProfile {
  const r = new Rng(hashSeed(key)), t = modelTraits(model);
  const age: AgeGroup = t.age === 'adult' && r.chance(.35) ? 'senior' : t.age;
  const ho = pickWeighted(r, HO), lot = r.pick(LOT[t.gender]), ten = r.pick(TEN[t.gender]);
  const jobs = JOBS[t.group === 'general' && age === 'senior' ? 'senior' : t.group] ?? JOBS.general!;
  const basePitch = age === 'child' ? 1.35 : t.gender === 'female' ? 1.15 : .9;
  return {
    id: key, name: `${ho} ${lot} ${ten}`, gender: t.gender, age, occupation: r.pick(jobs)!.replace('Ông/bà', t.gender === 'male' ? 'Ông' : 'Bà'),
    friendliness: r.range(.2, 1), busy: r.range(0, 1), humor: r.range(0, 1), modelId: model.id,
    voice: { voiceId: null, gender: t.gender, age, pitch: +(basePitch + r.range(-.08, .08)).toFixed(2), rate: +r.range(.92, 1.12).toFixed(2), dialect: 'vi-VN-south' },
  };
}

/** Danh bạ NPC: hồ sơ ổn định theo id; chương truyện đăng ký NPC cố định (có thoại/giọng riêng). */
export class NpcDirectory {
  private map = new Map<string, NpcProfile>();
  get(id: string): NpcProfile | undefined { return this.map.get(id); }
  /** lấy hoặc sinh hồ sơ NPC qua đường */
  ensure(key: string, model: { id: string; gender?: string; age?: string }): NpcProfile {
    let p = this.map.get(key); if (!p) { p = generateProfile(key, model); this.map.set(key, p); }
    return p;
  }
  register(p: NpcProfile): void { this.map.set(p.id, { ...p, story: true }); }
  /** giải phóng NPC qua đường không còn dùng (giữ NPC cốt truyện) */
  release(id: string): void { const p = this.map.get(id); if (p && !p.story) this.map.delete(id); }
  get size(): number { return this.map.size; }
}

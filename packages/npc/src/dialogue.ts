/**
 * Nguồn thoại cắm-rút. Hiện có BarkDialogue (câu ngắn ngữ cảnh: giờ trong ngày, nghề, tính cách, giọng Nam Bộ).
 * Chương truyện sẽ thay bằng thoại kịch bản (cây hội thoại) hoặc nguồn AI — cùng interface, không đổi gameplay.
 */
import { Rng, hashSeed } from '@vn/shared';
import type { NpcProfile } from './profile';

export interface DialogueContext { hour: number; playerName: string; times: number; place?: string }
export interface DialogueLine { speaker: 'npc' | 'player'; text: string; emotion?: 'neutral' | 'happy' | 'annoyed' | 'sad' | 'surprised' }
export interface DialogueSource { lines(npc: NpcProfile, ctx: DialogueContext): DialogueLine[] }

const GREET = {
  morning: ['Sáng sớm đi đâu đó con?', 'Chào buổi sáng nha!', 'Ăn sáng chưa? Đầu hẻm có xôi ngon lắm.'],
  noon: ['Trưa nắng quá trời, kiếm chỗ mát mà nghỉ.', 'Ăn cơm chưa? Cơm tấm đầu hẻm đó.'],
  evening: ['Chiều rồi, gió ngoài kênh mát dữ ha.', 'Đi đâu mà vội dữ vậy?'],
  night: ['Khuya rồi, về sớm đi nghen.', 'Tối nay hẻm mình cúp điện nữa không biết.'],
};
const BY_JOB: Record<string, string[]> = {
  'Shipper': ['Đơn này giao trễ là bị đánh giá một sao luôn á.', 'Hẻm này số nhà nhảy lung tung, kiếm muốn xỉu.'],
  'Bán vé số': ['Mua giùm tờ vé số đi con, chiều nay xổ nè!', 'Số đẹp lắm nè, mua đi lấy hên.'],
  'Xe ôm': ['Đi đâu chú chở cho, giá mềm thôi.', 'Bây giờ ai cũng đặt xe qua điện thoại hết trơn.'],
  'Công an phường': ['Đi đường nhớ đội mũ bảo hiểm nghen.', 'Có chuyện gì thì báo phường liền nha.'],
  'Cảnh sát giao thông': ['Chạy xe chậm thôi, hẻm có con nít.'],
  'Sinh viên': ['Sắp thi rồi mà chưa học chữ nào hết trơn.', 'Ở trọ quận Tư rẻ mà gần trường.'],
  'Bán nước mía': ['Ly nước mía tắc mát lạnh không?', 'Trời này uống nước mía là hết sảy.'],
  'Học sinh': ['Anh ơi chơi đá cầu không?', 'Mẹ em kêu về ăn cơm rồi.'],
};
const BUSY = ['Xin lỗi nha, đang gấp.', 'Để bữa khác nói chuyện nha!'];
const CLOSING = ['Thôi đi nha, có gì ghé chơi.', 'Giữ sức khỏe nghen!', 'Đi cẩn thận nha!'];

export class BarkDialogue implements DialogueSource {
  lines(npc: NpcProfile, ctx: DialogueContext): DialogueLine[] {
    const r = new Rng(hashSeed(`${npc.id}:${ctx.times}:${Math.floor(ctx.hour)}`));
    if (npc.busy > .8 && r.chance(.6)) return [{ speaker: 'npc', text: r.pick(BUSY), emotion: 'annoyed' }];
    const slot = ctx.hour < 11 ? 'morning' : ctx.hour < 15 ? 'noon' : ctx.hour < 19 ? 'evening' : 'night';
    const out: DialogueLine[] = [{ speaker: 'npc', text: r.pick(GREET[slot]), emotion: npc.friendliness > .5 ? 'happy' : 'neutral' }];
    const job = BY_JOB[npc.occupation];
    if (job && r.chance(.8)) out.push({ speaker: 'npc', text: r.pick(job), emotion: 'neutral' });
    if (npc.friendliness > .6) out.push({ speaker: 'npc', text: r.pick(CLOSING), emotion: 'happy' });
    return out;
  }
}

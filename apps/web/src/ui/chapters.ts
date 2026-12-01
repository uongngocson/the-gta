/** Danh mục 5 chương. Chỉ chương có `load` mới chơi được; chapter nạp động (Home không kéo engine vào bundle). */
import type { Chapter } from '@vn/chapter-sdk';

export interface ChapterEntry { id: string; order: number; title: string; subtitle: string; summary: string; accent: string; load?: () => Promise<Chapter> }

export const CHAPTERS: ChapterEntry[] = [
  { id: 'kenh-te', order: 1, title: 'Xóm Kênh Tẻ', subtitle: 'Quận 4 · Khởi đầu', accent: '#ff3d9a',
    summary: 'Lớn lên trong xóm nhà sàn ven Kênh Tẻ. Bước ra khỏi con hẻm và tự do khám phá toàn bộ TP.HCM.',
    load: () => import('@vn/chapter-free-roam').then(m => m.default) },
  { id: 'shipper', order: 2, title: 'Phố Chạy', subtitle: 'Shipper · Xe ôm công nghệ', accent: '#ffb020',
    summary: 'Chạy đơn, giao hàng, chở khách khắp Sài Gòn — chuyển từ game Phố Chạy sang thế giới chung.' },
  { id: 'prison', order: 3, title: 'Một Ngày Mới', subtitle: 'Trại giam · Làm lại cuộc đời', accent: '#5ad1ff',
    summary: 'Những ngày sau song sắt: lịch sinh hoạt, lao động, các mối quan hệ — chuyển từ game Một Ngày Mới.' },
  { id: 'ch4', order: 4, title: 'Chương 4', subtitle: 'Đang phát triển', accent: '#9b7bff', summary: 'Nội dung đang được thiết kế.' },
  { id: 'ch5', order: 5, title: 'Chương 5', subtitle: 'Đang phát triển', accent: '#38e1a8', summary: 'Nội dung đang được thiết kế.' },
];

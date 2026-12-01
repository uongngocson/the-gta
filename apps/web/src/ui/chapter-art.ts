/** Presentation only: chapter availability and loading remain owned by chapters.ts / runtime. */
export const CHAPTER_ART = {
  'kenh-te': { image: 'kenh-te', position: '64% 48%', headline: ['Hẻm nhỏ.', 'Hành trình lớn.'], description: 'Từ một con hẻm ven Kênh Tẻ, mở ra cả một Sài Gòn để khám phá.' },
  shipper: { image: 'shipper', position: '62% 50%', headline: ['Phố quen.', 'Hành trình mới.'], description: 'Những con phố, những cuộc hẹn. Thành phố đang chờ bạn lăn bánh.' },
  prison: { image: 'prison', position: '65% 50%', headline: ['Ngày hôm qua.', 'Khởi đầu mới.'], description: 'Mỗi ngày là một cơ hội để viết tiếp câu chuyện của mình.' },
  ch4: { image: 'kenh-te', position: '25% 50%', headline: ['Một chương mới.', 'Đang chờ phía trước.'], description: '' },
  ch5: { image: 'shipper', position: '20% 50%', headline: ['Một chương mới.', 'Đang chờ phía trước.'], description: '' },
} as const;
export function chapterArt(id: string) { return CHAPTER_ART[id as keyof typeof CHAPTER_ART] ?? CHAPTER_ART['kenh-te']; }
export function artUrl(image: string, small = false) { return `/assets/chapters/${image}${small ? '-1280' : ''}.webp`; }
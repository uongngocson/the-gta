import type { ChapterEntry } from './chapters';
import { artUrl, chapterArt } from './chapter-art';
import './campaign.css';

interface Props { entry: ChapterEntry; progress: { label: string; f: number }; tip: string; error: string | null; onBack: () => void }
/** No timer or simulated percentage. This surface reflects runtime progress and unmounts when ready. */
export function ChapterLoading({ entry, progress, tip, error, onBack }: Props) {
  const art = chapterArt(entry.id);
  const percent = Math.round(Math.max(0, Math.min(1, Number.isFinite(progress.f) ? progress.f : 0)) * 100);
  const phase = percent < 8 ? 'Đang mở hành trình' : percent < 15 ? 'Đang đưa thành phố vào tầm mắt' : percent < 58 ? 'Đang đánh thức khu phố' : percent < 64 ? 'Đang mở những con đường' : percent < 66 ? 'Đang chuẩn bị nhân vật' : percent < 70 ? 'Đang đưa nhịp sống vào thành phố' : percent < 94 ? 'Đang chuẩn bị khu vực quanh bạn' : 'Sắp sẵn sàng';
  return <section className={`campaign chapter-loading${error ? ' has-error' : ''}`} aria-label={error ? 'Không tải được chương' : `Đang tải ${entry.title}`} aria-busy={!error} data-stage={progress.label}>
    <img className="campaign-art" src={artUrl(art.image)} srcSet={`${artUrl(art.image, true)} 1280w, ${artUrl(art.image)} 1672w`} sizes="100vw" style={{ objectPosition: art.position }} alt="" fetchPriority="high" />
    <div className="campaign-shade" aria-hidden="true" />
    <header className="campaign-header">
      <img className="campaign-brand" src="/assets/title-screen/vietnam-open-world-logo.webp" width="1100" height="576" alt="Việt Nam Open World" />
      <span className="campaign-world"><i /> SÀI GÒN<small>CHƯƠNG {String(entry.order).padStart(2, '0')} · {entry.title.toLocaleUpperCase('vi')}</small></span>
    </header>
    <div className="chapter-loading-story">
      <p className="campaign-kicker"><span /> {entry.subtitle}</p>
      <h1>{error ? <>Hành trình<br /><em>chưa thể bắt đầu.</em></> : <>{art.headline[0]}<br /><em>{art.headline[1]}</em></>}</h1>
      <p className="campaign-description">{error ? 'Thành phố chưa tải xong. Hãy quay lại chọn chương và thử lại.' : art.description}</p>
      {error && <div className="chapter-loading-error" role="alert"><button className="campaign-start" onClick={onBack}>QUAY LẠI CHỌN CHƯƠNG <span aria-hidden="true">←</span></button><details><summary>Chi tiết lỗi</summary><p>{error}</p></details></div>}
    </div>
    {!error && <footer className="chapter-loading-footer">
      <div className="chapter-loading-status"><span role="status"><i aria-hidden="true" />{phase}</span><span className="chapter-loading-percent">{percent}<small>%</small></span></div>
      <progress className="chapter-loading-progress" max={100} value={percent} aria-label="Tiến độ tải chương" />
      <div className="chapter-loading-tip"><span><b aria-hidden="true">ϟ</b>{tip}</span><span className="chapter-loading-tip-caption">KHÁM PHÁ THEO CÁCH CỦA BẠN</span></div>
    </footer>}
  </section>;
}
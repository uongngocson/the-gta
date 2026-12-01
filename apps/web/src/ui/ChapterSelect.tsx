import { useEffect } from 'react';
import { useStore } from './store';
import { CHAPTERS } from './chapters';
import { artUrl, chapterArt } from './chapter-art';
import './campaign.css';

function Lock() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5z"/><path d="M12 14v3"/></svg>;
}

export function ChapterSelect() {
  const go = useStore(s => s.go);
  const entry = CHAPTERS.find(c => c.load)!;
  const art = chapterArt(entry.id);
  const [titleLead, ...titleRest] = entry.title.split(' ');
  const chapterNumber = String(entry.order).padStart(2, '0');
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Escape') { event.preventDefault(); go('home'); }
      if (event.code === 'Enter' && !(event.target instanceof HTMLElement && event.target.closest('button,a,input,select,textarea'))) {
        event.preventDefault(); go('game', entry.id);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go, entry.id]);
  return (
    <main className="campaign chapters" aria-labelledby="campaign-heading">
      <img className="campaign-art" src={artUrl(art.image)} srcSet={`${artUrl(art.image, true)} 1280w, ${artUrl(art.image)} 1672w`} sizes="100vw" style={{ objectPosition: art.position }} alt="" fetchPriority="high" />
      <div className="campaign-shade" aria-hidden="true" />
      <header className="campaign-header">
        <div className="campaign-heading-group">
          <button className="campaign-back" aria-label="‹ Trang chủ" onClick={() => go('home')}><span aria-hidden="true">←</span> TRANG CHỦ</button>
          <span className="campaign-separator" aria-hidden="true" />
          <h1 id="campaign-heading">Chọn chương</h1>
        </div>
        <span className="campaign-world"><i /> SÀI GÒN <small>MỘT THẾ GIỚI · NHIỀU CÂU CHUYỆN</small></span>
      </header>
      <section className="campaign-story" aria-labelledby="chapter-title">
        <p className="campaign-kicker"><span /> CHƯƠNG {chapterNumber} <b>KHỞI ĐẦU</b></p>
        <h2 id="chapter-title">{titleLead}<br /><em>{titleRest.join(' ')}</em><span className="campaign-period">.</span></h2>
        <p className="campaign-location">QUẬN 4 · TP. HỒ CHÍ MINH</p>
        <p className="campaign-description">{art.description}</p>
        <button className="campaign-start" onClick={() => go('game', entry.id)}><span>BẮT ĐẦU CÂU CHUYỆN</span><span aria-hidden="true">↗</span></button>
      </section>
      <section className="campaign-chapters" aria-label="Danh sách chương">
        <div className="campaign-strip-caption"><span>CÁC CHƯƠNG</span><span>{chapterNumber} <i>/</i> {String(CHAPTERS.length).padStart(2, '0')}</span></div>
        <div className="chapter-grid">{CHAPTERS.map(c => {
          const playable = !!c.load, cover = chapterArt(c.id), mystery = c.order > 3;
          return <button key={c.id} className={`chapter-card${playable ? (c.id === entry.id ? ' is-current' : '') : ' locked'}${mystery ? ' is-mystery' : ''}`} disabled={!playable} onClick={() => playable && go('game', c.id)} aria-label={`${c.title} · ${playable ? 'Chơi' : 'Sắp ra mắt'}`}>
            <img src={`/assets/chapters/${cover.image}-560.webp`} alt="" style={{ objectPosition: cover.position }} loading="eager" />
            <span className="chapter-card-shade" />
            <span className="chapter-card-top"><span className="chapter-number">{String(c.order).padStart(2, '0')}</span>{!playable && <Lock />}{playable && <span className="chapter-available">CÓ THỂ CHƠI</span>}</span>
            <span className="chapter-card-copy"><span className="chapter-card-title">{c.title}</span><span className="chapter-card-state">{playable ? c.subtitle.toLocaleUpperCase('vi') : 'SẮP RA MẮT'}{playable && <span aria-hidden="true"> ↗</span>}</span></span>
          </button>;
        })}</div>
      </section>
      <footer className="campaign-footer"><span><kbd>ESC</kbd> Quay lại</span><span><kbd>ENTER</kbd> Bắt đầu chương {chapterNumber}</span><span className="campaign-footer-world">VIỆT NAM <i>OPEN WORLD</i></span></footer>
    </main>
  );
}
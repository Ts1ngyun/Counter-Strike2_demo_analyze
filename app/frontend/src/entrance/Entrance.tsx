import React, {useEffect} from 'react';
import {useI18n} from '../i18n';
import './entrance.css';

export default function Entrance({onEnter}:{onEnter:()=>void}) {
  const {t, lang} = useI18n();
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onEnter(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onEnter]);
  return <main className="entrance" aria-label={t('app.title')}>
    <div className="entrance-top"><span className="entrance-local"><i />{t('app.local')}</span><button type="button" onClick={onEnter} aria-label={t('entrance.skip')}>{t('entrance.skip')} <span>ESC ↗</span></button></div>
    <section className="entrance-sheet" aria-labelledby="entrance-title">
      <span className="entrance-coord" aria-hidden="true">52°22′N / 4°54′E</span>
      <span className="entrance-rail" aria-hidden="true">CS2 / LOCAL / 001</span>
      <div className="entrance-index" aria-hidden="true"><b>01</b><span>MATCH<br/>LEDGER</span></div>
      <div className="entrance-copy">
        <span className="entrance-kicker">{t('entrance.kicker')}</span>
        <h1 id="entrance-title">{t('entrance.headline')}<br/><em>{t('entrance.headline2')}</em></h1>
        <p>{t('entrance.body')}</p>
        <div className="entrance-actions">
          <button type="button" className="entrance-enter" onClick={onEnter} autoFocus>{t('entrance.enter')} <span aria-hidden="true">→</span></button>
          <span>{t('entrance.note')}</span>
        </div>
      </div>
      <div className="entrance-mark" aria-hidden="true"><span>DEMO</span><strong>LAB</strong><i /></div>
      <div className="entrance-grid" aria-hidden="true">{Array.from({length: 9}, (_, i) => <i key={i} />)}</div>
      <div className="entrance-stamp" aria-hidden="true"><b>NO UPLOAD</b><span>LOCAL ONLY · 127.0.0.1</span><i /></div>
      <div className="entrance-bottom" aria-hidden="true"><span>OBSERVE / EXPLAIN / REPLAY</span><span>{lang === 'zh' ? '每一份证据都能回到时间步' : 'Every claim can return to a tick'}</span></div>
    </section>
    <footer className="entrance-footer"><span>CS2 DEMO LAB · 2026</span><span>{lang === 'zh' ? '离线运行 · 不收集录像' : 'Offline · no demo collection'}</span></footer>
  </main>;
}

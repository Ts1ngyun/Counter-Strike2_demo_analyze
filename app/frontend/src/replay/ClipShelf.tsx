import { useState } from 'react';
import type { Obj } from '../app/format';
import { L, type Lang } from '../i18n';

type Props = {
  lang: Lang;
  demo?: string;
  map: string;
  tickSeconds: number | null;
  entries: Obj[];
  title: string;
  setTitle: (value: string) => void;
  save: () => void;
  disabled: boolean;
  visit: (entry: Obj) => void;
  error: string;
};
export function ClipShelf({
  lang,
  demo,
  map,
  tickSeconds,
  entries,
  title,
  setTitle,
  save,
  disabled,
  visit,
  error,
}: Props) {
  const [visible, setVisible] = useState(12);
  const t = (zh: string, en: string) => L(zh, en, lang);
  function download() {
    const clips = entries.map((e) => ({
      round: e.round_id,
      start_tick: e.tick,
      end_tick: e.end_tick ?? null,
      player: e.player_id,
      title: e.title,
      note: e.note,
    }));
    const data = {
      format: 'cs2-demo-lab/cut-list/1',
      demo_hash: demo ?? null,
      map,
      tick_seconds: tickSeconds,
      clips,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clips-' + (demo?.slice(0, 12) || 'match') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="studio-section">
      <h3>{t('本场集锦单', 'Match cut list')}</h3>
      <label>
        {t('片段名称', 'Take name')}
        <input maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <button type="button" disabled={disabled} onClick={save}>
        {t('加入集锦单', 'Add to cut list')}
      </button>
      {error && <p role="alert">{error}</p>}
      {entries.length > 0 && (
        <>
          <ul className="studio-cuts">
            {entries
              .slice(-visible)
              .reverse()
              .map((e) => (
                <li key={e.id}>
                  <button onClick={() => visit(e)} type="button">
                    <strong>{e.title}</strong>
                    <small>
                      {e.round_id} · {e.tick}
                      {e.end_tick != null ? ' → ' + e.end_tick : ''}
                    </small>
                  </button>
                </li>
              ))}
          </ul>
          {entries.length > visible && (
            <button type="button" onClick={() => setVisible(visible + 12)}>
              {t('更多已存片段', 'More saved cuts')} · {visible}/{entries.length}
            </button>
          )}
          <button type="button" onClick={download}>
            {t('下载片段清单', 'Download cut list')} · JSON
          </button>
        </>
      )}
    </section>
  );
}

import {localizeError} from './app/api';
import React, {useEffect, useState} from 'react';
import {formatDate} from './app/format';
import {tr} from './i18n';
import {useI18n} from './i18n';

type Obj = Record<string, any>;

export default function ArchiveBatch({archive, result, revision, onSaved, onBusyChange}: {archive: Obj; result: Obj | null; revision: number; onSaved: () => Promise<void>; onBusyChange: (busy: boolean) => void}) {
  const {lang} = useI18n();
  const T = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [jobs, setJobs] = useState<Obj[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [players, setPlayers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<Obj | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/jobs', {signal: controller.signal})
      .then(async r => { if (!r.ok) throw Error(tr('比赛列表读取失败', 'Could not read the match list')); return r.json(); })
      .then(list => setJobs(list.filter((j: Obj) => ['succeeded', 'partial'].includes(j.status))))
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, [revision, result?.job_id]);

  const roster = Array.from(new Map<string, Obj>([...(archive.players || []), ...(result?.players || [])].map((p: Obj) => [p.player_id, p] as [string, Obj])).values());

  async function save() {
    setBusy(true); onBusyChange(true); setError(''); setOutcome(null);
    try {
      const response = await fetch('/api/profiles/' + archive.id + '/batch-entries', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({job_ids: chosen, player_ids: players})});
      const data = await response.json();
      if (!response.ok) throw Error(localizeError(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail),response.status));
      setOutcome(data);
      await onSaved();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); onBusyChange(false); }
  }

  return (
    <section className="archive-batch" aria-label={T('批量收录','Batch save')}>
      <div className="batch-head">
        <div><h3>{T('批量收录','Batch save')}</h3><p>{T('选择已完成的比赛和 SteamID。每场独立保存，失败不影响其余比赛；上限 100 场 / 64 个 ID。','Choose finished matches and SteamIDs. Each match saves independently; failures do not block the rest. Limits: 100 matches / 64 IDs.')}</p></div>
        <span className="count-badge">{chosen.length} {T('场','matches')} · {players.length} ID</span>
      </div>
      {error && <p role="alert" className="alert error">{error}</p>}
      <div className="batch-columns">
        <div className="batch-choice">
          <div className="batch-choice-head"><strong>{T('比赛','Matches')}</strong><span>{T('已选','Selected')} {chosen.length} / 100</span></div>
          <div className="batch-listbox">
            {jobs.map(j => (
              <label key={j.id} className="batch-option">
                <input type="checkbox" disabled={busy || (!chosen.includes(j.id) && chosen.length >= 100)} checked={chosen.includes(j.id)} onChange={e => setChosen(e.target.checked ? [...chosen, j.id] : chosen.filter(id => id !== j.id))} />
                <span>{j.filename}<small>{j.map_name || tr('未知地图', 'Unknown map')} · {tr('导入', 'Imported')} {formatDate(j.created)} · {j.id.slice(0, 8)}</small></span>
              </label>
            ))}
            {!jobs.length && <p className="muted">{T('暂无可收录的已完成比赛。','No finished matches available.')}</p>}
          </div>
        </div>
        <div className="batch-choice">
          <div className="batch-choice-head"><strong>{T('玩家 SteamID','Player SteamID')}</strong><span>{T('已选','Selected')} {players.length} / 64</span></div>
          <div className="batch-listbox">
            {roster.map(p => (
              <label key={p.player_id} className="batch-option">
                <input type="checkbox" disabled={busy || (!players.includes(p.player_id) && players.length >= 64)} checked={players.includes(p.player_id)} onChange={e => setPlayers(e.target.checked ? [...players, p.player_id] : players.filter(id => id !== p.player_id))} />
                <span>{p.name}<small>{p.player_id}</small></span>
              </label>
            ))}
            {!roster.length && <p className="muted">{T('先选择一场已完成比赛，或在档案中保存一个玩家。','Choose a finished match, or save a player in the archive first.')}</p>}
          </div>
        </div>
      </div>
      <div className="batch-submit">
        <button className="primary" disabled={busy || !chosen.length || !players.length} onClick={save}>{busy ? T('正在收录…','Saving…') : T('收录','Save') + ' ' + chosen.length + ' ' + T('场','matches') + ' · ' + players.length + ' ID'}</button>
        <span className="muted">{T('不含该玩家的比赛会在结果中单独提示失败。','Matches without this player are reported individually as failures.')}</span>
      </div>
      {outcome && (
        <div className="batch-outcome" role="status">
          <strong>{T('已处理','Processed')} {outcome.saved_count} {T('场','matches')} · {T('失败','failed')} {outcome.failed_count}</strong>
          <ul>{outcome.jobs.map((j: Obj) => <li key={j.job_id}><span>{jobs.find(b => b.id === j.job_id)?.filename || j.job_id} · {j.job_id.slice(0, 8)}</span><em>{j.status === 'failed' ? String(typeof j.error === 'string' ? j.error : JSON.stringify(j.error)) : (j.entries || []).map((e: Obj) => e.player_id + '：' + (({saved: tr('已保存', 'Saved'), updated: tr('已保存新版本', 'Saved a new version'), already_saved: tr('已收录，无重复计数', 'Already saved, not counted twice')} as Obj)[e.action] || e.action)).join('；')}</em></li>)}</ul>
        </div>
      )}
    </section>
  );
}

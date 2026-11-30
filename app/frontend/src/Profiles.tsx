import React, {useEffect, useMemo, useRef, useState} from 'react';
import './Profiles.css';
import PlayerDashboard from './PlayerDashboard';
import ArchiveBatch from './ArchiveBatch';
import ShootingRevision from './components/ShootingRevision';
import {EmptyState} from './ui/primitives';
import Icon from './ui/Icon';
import type {Obj} from './app/format';
import {api} from './app/api';
import {L, useI18n} from './i18n';
import {SideSwitch, type Side} from './components/analysis';

async function request(path: string, body?: any, method = 'GET') {
  return api('/profiles' + path, {method, headers: body ? {'Content-Type': 'application/json'} : undefined, body: body ? JSON.stringify(body) : undefined});
}
const stamp = (t: number, lang: 'zh' | 'en') => t ? new Date(t * 1000).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}) : L('时间未知', 'time unknown', lang);

export default function Profiles({jobId, result, currentPlayer, onOpenJob, onReplay, showFullCoverage = false, technicalDetails = false}: {
  jobId: string;
  result: Obj | null;
  currentPlayer?: string;
  onOpenJob: (id: string, player: string, side?: Side, module?: string) => void;
  onReplay?: (jobId: string, focus: {tick: number; round_id?: string; player_id?: string}) => void;
  showFullCoverage?: boolean;
  technicalDetails?: boolean;
}) {
  const {t, lang} = useI18n();
  const [profiles, setProfiles] = useState<Obj[]>([]);
  const [selected, setSelected] = useState('');
  const [loadedArchive, setArchive] = useState<Obj | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [side, setSide] = useState<Side>('both');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [showHidden, setShowHidden] = useState(false);
  const [snapshot, setSnapshot] = useState<Obj | null>(null);
  const [archiveView, setArchiveView] = useState<'player' | 'records'>('player');
  const [showCreate, setShowCreate] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState('');
  const [fetchedResult, setFetchedResult] = useState<Obj | null>(null);
  const archive = loadedArchive?.id === selected ? loadedArchive : null;

  async function refresh() {
    const list = await request('');
    setProfiles(list);
    if (!selected && list[0]) setSelected((list.find((p: Obj) => (p.entry_count || 0) > 0) || list[0]).id);
    return list;
  }
  const archiveRequest = useRef(0);
  async function reloadArchive(id = selected) {
    if (!id) return;
    const requestId = ++archiveRequest.current;
    const data = await request('/' + id + '?include_hidden=true');
    if (requestId !== archiveRequest.current) return;
    setArchive(data); setEditName(data.name); setRevision(v => v + 1);
    setPlayerId(current => [current,currentPlayer].find(id=>id && data.players?.some((p:Obj)=>p.player_id===id)) || data.players?.[0]?.player_id || '');
  }
  useEffect(() => { refresh().catch(e => setError(e.message)); }, []);
  useEffect(() => {
    setError('');
    if (selected) reloadArchive(selected).catch(e => setError(e.message));
    return () => { archiveRequest.current++; };
  }, [selected]);
  const jobResult = result?.job_id === jobId ? result : fetchedResult?.job_id === jobId ? fetchedResult : null;
  useEffect(() => {
    if (!jobResult || jobResult.job_id !== jobId) { setChosen([]); return; }
    setChosen(currentPlayer && jobResult.players.some((p: Obj) => p.player_id === currentPlayer) ? [currentPlayer] : []);
  }, [jobId, currentPlayer, jobResult]);
  useEffect(() => {
    if (!jobId || result?.job_id === jobId) { setFetchedResult(null); return; }
    let live = true;
    fetch('/api/jobs/' + encodeURIComponent(jobId) + '/result?compact=true').then(r => r.ok ? r.json() : null).then(data => { if (live) setFetchedResult(data); }).catch(() => { if (live) setFetchedResult(null); });
    return () => { live = false; };
  }, [jobId, result?.job_id]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await work(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function create() {
    await run(async () => {
      const p = await request('', {name, note}, 'POST');
      await refresh(); setSelected(p.id); setName(''); setNote(''); setShowCreate(false); setMessage(L('档案已创建。', 'Archive created.', lang));
    });
  }
  async function saveChosen() {
    await run(async () => {
      if (!selected) throw Error(L('先选择档案集', 'Choose an archive first', lang));
      if (jobResult?.job_id !== jobId) throw Error(L('当前比赛还没有加载完成', 'The current match is not loaded yet', lang));
      const valid = chosen.filter(id => jobResult.players.some((p: Obj) => p.player_id === id));
      if (!valid.length) throw Error(L('请选择当前比赛中的玩家', 'Choose a player from the current match', lang));
      const outcome = await request('/' + selected + '/entries', {job_id: jobId, player_ids: valid}, 'POST');
      await reloadArchive(); await refresh();
      const summary = outcome.entries.map((e: Obj) => e.player_id + '：' + (({saved: t('profiles.saved'), updated: t('profiles.updated'), already_saved: t('profiles.already')} as Obj)[e.action] || e.action)).join('；');
      setMessage(summary); setSaveFeedback(summary);
    });
  }
  const entries = (archive?.entries || []).filter((e: Obj) => !playerId || e.player_id === playerId);
  const hidden = archive?.hidden_entries || [];

  return <div className="profiles-page">
    <header className="page-head">
      <div className="page-head-row">
        <div className="page-title-block"><span className="eyebrow"><span className="head-index">03</span>{t('profiles.eyebrow')}</span><h1 className="page-title">{t('profiles.title')}<span className="page-title-en">LOCAL PLAYER ARCHIVE</span></h1><p className="page-lede">{L('一个档案集容纳多个 SteamID；先选档案，再选玩家，表现、比赛和能力详情会围绕这个人展开。', 'One archive holds multiple SteamIDs. Choose an archive, then a player; performance, matches and abilities follow that person.', lang)}</p></div>
        <div className="head-facts"><div className="head-fact"><b>{profiles.length}</b><span>{L('档案集', 'Archives', lang)}</span></div><div className="head-fact"><b>{archive?.distinct_demos ?? '—'}</b><span>{L('比赛', 'Matches', lang)}</span></div><div className="head-fact"><b>{archive?.players?.length ?? '—'}</b><span>SteamID</span></div></div>
      </div>
    </header>
    {error && <div className="alert error" role="alert">{error}</div>}
    {message && <p className="profile-message" role="status">{message}</p>}
    {message && <div className="profile-toast" role="status"><span>{message}</span><button type="button" aria-label={L('关闭提示','Dismiss',lang)} onClick={() => setMessage('')}>×</button></div>}

    <section className="archive-picker">
      <label className="field"><span className="field-label">{t('profiles.pick')}</span><select value={selected} disabled={busy} onChange={e => { setSelected(e.target.value); setSnapshot(null); setSaveFeedback(''); }}><option value="">{L('选择档案集', 'Choose an archive', lang)}</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {p.match_count || 0} {L('场', 'matches', lang)} / {p.player_count || 0} ID</option>)}</select></label>
      <button type="button" className="ghost" onClick={() => setShowCreate(v => !v)}><Icon name="plus" size={14} />{t('profiles.new')}</button>
      {selected && <a className="archive-export" href={'/api/profiles/' + selected + '/export/json'} download>{t('profiles.export')}</a>}
    </section>
    {showCreate && <section className="archive-create">
      <label className="field"><span className="field-label">{t('profiles.name')}</span><input maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={L('例如：排位复盘、战队训练', 'e.g. ranked review, team practice', lang)} /></label>
      <label className="field"><span className="field-label">{t('profiles.note')}</span><input maxLength={2000} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button type="button" className="primary" disabled={busy || !name.trim()} onClick={create}>{t('profiles.create')}</button>
    </section>}

    {selected && !archive && !error ? <p role="status" className="muted">{t('common.loading')}</p> : !archive ? <EmptyState icon="users" title={t('profiles.noProfiles')}><p>{L('档案保存在本机 profiles.sqlite；建立后可收录多个玩家的历史快照。', 'Archives live in local profiles.sqlite. Create one to keep historical player snapshots.', lang)}</p></EmptyState> : <>
      <nav className="archive-path" aria-label={L('档案路径','Archive path',lang)}><button type="button" className="link" onClick={() => document.querySelector('.archive-picker')?.scrollIntoView({block:'start', behavior:'auto'})}>{L('档案集','Archives',lang)}</button><span>/</span><b>{archive.name}</b>{playerId && <><span>/</span><span>{archive.players?.find((p: Obj) => p.player_id === playerId)?.name || playerId}</span></>}</nav>
      <section className="archive-head">
        <div><span className="archive-kicker">{L('当前档案集', 'Current archive', lang)}</span><h2>{archive.name}</h2><p>{archive.note || L('没有备注', 'No note', lang)} · {t('profiles.unique')}</p></div>
        <details className="archive-rename"><summary>{t('profiles.rename')}</summary><div className="archive-create"><input maxLength={80} value={editName} onChange={e => setEditName(e.target.value)} /><textarea maxLength={2000} value={archive.note || ''} onChange={e => setArchive(a => a ? {...a, note: e.target.value} : a)} /><button type="button" disabled={busy || !editName.trim()} onClick={() => run(async () => { await request('/' + selected, {name: editName, note: archive.note || ''}, 'PATCH'); await reloadArchive(); await refresh(); setMessage(L('档案名称已保存。', 'Archive name saved.', lang)); })}>{t('common.save')}</button></div></details>
      </section>

      <section className="player-strip" aria-label={t('profiles.selectPlayer')}>
        <span>{t('profiles.selectPlayer')}</span>
        <div>{(archive.players || []).map((p: Obj) => <button key={p.player_id} type="button" aria-pressed={p.player_id === playerId} className={p.player_id === playerId ? 'active' : ''} onClick={() => { setPlayerId(p.player_id); setChosen([p.player_id]); setSnapshot(null); setArchiveView('player'); }}>{p.name}<small>{p.player_id}</small></button>)}</div>
      </section>

      <div className="workspace-switch archive-switch">
        <button aria-pressed={archiveView === 'player'} onClick={() => setArchiveView('player')}>{L('玩家趋势', 'Player trends', lang)}</button>
        <button aria-pressed={archiveView === 'records'} onClick={() => setArchiveView('records')}>{L('收录与快照', 'Collection and snapshots', lang)}</button>
      </div>
      {archiveView === 'player' ? <PlayerDashboard archive={archive} revision={revision} playerId={playerId} side={side} onSide={setSide} onOpenJob={onOpenJob} onReplay={onReplay} onRefresh={() => reloadArchive()} /> : <>

      <div className="archive-actions">
        <details className="archive-collect">
          <summary><Icon name="plus" size={14} />{t('profiles.collect')}</summary>
          <p className="muted">{t('profiles.collectHint')}</p>
          {jobResult?.job_id === jobId ? <>
            <div className="collect-head"><b>{jobResult.demo?.header?.map_name || jobId}</b><span>{jobResult.demo?.demo_hash?.slice(0, 12)}</span></div>
            <div className="collect-grid">{jobResult.players.map((p: Obj) => <label key={p.player_id} className="collect-person"><input type="checkbox" checked={chosen.includes(p.player_id)} onChange={e => setChosen(e.target.checked ? [...chosen, p.player_id] : chosen.filter(id => id !== p.player_id))} /><span>{p.name}<small>{p.player_id}</small></span></label>)}</div>
            <div className="collect-actions"><button type="button" className="primary" disabled={busy || !selected || !chosen.length} onClick={saveChosen}>{busy ? L('正在保存…', 'Saving…', lang) : L('将所选玩家保存到当前档案', 'Save selected players to this archive', lang)}</button><span>{L('同场同 SteamID 不会重复累计；重算后保存会保留历史版本。', 'Same match + SteamID does not double-count; a re-analysis creates a new revision.', lang)}</span>{saveFeedback && <span className="save-feedback" role="status">{saveFeedback}</span>}</div>
          </> : <p className="muted">{L('先在比赛库打开一场已完成比赛，再回来收录。', 'Open a finished match in Matches first.', lang)}</p>}
          <details className="archive-batch-wrap"><summary>{t('profiles.batch')}</summary><ArchiveBatch key={selected} archive={archive} result={jobResult} revision={revision} onBusyChange={setBusy} onSaved={async () => { await reloadArchive(); await refresh(); }} /></details>
        </details>

        <details className="archive-manage" open={false}>
          <summary>{t('profiles.manage')}</summary>
          <p className="muted">{L('历史版本、隐藏记录与逐场来源都保留；不会因视觉汇总而删除。', 'History, hidden records and per-match provenance remain; visual summaries never delete them.', lang)}</p>
          <div className="table-scroll"><table><thead><tr><th>{t('common.player')}</th><th>{t('common.map')}</th><th>{L('保存', 'Saved', lang)}</th><th>{L('版本', 'Revision', lang)}</th><th /></tr></thead><tbody>{entries.map((e: Obj) => <tr key={e.id}><td>{e.player_name}<small>{e.player_id}</small></td><td>{e.map_name || L('未知地图', 'unknown map', lang)}</td><td>{stamp(e.saved, lang)}</td><td>#{e.revision}</td><td className="row-actions"><button type="button" className="link" onClick={() => run(async () => setSnapshot(await request('/' + selected + '/entries/' + e.id)))}>{L('快照', 'Snapshot', lang)}</button><button type="button" className="link" onClick={() => onOpenJob(e.job_id, e.player_id)}>{L('打开原任务', 'Open job', lang)}</button><button type="button" className="link" onClick={() => run(async () => { await request('/' + selected + '/entries/' + e.id, {hidden: true}, 'PATCH'); await reloadArchive(); await refresh(); setMessage(L('已从趋势移到隐藏记录。', 'Moved to hidden records.', lang)); })}>{L('隐藏', 'Hide', lang)}</button></td></tr>)}</tbody></table></div>
          {!!hidden.length && <><button type="button" className="link" onClick={() => setShowHidden(v => !v)}>{t('profiles.history')} ({hidden.length})</button>{showHidden && hidden.map((e: Obj) => <p className="hidden-row" key={e.id}>{e.player_id} · {String(e.demo_hash).slice(0,12)} <button type="button" className="link" onClick={() => run(async () => { await request('/' + selected + '/entries/' + e.id, {hidden: false}, 'PATCH'); await reloadArchive(); await refresh(); })}>{L('恢复', 'Restore', lang)}</button></p>)}</>}
        </details>
      </div>

      {snapshot && <section className="snapshot-panel">
        <div className="snapshot-head"><h3>{snapshot.snapshot?.player?.name} · {snapshot.snapshot?.map_name}</h3><button type="button" className="ghost" onClick={() => setSnapshot(null)}>{t('common.close')}</button></div>
        <div className="snapshot-meta"><label htmlFor="snapshot-revision">{L('查看版本', 'Viewing revision', lang)}</label><select id="snapshot-revision" disabled={busy} value={snapshot.revision} onChange={e => run(async () => setSnapshot(await request('/' + selected + '/entries/' + snapshot.id + '?revision=' + e.target.value)))}>{snapshot.revisions?.map((r: Obj) => <option key={r.revision} value={r.revision}>{L('第', 'Revision', lang)} {r.revision} · {stamp(r.saved, lang)}</option>)}</select></div>
        <ShootingRevision history={snapshot.shooting_history || []} side={side} onSide={setSide}/>
        {snapshot.snapshot?.source_job_id && <button type="button" className="link" onClick={() =>
          onOpenJob(snapshot.snapshot.source_job_id, snapshot.snapshot.player.player_id)}>
          {L('打开此版本的分析', 'Open this revision’s analysis', lang)} →
        </button>}
        {snapshot.snapshot?.ability_backfilled && (snapshot.snapshot.modules?.player_ability?.source_job_id ?
          <button type="button" className="link" onClick={() => onOpenJob(snapshot.snapshot.modules.player_ability.source_job_id,
            snapshot.snapshot.player.player_id, side, 'player_ability')}>{L('打开补算能力的任务', 'Open the ability analysis', lang)} →</button> :
          <p className="muted">{L('这份历史快照未记录补算能力的来源任务。','The source job for the backfilled abilities was not recorded in this snapshot.',lang)}</p>)}
        <details><summary>{L('快照内容与历史', 'Snapshot content & history', lang)}</summary><pre>{JSON.stringify({source_job_id: snapshot.snapshot?.source_job_id ?? null, demo_hash: snapshot.snapshot?.demo_hash, modules: Object.fromEntries(Object.entries(snapshot.snapshot?.modules || {}).map(([k, v]: [string, any]) => [k, {status: v.status, metrics: v.metrics?.length, evidence: v.evidence?.length}]))}, null, 2)}</pre></details>
      </section>}
      </>}
    </>}
  </div>;
}

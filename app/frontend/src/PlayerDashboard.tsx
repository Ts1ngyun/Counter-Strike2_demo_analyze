import {api, localizeError} from './app/api';
import React, {useEffect, useState} from 'react';
import type {Obj} from './app/format';
import type {Lang} from './i18n';
import {L, useI18n} from './i18n';
import {AbilityPanels, RatingBadge, SideSwitch, type Side} from './components/analysis';
import ArchiveAbilityRepair from './components/ArchiveAbilityRepair';
import {ArchiveTrend, type TrendChoice} from './components/ArchiveTrend';
import {Callout, EmptyState, Spinner} from './ui/primitives';
import ArchiveFindings from './components/ArchiveFindings';
import './PlayerDashboard.css';

type Props = {
  archive: Obj;
  revision: number;
  playerId: string;
  side: Side;
  onSide: (side: Side) => void;
  onOpenJob: (id: string, player: string, side?: Side, module?: string) => void;
  onReplay?: (job:string,focus:{tick:number;round_id:string;player_id:string;module:string;evidence:string}) => void;
  onRefresh: () => void;
};

const fmt = (value: any, ratio = false, lang: Lang = 'zh') => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return L('暂无数据', 'No data', lang);
  return ratio ? (value * 100).toFixed(1) + '%' : value.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {maximumFractionDigits: 2});
};
const stamp = (t: number, lang: Lang) => t ? new Date(t * 1000).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}) : L('时间未知', 'Time unknown', lang);

export default function PlayerDashboard({archive, revision, playerId, side, onSide, onOpenJob, onReplay, onRefresh}: Props) {
  const {t, lang} = useI18n();
  const [map, setMap] = useState('');
  const [after, setAfter] = useState('');
  const [before, setBefore] = useState('');
  const [data, setData] = useState<Obj | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'performance' | 'matches' | 'abilities'>('performance');
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState('');
  const [trend, setTrend] = useState<TrendChoice>({metric: 'basic_stats:kpr'});

  useEffect(() => { setMap(''); setAfter(''); setBefore(''); setTab('performance'); setData(null); setMessage(''); }, [archive.id, playerId]);
  useEffect(() => {
    if (!playerId) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setData(null);
    const q = new URLSearchParams();
    if (side !== 'both') q.set('side', side);
    if (map) q.set('map_name', map);
    if (after) q.set('saved_after', String(new Date(after + 'T00:00:00').getTime() / 1000));
    if (before) q.set('saved_before', String(new Date(before + 'T23:59:59.999').getTime() / 1000));
    api('/profiles/' + archive.id + '/players/' + playerId + '/dashboard?' + q.toString(), {signal: controller.signal})
      .then(d => setData(d))
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [archive.id, playerId, side, map, after, before, revision, lang]);

  const person = archive.players?.find((p: Obj) => p.player_id === playerId) || archive.players?.[0];
  const summary = data?.summary || {};
  const metrics: Obj[] = data?.metrics || [];
  const metric = (id: string, simple = true) => metrics.find(m => m.metric_id === id && (!simple || Object.keys(m.scope || {}).every(k => ['player_id','team'].includes(k))));
  const rating = (data?.ability_groups || []).find((g: Obj) => g.id === 'rating')?.metrics?.find((m: Obj) => m.metric_id === 'rating_estimate');
  const swing = (data?.ability_groups || []).find((g: Obj) => g.id === 'rating')?.metrics?.find((m: Obj) => m.metric_id === 'round_swing');
  const pseudoAbility = data ? {
    status: data.ability_status,
    metrics: (data.ability_groups || []).flatMap((g: Obj) => g.metrics || []),
    details: {metric_groups: (data.ability_groups || []).map((g: Obj) => ({...g, metric_ids: (g.metrics || []).map((m: Obj) => m.metric_id)})), side_support: {supported: side !== 'both' || data.ability_status === 'ready'}, awards: null},
  } : null;
  const maps = Array.from(new Set<string>((archive.entries || []).filter((e: Obj) => e.player_id === playerId).map((e: Obj) => e.map_name).filter(Boolean)));
  const core = [
    ['kills', summary.kills, false], ['deaths', summary.deaths, false], ['kpr', summary.kpr, false], ['dpr', summary.dpr, false],
    ['adr_raw', metric('adr_raw')?.value, false], ['kast_local', metric('kast_local')?.value, true],
  ] as [string, any, boolean][];
  const CORE_NAMES: Record<string, [string, string]> = {kills: ['击杀','Kills'], deaths: ['死亡','Deaths'], kpr: ['每回合击杀','KPR'], dpr: ['每回合死亡','DPR'], adr_raw: ['每回合原始伤害','Raw damage / round'], kast_local: ['KAST','KAST']};
const CORE_UNITS: Record<string, [string,string]> = {kills:['次','count'],deaths:['次','count'],assists:['次','count'],kpr:['/回合','/round'],dpr:['/回合','/round'],adr_raw:['伤害/回合','damage/round']};

  async function refreshMissing() {
    setRefreshing(true); setError(''); setMessage('');
    const changes: string[] = [];
    const names: Record<string,string> = {analytics:L('武器统计','weapon stats',lang), spatial:L('空间事件','spatial events',lang), player_ability:L('能力指标','abilities',lang)};
    for (const m of (data?.matches || []).filter((m: Obj) => m.needs_refresh)) {
      try {
        const r = await fetch('/api/profiles/' + archive.id + '/entries/' + m.id + '/refresh', {method: 'POST'});
        const d = await r.json(); if (!r.ok) throw Error(d.detail ? localizeError(String(d.detail),r.status) : L('补全失败', 'Refresh failed', lang));
        changes.push(m.map_name + ' · ' + L('已更新 ', 'Updated ', lang) + (d.improved || []).map((key: string) => names[key] || key).join(' / '));
      } catch (e: any) { changes.push((m.map_name || L('未知地图', 'unknown map', lang)) + ': ' + e.message); }
    }
    setRefreshing(false);
    setMessage(changes.join(' · '));
    onRefresh();
  }

  if (!person) return <EmptyState icon="users" title={L('档案里还没有玩家', 'No player in this archive', lang)}><p>{L('从当前比赛收录玩家后，这里会显示表现、比赛和能力详情。', 'Save a player from a finished match to see performance, matches and abilities.', lang)}</p></EmptyState>;

  return <section className="player-record" aria-label={t('profiles.title')}>
    <header className="record-head">
      <div className="record-identity">
        <span className="record-kicker">{archive.name} / {archive.distinct_demos || 0} {L('场', 'matches', lang)} / {archive.players?.length || 0} SteamID</span>
        <h2>{person.name}</h2>
        <p title={L('同一档案 + 同一 demo hash + 同一 SteamID 只计一次','One archive + one demo hash + one SteamID counts once',lang)}>{playerId} · {L('同一档案、同一比赛、同一 SteamID 只计一次','one archive, one match, one SteamID counts once',lang)}</p>
      </div>
      <RatingBadge rating={rating?.value} swing={swing?.value} lang={lang} />
    </header>
    <div className="record-toolbar">
      <SideSwitch side={side} onChange={onSide} lang={lang} />
      <label className="compact-field"><span>{t('common.map')}</span><select value={map} onChange={e => setMap(e.target.value)}><option value="">{t('common.all')}</option>{maps.map(m => <option key={m}>{m}</option>)}</select></label>
      <label className="compact-field"><span>{L('保存日期起', 'Saved after', lang)}</span><input type="date" value={after} onChange={e => setAfter(e.target.value)} /></label>
      <label className="compact-field"><span>{L('至', 'To', lang)}</span><input type="date" value={before} onChange={e => setBefore(e.target.value)} /></label>
      {(map || after || before) && <button type="button" className="ghost" onClick={() => { setMap(''); setAfter(''); setBefore(''); }}>{t('common.clear')}</button>}
      <span className="record-date-note">{L('日期按档案保存时间，不是比赛日期', 'Dates are archive save times, not match dates', lang)}</span>
    </div>
    {error && <Callout tone="danger" title={L('档案没有完成读取', 'Archive read failed', lang)}>{error}</Callout>}
    {message && <p className="record-message" role="status">{message}</p>}
    {loading && <p className="record-loading"><Spinner label={t('common.loading')} /></p>}
    {data && <>
      <div className="record-summary">
        <div><span>{L('场次', 'Matches', lang)}</span><strong>{summary.match_count ?? 0}</strong></div>
        <div><span>{L('回合', 'Rounds', lang)}</span><strong>{summary.rounds ?? '—'}</strong></div>
        <div><span>{L('击杀', 'Kills', lang)}</span><strong>{summary.kills ?? '—'}</strong></div>
        <div><span>{L('死亡', 'Deaths', lang)}</span><strong>{summary.deaths ?? '—'}</strong></div>
        <div><span>K/D</span><strong>{fmt(summary.kd, false, lang)}</strong></div>
      </div>
      {summary.needs_refresh_count > 0 && <div className="record-refresh">
        <div><strong>{L('旧快照还有缺项', 'Missing from archived snapshots', lang)}</strong>
          {(data.matches || []).filter((m: Obj) => m.needs_refresh).map((m: Obj) => <div className="archive-missing-match" key={m.id}>
            <span>{m.map_name} · {[m.needs_analytics_refresh && L('武器统计','Weapon stats',lang), m.needs_spatial_refresh && L('空间事件','Spatial events',lang),
              m.needs_ability_refresh && L('能力指标','Abilities',lang)].filter(Boolean).join(' / ')}</span>
            {m.needs_ability_refresh && <ArchiveAbilityRepair archiveId={archive.id} match={m} player={playerId}
              onReady={() => {setMessage(L('能力已写入新修订，历史快照仍可查看。','Abilities were saved in a new revision. Earlier snapshots are available.',lang)); onRefresh();}}/>}
          </div>)}</div>
        <button type="button" disabled={refreshing} onClick={refreshMissing}>{refreshing ? L('补全中…', 'Filling…', lang) : t('profiles.refresh')}</button>
      </div>}
      <nav className="record-tabs" aria-label={t('profiles.title')}>
        {(['performance','matches','abilities'] as const).map(id => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{t('profiles.' + id)}</button>)}
      </nav>

      {tab === 'performance' && <>
        <ArchiveFindings key={playerId+side} data={data} player={playerId} onReplay={onReplay}/>
        <div className="core-grid record-core">{core.map(([id, value, ratio]) => <article className="metric-stat" key={id}><div className="metric-stat-head"><h4>{L(CORE_NAMES[id]?.[0] || id, CORE_NAMES[id]?.[1] || id, lang)}</h4></div><div className="metric-stat-value"><strong>{fmt(value, ratio, lang)}</strong>{CORE_UNITS[id] && <em>{L(CORE_UNITS[id][0], CORE_UNITS[id][1], lang)}</em>}</div></article>)}</div>
        <ArchiveTrend metrics={metrics} matches={data.matches || []} choice={trend} onChoice={setTrend} lang={lang}
          onOpen={(point, module) => onOpenJob(point.job_id, playerId, side, module)}/>
      </>}

      {tab === 'matches' && <section className="record-matches">
        {(data.matches || []).length ? <div className="table-scroll"><table><thead><tr><th>{t('common.map')}</th><th>{L('保存时间', 'Saved', lang)}</th><th>{L('版本', 'Revision', lang)}</th><th>{L('来源', 'Source', lang)}</th><th>{L('状态', 'State', lang)}</th><th /></tr></thead><tbody>
          {(data.matches || []).map((m: Obj) => <tr key={m.id}><td>{m.map_name || L('未知地图', 'unknown map', lang)}</td><td>{stamp(m.saved, lang)}</td><td>#{m.revision}</td><td>{m.job_id?.slice(0, 8)}</td><td>{m.needs_refresh ? <span className="pill warn">{L('可补全', 'can fill', lang)}</span> : <span className="pill ok">{L('已保存', 'saved', lang)}</span>}</td><td><button type="button" className="link" onClick={() => onOpenJob(m.job_id, playerId, side)}>{L('打开比赛', 'Open match', lang)}</button></td></tr>)}
        </tbody></table></div> : <p className="muted">{L('这个范围还没有收录比赛。', 'No matches in this range yet.', lang)}</p>}
      </section>}

      {tab === 'abilities' && <section className="record-abilities">
        {data.ability_status === 'ready' ? <AbilityPanels module={pseudoAbility || undefined} side={side} playerId={playerId} lang={lang} /> : <Callout tone="warn" title={L('旧快照没有能力组', 'Old snapshot has no ability groups', lang)}>{t('profiles.oldSnapshot')}<div><button type="button" className="ghost" onClick={refreshMissing}>{t('profiles.refresh')}</button></div></Callout>}
        <details className="record-notes"><summary>{L('指标定义与限制', 'Definitions and limits', lang)}</summary><p>{L('能力组是复盘用细分数据；Rating 与 Swing 均为参考估算，并非官方评分。', 'Ability groups are review details; Rating and Swing are estimates, not official scores.', lang)}</p>{lang === 'en' && (data.limitations || []).some((s: string) => /[\u4e00-\u9fff]/.test(s)) ? <p>{L('该快照保留历史中文限制原文；未知值未被补成 0。', 'This snapshot has historical limitations recorded in Chinese; unknown values were not zero-filled.', lang)}</p> : (data.limitations || []).map((s: string) => <p key={s}>{s}</p>)}</details>
      </section>}
    </>}
  </section>;
}

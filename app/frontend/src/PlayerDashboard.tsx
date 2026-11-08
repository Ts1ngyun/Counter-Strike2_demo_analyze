import React, {useEffect, useMemo, useState} from 'react';
import type {Obj} from './app/format';
import type {Lang} from './i18n';
import {L, useI18n} from './i18n';
import {AbilityPanels, RatingBadge, SideSwitch, type Side} from './components/analysis';
import {MetricStat, metricValue} from './components/metrics';
import {Callout, EmptyState, Spinner} from './ui/primitives';
import './PlayerDashboard.css';

type Props = {
  archive: Obj;
  revision: number;
  playerId: string;
  side: Side;
  onSide: (side: Side) => void;
  onOpenJob: (id: string, player: string) => void;
  onRefresh: () => void;
};

const fmt = (value: any, ratio = false, lang: Lang = 'zh') => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return L('暂无数据', 'No data', lang);
  return ratio ? (value * 100).toFixed(1) + '%' : value.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {maximumFractionDigits: 2});
};
const stamp = (t: number, lang: Lang) => t ? new Date(t * 1000).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}) : L('时间未知', 'Time unknown', lang);

export default function PlayerDashboard({archive, revision, playerId, side, onSide, onOpenJob, onRefresh}: Props) {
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
  const [trendId, setTrendId] = useState('kpr');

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
    fetch('/api/profiles/' + archive.id + '/players/' + playerId + '/dashboard?' + q.toString(), {signal: controller.signal})
      .then(async r => { const d = await r.json(); if (!r.ok) throw Error(typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail || d)); return d; })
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
  const CORE_NAMES: Record<string, [string, string]> = {kills: ['击杀','Kills'], deaths: ['死亡','Deaths'], kpr: ['每回合击杀','KPR'], dpr: ['每回合死亡','DPR'], adr_raw: ['每回合伤害','Damage / round'], kast_local: ['KAST','KAST']};
const CORE_UNITS: Record<string, [string,string]> = {kills:['次','count'],deaths:['次','count'],assists:['次','count'],kpr:['/回合','/round'],dpr:['/回合','/round'],adr_raw:['伤害/回合','damage/round']};
  const trends: Obj[] = data?.trends || [];
  const trendMetric = metrics.find(m => m.metric_id === trendId && Object.keys(m.scope || {}).every(k => ['player_id','team'].includes(k)));
  const points = trendMetric?.points || [];


  async function refreshMissing() {
    setRefreshing(true); setError(''); setMessage('');
    let count = 0; const failures: string[] = [];
    for (const m of (data?.matches || []).filter((m: Obj) => m.needs_refresh)) {
      try {
        const r = await fetch('/api/profiles/' + archive.id + '/entries/' + m.id + '/refresh', {method: 'POST'});
        const d = await r.json(); if (!r.ok) throw Error(d.detail || L('补全失败', 'Refresh failed', lang)); count++;
      } catch (e: any) { failures.push((m.map_name || L('未知地图', 'unknown map', lang)) + ': ' + e.message); }
    }
    setRefreshing(false);
    setMessage(L('已补全 ', 'Filled ', lang) + count + L(' 场', ' matches', lang));
    if (failures.length) setError(failures.join('；'));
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
        <div><span>{L('回合', 'Rounds', lang)}</span><strong>{summary.rounds ?? 0}</strong></div>
        <div><span>{L('击杀', 'Kills', lang)}</span><strong>{summary.kills ?? '—'}</strong></div>
        <div><span>{L('死亡', 'Deaths', lang)}</span><strong>{summary.deaths ?? '—'}</strong></div>
        <div><span>K/D</span><strong>{fmt(summary.kd, false, lang)}</strong></div>
      </div>
      {summary.needs_refresh_count > 0 && <div className="record-refresh"><span>{summary.needs_refresh_count} {L('场缺少可补全的旧快照数据', 'matches have old snapshot gaps', lang)}</span><button type="button" disabled={refreshing} onClick={refreshMissing}>{refreshing ? L('补全中…', 'Filling…', lang) : t('profiles.refresh')}</button></div>}
      <nav className="record-tabs" aria-label={t('profiles.title')}>
        {(['performance','matches','abilities'] as const).map(id => <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{t('profiles.' + id)}</button>)}
      </nav>

      {tab === 'performance' && <>
        <div className="core-grid record-core">{core.map(([id, value, ratio]) => <article className="metric-stat" key={id}><div className="metric-stat-head"><h4>{L(CORE_NAMES[id]?.[0] || id, CORE_NAMES[id]?.[1] || id, lang)}</h4></div><div className="metric-stat-value"><strong>{fmt(value, ratio, lang)}</strong>{CORE_UNITS[id] && <em>{L(CORE_UNITS[id][0], CORE_UNITS[id][1], lang)}</em>}</div></article>)}</div>
        <section className="record-trends">
          <div className="section-head"><div><h3>{L('变化趋势', 'Trend', lang)}</h3><p>{L('缺失点不连线；不同 SteamID、算法版本或口径不会混成一条曲线。', 'Missing points do not connect; IDs, versions and scopes are never mixed.', lang)}</p></div>
            <select aria-label={L('趋势指标', 'Trend metric', lang)} value={trendId} onChange={e => setTrendId(e.target.value)}>{metrics.filter((m: Obj) => !m.scope?.team && !m.scope?.round_id && !m.scope?.weapon && !m.scope?.weapon_set).map((m: Obj) => <option key={m.module_id + ':' + m.metric_id} value={m.metric_id}>{lang === 'zh' ? (m.title || m.title_en || m.metric_id) : (m.title_en || m.title || m.metric_id)}</option>)}</select>
          </div>
          {points.length ? <TrendChart points={points} metricId={trendMetric?.metric_id || trendId} lang={lang} onOpen={(p) => onOpenJob(p.job_id, playerId)} /> : <p className="muted">{L('还没有可比较的同口径数据。未知数据不补零。', 'No comparable points yet. Unknown data is not zero-filled.', lang)}</p>}
        </section>
      </>}

      {tab === 'matches' && <section className="record-matches">
        {(data.matches || []).length ? <div className="table-scroll"><table><thead><tr><th>{t('common.map')}</th><th>{L('保存时间', 'Saved', lang)}</th><th>{L('版本', 'Revision', lang)}</th><th>{L('来源', 'Source', lang)}</th><th>{L('状态', 'State', lang)}</th><th /></tr></thead><tbody>
          {(data.matches || []).map((m: Obj) => <tr key={m.id}><td>{m.map_name || L('未知地图', 'unknown map', lang)}</td><td>{stamp(m.saved, lang)}</td><td>#{m.revision}</td><td>{m.job_id?.slice(0, 8)}</td><td>{m.needs_refresh ? <span className="pill warn">{L('可补全', 'can fill', lang)}</span> : <span className="pill ok">{L('已保存', 'saved', lang)}</span>}</td><td><button type="button" className="link" onClick={() => onOpenJob(m.job_id, playerId)}>{L('打开比赛', 'Open match', lang)}</button></td></tr>)}
        </tbody></table></div> : <p className="muted">{L('这个范围还没有收录比赛。', 'No matches in this range yet.', lang)}</p>}
      </section>}

      {tab === 'abilities' && <section className="record-abilities">
        {data.ability_status === 'ready' ? <AbilityPanels module={pseudoAbility || undefined} side={side} playerId={playerId} lang={lang} /> : <Callout tone="warn" title={L('旧快照没有能力组', 'Old snapshot has no ability groups', lang)}>{t('profiles.oldSnapshot')}<div><button type="button" className="ghost" onClick={refreshMissing}>{t('profiles.refresh')}</button></div></Callout>}
        <details className="record-notes"><summary>{L('指标定义与限制', 'Definitions and limits', lang)}</summary><p>{L('能力组是复盘用细分数据；Rating 与 Swing 均为参考估算，并非官方评分。', 'Ability groups are review details; Rating and Swing are estimates, not official scores.', lang)}</p>{lang === 'en' && (data.limitations || []).some((s: string) => /[\u4e00-\u9fff]/.test(s)) ? <p>{L('该快照保留历史中文限制原文；未知值未被补成 0。', 'This snapshot has historical limitations recorded in Chinese; unknown values were not zero-filled.', lang)}</p> : (data.limitations || []).map((s: string) => <p key={s}>{s}</p>)}</details>
      </section>}
    </>}
  </section>;
}

function TrendChart({points, metricId, lang, onOpen}: {points: Obj[]; metricId: string; lang: Lang; onOpen: (p: Obj) => void}) {
  const values = points.map(p => typeof p.value === 'number' ? p.value : null);
  const finite = values.filter((v): v is number => typeof v === 'number');
  if (!finite.length) return <p className="muted">{L('这个口径还没有有效数值。', 'No valid values in this scope.', lang)}</p>;
  const lo = Math.min(...finite), hi = Math.max(...finite);
  const x = (i: number) => 34 + i / Math.max(1, points.length - 1) * 620;
  const y = (v: number) => 150 - (v - lo) / Math.max(hi - lo, .0001) * 110;
  return <svg className="record-chart" viewBox="0 0 680 190" role="img" aria-label={L('按保存时间排列的趋势', 'Trend by save time', lang)}>
    <path d="M34 20V150H654" fill="none" stroke="var(--chart-grid)" />
    {points.map((p, i) => {
      if (typeof p.value !== 'number') return null;
      const prev = i > 0 ? points[i-1] : null;
      return <g key={p.id || i}>{prev && typeof prev.value === 'number' && <line x1={x(i-1)} y1={y(prev.value)} x2={x(i)} y2={y(p.value)} stroke="var(--chart-1)" strokeWidth="1.5" />}<circle role="button" tabIndex={0} aria-label={`${p.map_name || ''} ${p.value}`} cx={x(i)} cy={y(p.value)} r="4" fill="var(--chart-1)" onClick={() => onOpen(p)} onKeyDown={e => { if (e.key === 'Enter') onOpen(p); }}><title>{`${p.map_name || ''} · ${p.value} · ${stamp(p.saved, lang)}`}</title></circle><text x={x(i)} y="174" textAnchor="middle" fontSize="9">{i+1}</text></g>;
    })}
    <text x="4" y={y(hi)+4} fontSize="9" fill="var(--muted)">{hi.toFixed(2)}</text><text x="4" y={y(lo)+4} fontSize="9" fill="var(--muted)">{lo.toFixed(2)}</text>
  </svg>;
}

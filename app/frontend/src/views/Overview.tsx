import React, {useEffect, useMemo, useState} from 'react';
import EconomyTimeline from './EconomyTimeline';
import Icon from '../ui/Icon';
import {Badge, Callout, EmptyState, Segmented} from '../ui/primitives';
import Explain from '../explain/MetricExplain';
import {exclusionText, formatNumber, metricDisplay, phaseText, statusText} from '../app/format';
import type {Job, Metric, Obj, Result} from '../app/format';
import {RoundCoverageNote, roundWinner, roundCode, roundIndexLabel, roundText} from '../components/analysis';
import './overview.css';
import {tr} from '../i18n';
import {L, useI18n} from '../i18n';

const MODULE_BLURB_EN: Record<string, string> = {
  basic_stats: 'Kills, deaths, damage, KAST and per-round basics.',
  combat_review: 'Death and duel clips grouped into review queues.',
  head_line: 'Vertical aim change around kills, deaths and non-kill duels.',
  stop_shooting: 'First-shot and firing-time speed state after movement.',
  recoil_control: 'View movement and describable sequences during continuous fire.',
  utility_analysis: 'Flash detonation, blind relationships and post-flash kills.',
  fun_stats: 'Observable fun counters such as teammate flashes.',
  player_ability: 'Observable ability groups, Rating and Swing.',
};
const MODULE_TITLES_EN: Record<string, string> = {
  basic_stats: 'Basic match stats', combat_review: 'Combat & death review', head_line: 'Aim change around duels',
  stop_shooting: 'Counter-strafe & first shot', recoil_control: 'Spray & recoil description', utility_analysis: 'Flash analysis', fun_stats: 'Fun stats', player_ability: 'Ability detail',
};
const MODULE_BLURB: Record<string, string> = {
  basic_stats: '击杀、死亡、伤害、KAST 与单回合基础统计。',
  combat_review: '把死亡和交火片段按情形标签排成复盘队列。',
  head_line: '击杀、死亡与未击杀交火前后的上下瞄准变化。',
  stop_shooting: '移动后首枪与开枪瞬间的速度状态。',
  recoil_control: '连续射击的视角移动与可描述序列。',
  utility_analysis: '逐颗闪光的引爆、致盲关系与闪后击杀。',
};

function prettyMap(name?: string | null) {
  return name ? name.replace(/^(de_|cs_)/, '').split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '';
}
function mapCode(name?: string | null) {
  const base = (name || '').replace(/^(de_|cs_)/, '');
  return base ? base.slice(0, 2).toUpperCase() : '—';
}
function dayStamp(timestamp?: number) {
  if (!timestamp) return tr('较早', 'Earlier');
  const d = new Date(timestamp * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
}
function clockStamp(timestamp?: number) {
  if (!timestamp) return '';
  return new Date(timestamp * 1000).toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit'});
}

type OpenAnalysis = (options?: {player?: string; round?: string; scope?: 'match' | 'round'; section?: string; module?: string}) => void;

// Older jobs without a verified digest each have their own match identity.
function matchIdentity(job:Job) {
  return /^[a-f0-9]{64}$/.test(job.demo_hash) ? job.demo_hash : job.id;
}

function readLibrarySettings() {
  try {
    const data = JSON.parse(localStorage.getItem('demo-lab.library.v1') || '{}');
    return {
      search: typeof data.search === 'string' ? String(data.search) : '',
      status: ['all','ready','partial','pending','failed','cancelled','unsupported'].includes(data.status) ? String(data.status) : 'all',
      oldest: data.oldest === true,
      savedOnly: data.savedOnly === true,
      saved: Array.isArray(data.saved) ? data.saved.filter((x:unknown):x is string => typeof x === 'string') as string[] : [],
    };
  } catch { return {search:'',status:'all',oldest:false,savedOnly:false,saved:[] as string[]}; }
}

export default function Overview({
  continuous=false, result, jobs, attempts, jobsLoaded, active, modules, libraryVisit, reportLoading,
  onSelectJob, onOpenAnalysis, onOpenReplay, onOpenJobs,
  onCancel, onRetry, onOpenConfig, technicalDetails, importPanel, mapNames, mapFilter, onMapFilter,
}: {
  result: Result | null;
  jobs: Job[];
  attempts: Job[];
  jobsLoaded: boolean;
  continuous?: boolean;
  libraryVisit: number;
  reportLoading: boolean;
  active: string;
  modules: Obj[];
  onSelectJob: (id: string) => void;
  onOpenAnalysis: OpenAnalysis;
  onOpenReplay: (round?: Obj, mode?: '2d' | '3d', tick?:number) => void;
  onOpenJobs: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onOpenConfig: () => void;
  technicalDetails: boolean;
  importPanel?: React.ReactNode;
  mapNames?: string[];
  mapFilter?: string;
  onMapFilter?: (value: string) => void;
}) {
  const {lang, t} = useI18n();
  const T = (zh: string, en: string) => L(zh, en, lang);
  const mapLabel = (name?: string | null) => prettyMap(name) || T('地图待识别','Map unknown');
  const [layout, setLayout] = useState<'list' | 'cards'>('list');
  const [filters, setFilters] = useState(readLibrarySettings);
  const {search,status,oldest,savedOnly,saved} = filters;
  useEffect(() => { try { localStorage.setItem('demo-lab.library.v1',JSON.stringify(filters)); } catch {} }, [filters]);
  const savedKeys = useMemo(() => new Set(saved), [saved]);
  function toggleSaved(id: string) {
    setFilters(f => ({...f, saved:f.saved.includes(id) ? f.saved.filter(key=>key!==id) : [...f.saved,id]}));
  }
  const [showExcluded, setShowExcluded] = useState(false);
  const job = attempts.find(item => item.id === active);
  const histories = useMemo(() => {
    const byMatch = new Map<string,Job[]>();
    for (const item of attempts) {
      const key = matchIdentity(item);
      const history = byMatch.get(key);
      if (history) history.push(item); else byMatch.set(key,[item]);
    }
    for (const history of byMatch.values()) history.sort((a,b)=>b.created-a.created || b.id.localeCompare(a.id));
    return byMatch;
  },[attempts]);


  const teams = useMemo(() => {
    if (!result) return [] as {team: number; name: string; score: number}[];
    const map = new Map<number, {team: number; name: string; score: number}>();
    for (const state of result.demo.final_state || []) {
      if (![2, 3].includes(state.team_num)) continue;
      if (!map.has(state.team_num)) map.set(state.team_num, {team: state.team_num, name: state.team_clan_name || tr('未知队伍', 'Unknown team'), score: state.team_rounds_total});
    }
    return Array.from(map.values()).sort((a, b) => a.team - b.team);
  }, [result]);

  const coreMetrics = useMemo(() => {
    const map = new Map<string, Metric>();
    for (const metric of result?.modules?.basic_stats?.metrics || []) {
      if (metric.scope?.player_id && !metric.scope.weapon && !metric.scope.team && !metric.scope.self_pose && !metric.scope.distance_bucket) {
        const key = metric.scope.player_id + ':' + metric.metric_id;
        if (!map.has(key)) map.set(key, metric);
      }
    }
    return map;
  }, [result]);

  const metricFor = (playerId: string, metricId: string): Metric | null => coreMetrics.get(playerId + ':' + metricId) || null;
  const counts = result?.demo?.event_inventory?.counts || {};
  const includedRounds = result?.rounds?.filter(round => round.complete) || [];
  const overtimeRounds = includedRounds.filter(r => r.overtime_period > 0).length;
  const overtimeStarts = new Map<number, Obj>();
  for (const round of includedRounds) {
    const period = round.overtime_period;
    if (Number.isInteger(period) && period > 0 && !overtimeStarts.has(period)) overtimeStarts.set(period, round);
  }
  function scoreboard(values: Obj | null | undefined) {
    if (teams.length !== 2 || !values || !teams.every(t => Number.isInteger(values[t.name]))) return '';
    return teams.map(t => values[t.name]).join('–');
  }
  const excludedRounds = result?.rounds?.filter(round => !round.complete) || [];
  const players = result?.players || [];
  const mapName = result?.demo?.header?.map_name || '';
  const radars = mapName ? '/maps/' + mapName + '.png' : '';

  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const accepts = (item:Job) => {
    const text = [item.filename,item.map_name,item.id].join(' ').toLowerCase();
    if (!words.every(word => text.includes(word))) return false;
    if (status === 'ready') return ['succeeded','partial'].includes(item.status);
    if (status === 'pending') return ['queued','running'].includes(item.status);
    return status === 'all' || item.status === status;
  };
  const filtered = jobs.flatMap(representative => {
    const key = matchIdentity(representative);
    if (savedOnly && !savedKeys.has(key)) return [];
    if (accepts(representative)) return [representative];
    const version = histories.get(key)?.find(accepts);
    return version ? [{...representative,...version,analysis_count:representative.analysis_count}] : [];
  }).sort((a,b)=>oldest ? a.created-b.created : b.created-a.created);
  const groups = new Map<string, Job[]>();
  for (const item of filtered) {
    const date = dayStamp(item.created);
    const group = groups.get(date);
    if (group) group.push(item); else groups.set(date,[item]);
  }
  const pending = attempts.filter(item => ['queued', 'running'].includes(item.status) && (!mapFilter || item.map_name === mapFilter || jobs.some(m=>matchIdentity(m)===matchIdentity(item))));
  const importInput = () => {
    const input = document.getElementById('wb-import-input') as HTMLInputElement | null;
    input?.click();
  };
  const readyCount = jobs.filter(item => ['succeeded', 'partial'].includes(item.status)).length;

  const [view, setView] = useState<'library' | 'report'>('library');
  useEffect(() => { setView('library'); }, [libraryVisit]);
  const viewingReport = view === 'report' && !!result;
  const history = job ? histories.get(matchIdentity(job)) || [] : [];
  const versionPicker = history.length > 1 && <label className="library-version-picker">
    {T('分析版本','Analysis version')} · {job?.filename}
    <select aria-label={T('分析版本','Analysis version')} value={active} onChange={e=>onSelectJob(e.target.value)}>
      {history.map(item=><option key={item.id} value={item.id}>{dayStamp(item.created)} {clockStamp(item.created)} · {t('status.'+item.status)} · {item.id.slice(0,8)}</option>)}
    </select>
  </label>;
  const heading = <header className="library-heading">
    <div><h1>{T('比赛工作台','Match workspace')}</h1>
      <p>{jobsLoaded ? readyCount : '—'} {T('场可复盘','ready for review')} · {jobsLoaded ? pending.length : '—'} {T('个任务进行中','jobs in progress')}</p></div>
    {versionPicker}
    {!continuous && <div className="workspace-switch">
      <button aria-pressed={!viewingReport} onClick={() => setView('library')}>{T('比赛库','Library')}</button>
      <button disabled={!result} aria-busy={reportLoading} aria-pressed={viewingReport} onClick={() => setView('report')}>{reportLoading ? t('common.loading') : T('比赛报告','Match report')}</button>
    </div>}
  </header>;

  function openMatch(id: string) {
    onSelectJob(id);
    setView('report');
  }
  const favorite = (item: Job) => {
    const key = matchIdentity(item);
    const saved = savedKeys.has(key);
    const label = (saved ? T('取消收藏','Unsave') : T('收藏','Save')) + ' ' + item.filename;
    return <button type="button" className="save-match" aria-label={label} aria-pressed={saved}
      onClick={event => { event.stopPropagation(); toggleSaved(key); }}>{saved ? '★' : '☆'}</button>;
  };
  const library = (
    <section className="library" aria-label={T('比赛库','Matches')}>
      <div className="library-head">
        <div>
          <span className="rule-code">INDEX / 03</span>
          <h2>{T('本地比赛','Local matches')} <span className="library-count">{filtered.length}/{jobs.length}</span></h2>
        </div>
        <Segmented label={T('比赛库布局','Match layout')} value={layout} onChange={value => setLayout(value as 'list' | 'cards')} options={[{value: 'list', label: T('列表','List')}, {value: 'cards', label: T('卡片','Cards')}]} />
      </div>
      <div className="library-tools">
        <label className="search-box">
          <Icon name="search" size={13} />
          <input aria-label={T('搜索比赛','Search matches')} placeholder={T('文件名、地图或任务 ID','Filename, map or job ID')} type="search" value={search} onChange={event => setFilters({...filters, search:event.target.value})}
            onKeyDown={e=>{
              if (e.nativeEvent.isComposing) return;
              if (e.key==='Enter' && filtered.length===1) {e.preventDefault();openMatch(filtered[0].id);}
              if (e.key==='Escape' && search) {e.preventDefault();setFilters(f=>({...f,search:''}));}
            }} />
        </label>
        <label className="status-filter">
          <span className="sr-only">{T('筛选比赛状态','Filter match status')}</span>
          <select aria-label={T('筛选比赛状态','Filter match status')} value={status} onChange={event => setFilters({...filters, status:event.target.value})}>
            <option value="all">{T('全部','All')}</option>
            <option value="ready">{T('完成','Ready')}</option>
            {['partial','failed','cancelled','unsupported'].map(value=><option key={value} value={value}>{t('status.'+value)}</option>)}
            <option value="pending">{T('进行中','In progress')}</option>
          </select>
        </label>
        {layout === 'cards' && <select aria-label={T('比赛顺序','Match order')} value={oldest?'asc':'desc'} onChange={e=>setFilters({...filters,oldest:e.target.value==='asc'})}>
          <option value="desc">{T('最新优先','Newest first')}</option><option value="asc">{T('最早优先','Oldest first')}</option>
        </select>}
        <button type="button" aria-pressed={savedOnly} onClick={()=>setFilters({...filters,savedOnly:!savedOnly})}>{T('只看收藏','Saved only')}</button>
        {(search || status!=='all' || savedOnly || oldest || mapFilter) && <button type="button" onClick={()=>{setFilters({...filters, search:'',status:'all',savedOnly:false,oldest:false});onMapFilter?.('')}}>{T('重置筛选','Reset filters')}</button>}
        {mapNames && mapNames.length > 1 && onMapFilter && (
          <label className="status-filter library-map-filter">
            <span className="sr-only">{T('按地图筛选比赛','Filter by map')}</span>
            <select aria-label={T('按地图筛选比赛','Filter by map')} value={mapFilter || ''} onChange={event => onMapFilter(event.target.value)}>
              <option value="">{T('全部地图','All maps')}</option>
              {mapNames.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>

      {!jobsLoaded && <p role="status">{t('common.loading')}</p>}
      {jobsLoaded && !filtered.length && (
        <EmptyState icon="archive" title={jobs.length ? T('没有匹配的比赛','No matching matches') : T('还没有导入比赛','No matches imported yet')}>
          <p>{jobs.length ? T('换一个关键词或状态筛选。','Try another keyword or status.') : T('拖入一个或多个 .dem 文件，分析完成后会出现在这里。','Drop one or more .dem files; finished analyses appear here.')}</p>
          {!jobs.length && <div className="empty-actions"><button type="button" className="primary" onClick={importInput}>{T('选择 .dem 文件','Choose .dem files')}</button></div>}
        </EmptyState>
      )}

      {layout === 'list' && <div className="match-list-scroll"><table className="match-list">
        <thead><tr><th scope="col">{T('比赛 / 文件','Match / file')}</th>
          <th scope="col" aria-sort={oldest ? 'ascending' : 'descending'}>
            <button type="button" className="order-heading" onClick={() => setFilters(f => ({...f, oldest:!f.oldest}))}
              title={oldest ? T('切换到最新优先','Sort newest first') : T('切换到最早优先','Sort oldest first')}>
              {T('导入时间','Imported')}<span aria-hidden="true">{oldest ? '↑' : '↓'}</span>
            </button>
          </th><th scope="col">{T('状态','Status')}</th><th scope="col"><span className="sr-only">{T('收藏','Saved')}</span></th>
        </tr></thead>
        <tbody>{filtered.map(item => <tr key={item.id} className="match-list-row" data-current={item.id === active}
          onClick={() => openMatch(item.id)}>
          <td><button type="button" className="library-match" aria-pressed={item.id === active}
            onClick={event => { event.stopPropagation(); openMatch(item.id); }}>
            <b>{mapLabel(item.map_name)}</b><small>{item.filename}</small></button>
            <small className="match-version">{item.analysis_count || 1} {T('版','versions')}{item.identity_status === 'unverified' && T(' · 身份待核',' · identity unverified')}</small></td>
          <td className="match-date">{dayStamp(item.created)}<small>{clockStamp(item.created)}</small></td>
          <td><Badge status={item.status}/></td><td>{favorite(item)}</td>
        </tr>)}</tbody></table></div>}
      {layout === 'cards' && Array.from(groups, ([date, matches]) => (
        <section className="library-group" key={date}>
          <div className="library-group-head"><span>{date}</span><i/><span>{matches.length} {T('份','matches')}</span></div>
          <div className={'library-matches ' + layout}>
            {matches.map(item => (
              <div className="library-file-row" key={item.id}>
              <button type="button" className={'library-match' + (item.id === active ? ' active' : '')} key={item.id} aria-pressed={item.id === active} onClick={() => openMatch(item.id)}>

                <span className="match-code">{mapCode(item.map_name)}</span>
                <span className="match-copy">
                  <strong>{mapLabel(item.map_name)}<span className="match-time">{clockStamp(item.created)}</span></strong>
                  <small title={item.filename + ' · ' + item.id}>{item.filename}</small>
                </span>
                <span className="match-meta">{item.analysis_count || 1} {T('版','versions')}{item.identity_status === 'unverified' ? T(' · 身份待核',' · identity unverified') : ''}</span>
                <Badge status={item.status} />
                <Icon name="arrow-right" size={13} />
              </button>
              {favorite(item)}
              </div>
            ))}
          </div>
        </section>
      ))}

      {!!pending.length && (
        <button className="task-dock" type="button" onClick={onOpenJobs}>
          <span className="task-dock-index">{String(pending.length).padStart(2, '0')}</span>
          <span className="task-dock-copy"><strong>{T('后台分析中','Analysis running')}</strong><small>{pending.find(item => item.status === 'running')?.filename || T(tr('等待工作进程', 'Waiting for worker'),'Waiting for a worker')}</small></span>
          <span className="task-dock-go">{T('队列','Queue')} <Icon name="arrow-right" size={12}/></span>
        </button>
      )}

      {job && (
        <div className="library-selection">
          <span className="selection-copy"><strong>{job.filename}</strong><small>{job.error || t('status.' + job.status)}</small></span>
          {result && <><button type="button" className="primary" onClick={() => onOpenAnalysis({scope: 'match'})}>{T('分析','Analyse')}</button><button type="button" onClick={() => onOpenReplay()}>{T('回放','Replay')}</button><button type="button" onClick={() => onOpenReplay(undefined, '3d')}>{T('3D 回放','3D replay')}</button></>}
          {['queued', 'running'].includes(job.status) ? <button type="button" onClick={onCancel}>{T('取消','Cancel')}</button> : ['failed', 'cancelled'].includes(job.status) ? <button type="button" onClick={onRetry}>{T('重试','Retry')}</button> : null}
        </div>
      )}
    </section>
  );

  const running = job && ['queued', 'running'].includes(job.status);
  return (
    <div className="library-workspace">
      {heading}
      <div hidden={!continuous && viewingReport} className="library-browser">
        <div className="intake-column">{importPanel}
          {result && <section className="review-shortcuts">
            <span>{T('当前比赛','Current match')}</span><h2>{mapLabel(mapName)}</h2>
            <p>{players.length} {T('名玩家','players')} · {includedRounds.length} {T('个正式回合','counted rounds')}</p>
            <div><button onClick={()=>onOpenAnalysis({scope:'match'})}>{T('分析玩家','Analyse players')}</button><button onClick={()=>onOpenAnalysis({section:'rating',scope:'match'})}>Rating Lab</button><button onClick={() => onOpenReplay()}>{T('查看回放','Open replay')}</button><button onClick={() => onOpenReplay(undefined, '3d')}>{T('3D 回放','3D replay')}</button></div>
          </section>}
          <button onClick={onOpenJobs}>{T('查看任务队列','View job queue')} <Icon name="arrow-right" size={14}/></button>
        </div>
        {library}
      </div>
      {(continuous || viewingReport) && result &&
      <div className="dossier-main">
        <section className="match-report" key={active}>
          <div className="match-hero">
            <div className="match-map-plate">
              {radars && <img src={radars} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} />}
              <span className="map-plate-grid" aria-hidden="true" />
              <span className="map-plate-code">MAP PLATE / {mapCode(mapName)}</span>
              <span className="map-plate-name">{mapLabel(mapName)}</span>
              <span className="map-plate-foot">{dayStamp(job?.created)} · {result.demo.header?.patch_version || 'PATCH —'}</span>
            </div>
            <div className="match-hero-main">
              <div className="report-label"><span className="tag-no">REP</span><span>{T('比赛档案 / MATCH REPORT','MATCH DOSSIER')}</span>{job && <Badge status={job.status} />}<span>{job ? 'JOB ' + job.id.slice(0, 8) : ''}</span></div>
              <div className="match-title-row">
                <div>
                  <span className="eyebrow">FINAL SCORE / RECORDED</span>
                  <h2>{teams.length === 2 ? teams[0].name + ' vs ' + teams[1].name : mapLabel(mapName)}</h2>
                  <RoundCoverageNote coverage={result.round_coverage} lang={lang}/>
                  <p className="match-sub">{players.length} {T('名玩家','players')}{result.round_coverage?.status !== 'partial' && <> · {includedRounds.length} {T('个完整正式回合','complete official rounds')} · {T('只统计通过边界检查的回合','only rounds passing boundary checks')}</>}</p>
                </div>
                <div className="scoreboard">
                  {teams.length ? teams.map(team => (
                    <div className={'score-team team-' + team.team} key={team.team}>
                      <span className="score-name">{team.name}</span>
                      <strong className="score-value">{formatNumber(team.score, 0)}</strong>
                    </div>
                  )) : <div className="score-team"><span className="score-name">{T('比分不可用','score unavailable')}</span><strong className="score-value">—</strong></div>}
                </div>
              </div>
              <p className="score-note">{T('录像记录的最终队伍比分','Recorded final team score')} <Explain term="raw_score"/> {T('不按回合推算；未计入回合不进入统计分母。','Not derived from rounds; excluded rounds never enter a denominator.')}</p>
              <div className="match-actions">
                <button type="button" className="primary" onClick={() => onOpenAnalysis({scope: 'match'})}><Icon name="pulse" size={14}/>{T('打开比赛分析','Open match analysis')}</button>
                <button type="button" onClick={() => onOpenReplay()}><Icon name="play" size={14}/>{T('2D 回放','2D replay')}</button>
                <button type="button" onClick={() => onOpenReplay(undefined, '3d')}><Icon name="stack" size={14}/>{T('3D 回放','3D replay')}</button>
                <button type="button" onClick={onOpenJobs}>{T('任务与数据','Jobs & data')}</button>
                <select className="export-select overview-export" aria-label={T('导出这场比赛的报告','Export this match')} defaultValue="" onChange={event => {
                  if (event.target.value) window.open('/api/jobs/' + active + '/export/' + event.target.value, '_blank');
                  event.target.value = '';
                }}>
                  <option value="">{T('导出报告','Export report')}</option>
                  <option value="json">{T('完整 JSON + 证据','Full JSON + evidence')}</option>
                  <option value="csv">{T('指标 CSV','Metrics CSV')}</option>
                  <option value="html">{T('离线 HTML 报告','Offline HTML report')}</option>
                </select>
              </div>
            </div>
            <aside className="match-facts">
              <div><span>{T('完整正式回合','Complete rounds')}</span><strong>{includedRounds.length}</strong><small>{overtimeRounds ? T(`其中 ${overtimeRounds} 个加时回合`, `${overtimeRounds} in overtime`) : T('进入统计分母','In denominators')}</small></div>
              <div><span>{T('未计入回合','Excluded rounds')}</span><strong>{excludedRounds.length}</strong><small>{T('热身 / 重开 / 边界','warmup / restart / boundary')}</small></div>
              <div><span>{T('击杀事件','Kill events')}</span><strong>{formatNumber(counts.player_death, 0)}</strong><small>{T('录像原始计数','raw demo count')}</small></div>
              <div><span>{T('录像时长','Demo duration')}</span><strong>{result.demo.container?.playback_seconds ? formatNumber(result.demo.container.playback_seconds / 60, 0) : '—'}<em>{T('分','min')}</em></strong><small>{T('按实际录像时间','by recorded playback time')}</small></div>
              {technicalDetails && <div><span>{T('分析耗时','Run time')}</span><strong>{formatNumber(result.performance?.wall_seconds, 1)}<em>s</em></strong><small>{result.performance?.facts_cache_hit ? T('复用事实缓存','facts cache reused') : T('本次运行','this run')}</small></div>}
            </aside>
          </div>

          {running && (
            <Callout tone="info" title={job?.status === 'queued' ? T('任务在排队','Job queued') : T('正在分析','Analysing')} action={<button type="button" onClick={onCancel}>{T('取消任务','Cancel job')}</button>}>
              {job?.stage || tr('等待工作进程', 'Waiting for worker')}。{job?.detail ? <span className="muted"> {String(job.detail).split(String.fromCharCode(10))[0]}</span> : null}
            </Callout>
          )}

          <section className="round-band" aria-label={T('回合脉络','Round ledger')}>
            <div className="round-band-head">
              <div><span className="rule-code">ROUND LEDGER / 04</span><h2>{T('回合账本','Round ledger')}</h2><p>{T('比分按上方两队的顺序排列。缺少逐队比分时显示已记录的累计得分回合数。','Scores follow the team order above. When team scores are unavailable, the ledger shows the total scored rounds.')}</p></div>
              <button type="button" className="ghost" onClick={() => setShowExcluded(value => !value)} aria-expanded={showExcluded} aria-controls="excluded-rounds"><Icon name="chevron" size={14}/>{T('未计入','Excluded')} · {excludedRounds.length}</button>
            </div>
            {overtimeStarts.size > 0 && <div className="overtime-periods">{Array.from(overtimeStarts, ([period, first]) => {
              const score = scoreboard(first.score_before_by_clan);
              return <button type="button" key={period} onClick={() => onOpenReplay(first)}>
                <Icon name="play" size={12}/>{T(`回看第 ${period} 次加时`, `Replay overtime ${period}`)} · {roundIndexLabel(first)}{score && ' · ' + score}
              </button>;
            })}</div>}
            <div className="round-strip" role="group" aria-label={T('回合','Rounds')}>
              {result.rounds.map(round => {
                const display = scoreboard(round.score_after_by_clan) || (round.score_after_total != null ? T('累计 ', 'Total ') + round.score_after_total : '—');
                return (
                  <button type="button" key={round.round_id} className={'round-chip' + (round.complete ? '' : ' excluded')}
                    aria-label={`${round.complete ? roundText(round, lang) : T('未计入回合','Excluded round') + ' ' + roundCode(round)} · ${T('胜方','winner')} ${roundWinner(round, lang)} · ${display}${round.complete ? '' : ' · ' + T('未计入','excluded')}`}
                    onClick={() => onOpenAnalysis({round: round.round_id, scope: 'round'})}>
                    <span className="round-id">{roundCode(round)}</span>
                    <span className="round-winner">{round.complete || round.winner_clan ? roundWinner(round, lang) : phaseText(round.phase)}</span>
                    <strong>{display}</strong>
                  </button>
                );
              })}
            </div>
            <div id="excluded-rounds" className="round-disclosure" data-open={showExcluded} inert={!showExcluded}>
              <div><div className="excluded-list">
                {excludedRounds.length ? excludedRounds.map(round => (
                  <div className="excluded-item" key={round.round_id}><strong>{roundCode(round)}</strong><span>{phaseText(round.phase)}</span><p>{exclusionText(round.exclusion_reason || round.reason)}</p></div>
                )) : <p className="muted">{T('这场 demo 没有未计入的回合。','This demo has no excluded rounds.')}</p>}
                <p className="muted">{T('未计入不是零表现，它们只是不进入统计分母。','Excluded is not zero performance; these rounds simply never enter a denominator.')}</p>
              </div></div>
            </div>
          </section>

          <EconomyTimeline key={active} rounds={result.rounds} players={result.players}
            onReplay={(r,tick)=>onOpenReplay(r,'2d',tick)}/>

          <section className="lineups">
            <div className="lineups-head"><span className="rule-code">LINEUPS / 05</span><h2>{T('双方阵容','Lineups')}</h2><p>{T('按录像最终队伍分组；点击玩家进入对局分析。','Grouped by the recorded teams; open a player to analyse the match.')}</p></div>
            <div className="team-grid">
              {teams.map(team => {
                const roster = players.filter(player => player.team_number === team.team);
                return (
                  <section className="team-card" key={team.team}>
                    <header className="team-head">
                      <div><span className={'team-dot team-' + team.team} aria-hidden="true"/><h3>{team.name}</h3><small>{roster.length} {T('名玩家','players')}</small></div>
                      <span className="team-score-small">{formatNumber(team.score, 0)}</span>
                    </header>
                    <div className="team-table-scroll" tabIndex={0} role="region" aria-label={T('队伍球员表，可横向滚动','Team roster table, horizontally scrollable')}>
                      <table className="team-table">
                        <thead><tr><th>{T('玩家','Player')}</th><th className="num">{T('击杀','Kills')}</th><th className="num">{T('死亡','Deaths')}</th><th className="num">K/D <Explain metricId="kd"/></th><th className="num">ADR <Explain metricId="adr_raw"/></th><th className="num">KAST <Explain metricId="kast_local"/></th></tr></thead>
                        <tbody>
                          {roster.map(player => {
                            const cell = (id: string) => { const metric = metricFor(player.player_id, id); return metric ? metricDisplay(metric).text + metricDisplay(metric).suffix : '—'; };
                            return (
                              <tr key={player.player_id} onClick={() => onOpenAnalysis({player: player.player_id, scope: 'match'})} className="clickable">
                                <td><button type="button" className="player-name" onClick={event => { event.stopPropagation(); onOpenAnalysis({player: player.player_id, scope: 'match'}); }}>{player.name}</button>{technicalDetails && <small>{player.player_id}</small>}</td>
                                <td className="num">{cell('kills')}</td><td className="num">{cell('deaths')}</td><td className="num">{cell('kd')}</td><td className="num">{cell('adr_raw')}</td><td className="num">{cell('kast_local')}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <button type="button" className="team-open" onClick={() => onOpenAnalysis({player: roster[0]?.player_id, scope: 'match'})}>{T('打开对局分析','Open match analysis')} <Icon name="arrow-right" size={12}/></button>
                  </section>
                );
              })}
            </div>
          </section>

          <section className="modules">
            <div className="section-head"><div><span className="rule-code">MODULES / 06</span><h2>{T('分析模块','Analysis modules')}</h2><p>{T('已实现模块与当前结果状态。','Implemented modules and their result state.')}</p></div><button type="button" onClick={onOpenConfig}>{T('调整参数','Edit parameters')}</button></div>
            <div className="module-grid">
              {modules.filter(module => module.enabled).map(module => {
                const moduleResult = result.modules[module.id];
                return (
                  <article className="module-tile" key={module.id}>
                    <div className="module-tile-head"><h3>{lang === 'en' ? (MODULE_TITLES_EN[module.id] || module.title_en || module.title) : module.title}</h3><Badge status={moduleResult?.status || 'unsupported'} /></div>
                    <p>{lang === 'en' ? (MODULE_BLURB_EN[module.id] || MODULE_BLURB[module.id]) : MODULE_BLURB[module.id] || T('已启用模块','Enabled module')}</p>
                    <div className="module-tile-foot"><small>{moduleResult ? (moduleResult.metrics?.length || 0) + T(' 项指标',' metrics') : T('本次未运行','not run')}</small><button type="button" onClick={() => onOpenAnalysis({module: module.id})}>{T('打开','Open')} <Icon name="arrow-right" size={12}/></button></div>
                    {moduleResult?.status === 'partial' && <span className="module-partial">{T('部分可用','Partially available')} <Explain term="partial"/></span>}
                  </article>
                );
              })}
            </div>
            {modules.some(module => !module.enabled) && (
              <details className="planned"><summary>{T('开发计划（未实现，不会产生结果）','Planned (not implemented; produces no results)')}</summary><div className="planned-list">{modules.filter(module => !module.enabled).map(module => <div key={module.id}><strong>{lang === 'en' ? (module.title_en || module.title) : module.title}</strong><span>{T('规划中','Planned')}</span></div>)}</div></details>
            )}
          </section>
        </section>
      </div>
      }
    </div>
  );
}
import React, {useMemo, useState} from 'react';
import Icon from '../ui/Icon';
import {Badge, Callout, EmptyState, Segmented} from '../ui/primitives';
import Explain from '../explain/MetricExplain';
import {exclusionText, formatNumber, metricDisplay, phaseText, statusText} from '../app/format';
import type {Job, Metric, Obj, Result} from '../app/format';
import {roundCode, roundNumber} from '../components/analysis';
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

type OpenAnalysis = (options?: {player?: string; round?: string; scope?: 'match' | 'round'; module?: string}) => void;

export default function Overview({
  result, jobs, active, modules,
  onSelectJob, onOpenAnalysis, onOpenReplay, onOpenJobs, onOpenProfiles, onOpenMaps,
  onCancel, onRetry, onOpenConfig, technicalDetails, importPanel, mapNames, mapFilter, onMapFilter,
}: {
  result: Result | null;
  jobs: Job[];
  active: string;
  modules: Obj[];
  onSelectJob: (id: string) => void;
  onOpenAnalysis: OpenAnalysis;
  onOpenReplay: () => void;
  onOpenJobs: () => void;
  onOpenProfiles: () => void;
  onOpenMaps: () => void;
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
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [showExcluded, setShowExcluded] = useState(false);
  const job = jobs.find(item => item.id === active);
  const orderedJobs = useMemo(() => [...jobs].sort((a, b) => (b.created || 0) - (a.created || 0)), [jobs]);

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
  const excludedRounds = result?.rounds?.filter(round => !round.complete) || [];
  const players = result?.players || [];
  const mapName = result?.demo?.header?.map_name || '';
  const radars = mapName ? '/maps/' + mapName + '.png' : '';

  const filtered = orderedJobs.filter(item => (!search || (item.filename + ' ' + (item.map_name || '')).toLowerCase().includes(search.toLowerCase())) && (status === 'all' || (status === 'ready' ? ['succeeded', 'partial'].includes(item.status) : ['queued', 'running'].includes(item.status))));
  const groups = new Map<string, Job[]>();
  for (const item of filtered) {
    const date = dayStamp(item.created);
    groups.set(date, [...(groups.get(date) || []), item]);
  }
  const pending = orderedJobs.filter(item => ['queued', 'running'].includes(item.status));
  const jobIndex = (id: string) => String(orderedJobs.findIndex(item => item.id === id) + 1).padStart(3, '0');
  const importInput = () => {
    const input = document.getElementById('wb-import-input') as HTMLInputElement | null;
    input?.click();
  };
  const readyCount = jobs.filter(item => ['succeeded', 'partial'].includes(item.status)).length;

  const archiveHead = (
    <header className="archive-mast">
      <div className="archive-mast-meta"><span className="index-no">01 / MATCH LIBRARY</span><span>{jobs.length} FILES · LOCAL</span></div>
      <h1>{T('比赛卷宗','Match dossier')}<span>MATCH DOSSIER</span></h1>
      <p>{T('把真实录像整理成可核对的档案：比分、阵容、回合、证据。相同内容只计一场。','Turn real demos into a checkable dossier: score, rosters, rounds and evidence. Identical content is one match.')}</p>
      <div className="archive-figures">
        <div><strong>{jobs.length}</strong><span>{T('比赛文件','Match files')}</span></div>
        <div><strong>{readyCount}</strong><span>{T('可分析','Analysable')}</span></div>
        <div><strong>{pending.length}</strong><span>{T('进行中','In progress')}</span></div>
      </div>
    </header>
  );

  const startRow = (
    <section className="dossier-intake" aria-label={T('导入与快捷入口','Import and shortcuts')}>
      <div className="intake-head"><span className="rule-code">INTAKE / 02</span><h2>{T('下一份录像','Next demo')}</h2><p>{T('导入 .dem，建立新的比赛卷宗。','Import a .dem and open a new match dossier.')}</p></div>
      <div className="intake-actions">
        <button type="button" className="primary" onClick={importInput}><Icon name="upload" size={15}/>{T('导入 .dem','Import .dem')}</button>
        <button type="button" onClick={onOpenProfiles}>{T('档案','Archive')} <Icon name="arrow-right" size={13}/></button>
        <button type="button" onClick={onOpenMaps}>{T('地图','Map')} <Icon name="arrow-right" size={13}/></button>
      </div>
      <div className="intake-foot"><span className="live-dot"/><span>{T('本地解析 · 不上传录像','Local parsing · no uploads')}</span></div>
    </section>
  );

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
          <input aria-label={T('搜索比赛','Search matches')} placeholder={T('搜索文件名或地图','Search filename or map')} value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label className="status-filter">
          <span className="sr-only">{T('筛选比赛状态','Filter match status')}</span>
          <select aria-label={T('筛选比赛状态','Filter match status')} value={status} onChange={event => setStatus(event.target.value)}>
            <option value="all">{T('全部','All')}</option>
            <option value="ready">{T('完成','Ready')}</option>
            <option value="pending">{T('进行中','In progress')}</option>
          </select>
        </label>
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

      {!filtered.length && (
        <EmptyState icon="archive" title={jobs.length ? T('没有匹配的比赛','No matching matches') : T('还没有导入比赛','No matches imported yet')}>
          <p>{jobs.length ? T('换一个关键词或状态筛选。','Try another keyword or status.') : T('拖入一个或多个 .dem 文件，分析完成后会出现在这里。','Drop one or more .dem files; finished analyses appear here.')}</p>
          {!jobs.length && <div className="empty-actions"><button type="button" className="primary" onClick={importInput}>{T('选择 .dem 文件','Choose .dem files')}</button></div>}
        </EmptyState>
      )}

      {Array.from(groups, ([date, matches]) => (
        <section className="library-group" key={date}>
          <div className="library-group-head"><span>{date}</span><i/><span>{matches.length} {T('份','matches')}</span></div>
          <div className={'library-matches ' + layout}>
            {matches.map(item => (
              <button type="button" className={'library-match' + (item.id === active ? ' active' : '')} key={item.id} aria-pressed={item.id === active} onClick={() => onSelectJob(item.id)}>
                <span className="match-no">{jobIndex(item.id)}</span>
                <span className="match-code">{mapCode(item.map_name)}</span>
                <span className="match-copy">
                  <strong>{mapLabel(item.map_name)}<span className="match-time">{clockStamp(item.created)}</span></strong>
                  <small title={item.filename + ' · ' + item.id}>{item.filename}</small>
                </span>
                <span className="match-meta">{item.analysis_count || 1} {T('版','versions')}{item.identity_status === 'unverified' ? T(' · 身份待核',' · identity unverified') : ''}</span>
                <Badge status={item.status} />
                <Icon name="arrow-right" size={13} />
              </button>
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
          {result && <><button type="button" className="primary" onClick={() => onOpenAnalysis({scope: 'match'})}>{T('分析','Analyse')}</button><button type="button" onClick={onOpenReplay}>{T('回放','Replay')}</button></>}
          {['queued', 'running'].includes(job.status) ? <button type="button" onClick={onCancel}>{T('取消','Cancel')}</button> : ['failed', 'cancelled'].includes(job.status) ? <button type="button" onClick={onRetry}>{T('重试','Retry')}</button> : null}
        </div>
      )}
    </section>
  );

  const rail = (
    <aside className="dossier-index">
      {archiveHead}
      {startRow}
      {importPanel}
      {library}
    </aside>
  );

  if (!result) return (
    <div className="overview dossier-layout">
      {rail}
      <section className="dossier-empty">
        <div className="empty-map-plate"><span>NO MATCH / 000</span><i/><i/><i/></div>
        <span className="index-no">MATCH DOSSIER / STANDBY</span>
        <h2>{T('选择一场比赛','Choose a match')}<br/>{T('展开完整卷宗','Open the dossier')}</h2>
        <p>{T('比分、阵容、回合账本、指标与证据会在这里展开。所有内容来自真实录像。','Score, lineups, round ledger, metrics and evidence open here. Everything comes from a real demo.')}</p>
        <div className="empty-actions">
          <button type="button" className="primary" onClick={importInput}>{T('导入第一份录像','Import first demo')}</button>
          <button type="button" onClick={onOpenJobs}>{T('查看任务队列','View jobs')}</button>
        </div>
      </section>
    </div>
  );

  const running = job && ['queued', 'running'].includes(job.status);

  return (
    <div className="overview dossier-layout">
      {rail}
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
                  <p className="match-sub">{players.length} {T('名玩家','players')} · {includedRounds.length} {T('个完整正式回合','complete official rounds')} · {T('只统计通过边界检查的回合','only rounds passing boundary checks')}</p>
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
                <button type="button" onClick={onOpenReplay}><Icon name="play" size={14}/>{T('2D 回放','2D replay')}</button>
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
              <div><span>{T('完整正式回合','Complete rounds')}</span><strong>{includedRounds.length}</strong><small>{T('进入统计分母','In denominators')}</small></div>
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
              <div><span className="rule-code">ROUND LEDGER / 04</span><h2>{T('回合账本','Round ledger')}</h2><p>{T('每个单元是一个计入统计的回合；数字为录像记录的双方累计总比分。','Each cell is a counted round; the number is the recorded cumulative score.')}</p></div>
              <button type="button" className="ghost" onClick={() => setShowExcluded(value => !value)} aria-expanded={showExcluded}>{T('未计入','Excluded')} · {excludedRounds.length}</button>
            </div>
            <div className="round-strip" role="list">
              {result.rounds.map(round => {
                const display = String(round.score_after_total ?? '—');
                return (
                  <button type="button" role="listitem" key={round.round_id} className={'round-chip' + (round.complete ? '' : ' excluded')}
                    aria-label={`${T('回合','Round')} ${roundNumber(round)} · ${T('胜方','winner')} ${round.winner_clan || T('未知','unknown')}${round.winner_side ? ' · ' + round.winner_side : ''} · ${display}${round.complete ? '' : ' · ' + T('未计入','excluded')}`}
                    onClick={() => onOpenAnalysis({round: round.round_id, scope: 'round'})}>
                    <span className="round-id">{roundCode(round)}</span>
                    <span className="round-winner">{round.winner_clan ? round.winner_clan + (round.winner_side ? ' · ' + round.winner_side : '') : (round.complete ? T('胜队未知','winner unknown') : phaseText(round.phase))}</span>
                    <strong>{display}</strong>
                  </button>
                );
              })}
            </div>
            {showExcluded && (
              <div className="excluded-list">
                {excludedRounds.length ? excludedRounds.map(round => (
                  <div className="excluded-item" key={round.round_id}><strong>{roundCode(round)}</strong><span>{phaseText(round.phase)}</span><p>{exclusionText(round.exclusion_reason || round.reason)}</p></div>
                )) : <p className="muted">{T('这场 demo 没有未计入的回合。','This demo has no excluded rounds.')}</p>}
                <p className="muted">{T('未计入不是零表现，它们只是不进入统计分母。','Excluded is not zero performance; these rounds simply never enter a denominator.')}</p>
              </div>
            )}
          </section>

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
    </div>
  );
}
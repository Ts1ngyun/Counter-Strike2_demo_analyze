import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {Job, Metric, Obj, Result, RoundStatRow, RoundStatsResponse} from '../app/format';
import type {Preferences} from '../theme/appearance';
import {api, ApiError} from '../app/api';
import {Callout, EmptyState, Spinner} from '../ui/primitives';
import Icon from '../ui/Icon';
import {L, useI18n} from '../i18n';
import {RoundCoverageNote, AbilityPanels, Awards, RatingBadge, RoundLabel, roundCode, SideSwitch, type Side, sideNum} from '../components/analysis';
import {MetricStat} from '../components/metrics';
import RatingLab from './RatingLab';
import OpeningReview from './OpeningReview';
import Heatmap from '../components/Heatmap';
import FirstShotFinding from './FirstShotFinding';
import MatchHighlights from './MatchHighlights';
import AimGeometry from './AimGeometry';
import TeammateFlashes from './TeammateFlashes';
import WeaponPreference from './WeaponPreference';
import './analysis-ledger.css';

type ScopeMode = 'match' | 'round';
type OpenReplay = (focus: {tick: number; round_id?: string; player_id?: string; module?: string; evidence?: string}, jobId?: string) => void;

const NAV_SECTIONS = ['overview','rating','abilities','aim','stop','spray','flash','heatmap','awards'] as const;
type Section = typeof NAV_SECTIONS[number];

const CORE = ['kills','deaths','assists','kd','kpr','dpr','adr_raw','adr_effective','kast_local','hs_kill_pct','opening_difference','multi_kill_rate','survival_rate'];
const AIM = ['kill_pitch_span_p50','kill_pitch_range_p50','eligible_kill_windows','death_pitch_span_p50','nonkill_pitch_span_p50'];
const STOP = ['movement_to_first_shot_ready_rate','shot_stationary_ready_rate','reverse_input_evidence'];
const SPRAY = ['view_pitch_delta_p50','descriptive_sequences','compensation_residual_rms','actual_impact_dispersion'];
const FLASH = ['enemy_affected_flashes','flash_detonations','flash_assists_recorded','enemy_blind_records','teammate_blind_records'];

function sideOf(scope: Obj, side: Side) {
  const team = sideNum(side);
  return team === null ? !scope.team : scope.team === team;
}

function simple(module: Obj | undefined, id: string, side: Side, playerId: string, extra: (m: Metric) => boolean = () => true): Metric | undefined {
  return (module?.metrics || []).find((m: Metric) => m.metric_id === id && String(m.scope.player_id) === String(playerId) && sideOf(m.scope, side) && !m.scope.weapon && !m.scope.weapon_set && !m.scope.self_pose && !m.scope.distance_bucket && !m.scope.analysis_mode && !m.scope.ground && extra(m));
}

function playersByTeam(result: Result, lang: 'zh' | 'en'): {team: number; name: string; players: Obj[]; wins: number | null}[] {
  const first = result.rounds.find(r => r.complete && r.phase === 'official' && r.participants_json);
  let roster: Obj[] = [];
  try { roster = JSON.parse(first?.participants_json || '[]'); } catch {}
  const map = new Map(roster.map(p => [String(p.player_id), p]));
  const groups: {team: number; name: string; players: Obj[]; wins: number | null}[] = [];
  for (const team of [2,3]) {
    const members = result.players.filter(p => map.get(String(p.player_id))?.team_num === team);
    if (!members.length) continue;
    const name = first?.team_names?.[String(team)];
    groups.push({team, name: name || L('队伍未知', 'Team unknown', lang), players: members, wins: name ? result.rounds.filter(r => r.complete && r.phase === 'official' && r.winner_clan === name).length : null});
  }
  const known = new Set(groups.flatMap(g => g.players.map(p => String(p.player_id))));
  const rest = result.players.filter(p => !known.has(String(p.player_id)));
  if (rest.length) groups.push({team: 0, name: L('队伍未知', 'Team unknown', lang), players: rest, wins: null});
  return groups;
}

function bestPlayer(result: Result, ability: Obj | undefined): string {
  if (!ability) return result.players[0]?.player_id || '';
  const rank = ability.details?.awards?.ranking?.[0]?.player_id;
  if (rank) return String(rank);
  return result.players[0]?.player_id || '';
}

function ModuleGrid({module, ids, side, playerId, lang, onEvidence, emptyText}: {
  module?: Obj; ids: string[]; side: Side; playerId: string; lang: string; onEvidence: (m: Metric) => void; emptyText: string;
}) {
  const team = sideNum(side as Side);
  const metrics = (module?.metrics || []).filter((m: Metric) => String(m.scope.player_id) === String(playerId) && ids.includes(m.metric_id) && (team === null ? !m.scope.team : m.scope.team === team) && !m.scope.weapon && (!m.scope.weapon_set || m.scope.weapon_set === 'all') && !m.scope.self_pose && !m.scope.distance_bucket && !m.scope.ground && !m.scope.round_id);
  if (!metrics.length) return <p className="muted">{emptyText}</p>;
  return <div className="metric-row">{metrics.map((m: Metric) => {
    const peers = (module?.metrics || []).filter((p: Metric) => p.metric_id === m.metric_id && (team === null ? !p.scope.team : p.scope.team === team) && p.scope.player_id !== m.scope.player_id).map((p: Metric) => p.value).filter((v: any) => typeof v === 'number');
    return <MetricStat key={m.metric_id + JSON.stringify(m.scope)} metric={m} lang={lang as any} peers={peers} onEvidence={() => onEvidence(m)} />;
  })}</div>;
}

export default function Analysis({
  restoreInitialSection=true, result, job, active, modules, section, onSection, player, onPlayer, round, onRound,
  scopeMode, onScope, side, onSide, prefs, onOpenConfig, onReplay, onOpenDetails, onRerun,
}: {
  restoreInitialSection?:boolean; result: Result; job?: Job; active: string; modules: Obj[];
  section: string; onSection: (section: string) => void;
  player: string; onPlayer: (id: string) => void;
  round: string; onRound: (id: string) => void;
  side: Side; onSide: (side: Side) => void;
  scopeMode: ScopeMode; onScope: (mode: ScopeMode) => void;
  prefs: Preferences; onOpenConfig: () => void; onReplay: OpenReplay; onOpenDetails: (player:string)=>void; onRerun: () => void;
}) {
  const {t, lang} = useI18n();
  const [roundData, setRoundData] = useState<RoundStatsResponse | null>(null);
  const [roundError, setRoundError] = useState('');
  const [roundLoading, setRoundLoading] = useState(false);
  const groups = useMemo(() => playersByTeam(result, lang), [result, lang]);
  const current = player || bestPlayer(result, result.modules.player_ability);
  const playerInfo = result.players.find(p => String(p.player_id) === String(current));
  const playerTeam = groups.find(g => g.players.some(p => String(p.player_id) === String(current))) || groups[0];
  const ability = result.modules.player_ability;
  const basic = result.modules.basic_stats;
  const role = result.modules.role_analysis?.details?.roles?.find((entry: Obj) =>
    String(entry.scope.player_id) === String(current) && sideOf(entry.scope, side));
  const selectedRound = scopeMode === 'round' ? result.rounds.find(r => r.round_id === round) : undefined;
  const roundOptions = result.rounds.filter(r => r.complete && r.phase === 'official')
    .map(r => ({id: r.round_id, label: roundCode(r)}));
  const selectRound = (id: string) => {
    onRound(id);
    onScope(id ? 'round' : 'match');
  };
  const mapName = result.demo?.header?.map_name || job?.map_name || '';
  const totalRounds = roundOptions.length;

  useEffect(() => {
    setRoundData(null); setRoundError('');
    if (scopeMode !== 'round' || !round) return;
    const controller = new AbortController();
    setRoundLoading(true);
    api('/jobs/' + active + '/round-stats?round_id=' + encodeURIComponent(round), {signal: controller.signal})
      .then(d => { if (!controller.signal.aborted) setRoundData(d); })
      .catch(e => { if (e?.name !== 'AbortError') setRoundError(e instanceof ApiError ? e.message : String(e)); })
      .finally(() => { if (!controller.signal.aborted) setRoundLoading(false); });
    return () => controller.abort();
  }, [active, round, scopeMode]);

  const refs = useRef<Record<string, HTMLElement | null>>({});
  const initialSection = useRef(restoreInitialSection ? section : 'overview');
  useEffect(() => {
    const list = NAV_SECTIONS.map(id => refs.current[id]).filter(Boolean) as HTMLElement[];
    if (!list.length) return;
    const rail = list[0].closest('.ledger-layout')?.querySelector<HTMLElement>('.section-rail');
    const header = document.querySelector('.station-bar');
    const positionRail = () => {
      if (rail && header) rail.style.top = `${header.getBoundingClientRect().height + 8}px`;
    };
    positionRail();
    const headerObserver = new ResizeObserver(positionRail);
    if (header) headerObserver.observe(header);
    // Restore a deep link once. Passive section updates must never initiate scrolling.
    const initial = refs.current[initialSection.current];
    if (initial && initialSection.current !== 'overview') {
      initial.scrollIntoView({behavior: 'instant', block: 'start'});
    }
    let thresholds: number[] = [];
    const updateSection = () => {
      let index = list.length - 1;
      if (scrollY + innerHeight < document.documentElement.scrollHeight - 2) {
        while (index > 0 && thresholds[index] > scrollY) index--;
      }
      onSection(list[index].id.replace('section-', ''));
    };
    const measure = () => {
      const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      thresholds = list.map(el => scrollY + el.getBoundingClientRect().top - padding -
        (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) - 2);
      updateSection();
    };
    const observer = new ResizeObserver(measure);
    list.forEach(el => observer.observe(el));
    observer.observe(document.body);
    measure();
    window.addEventListener('scroll', updateSection, {passive: true});
    return () => {
      observer.disconnect();
      headerObserver.disconnect();
      window.removeEventListener('scroll', updateSection);
    };
  }, [onSection]);

  const ratingMetric = useMemo(() => {
    const team = sideNum(side);
    return (ability?.metrics || []).find((m: Metric) => m.metric_id === 'rating_estimate' && String(m.scope.player_id) === String(current) && (team === null ? !m.scope.team : m.scope.team === team));
  }, [ability, current, side]);
  const swingMetric = useMemo(() => {
    const team = sideNum(side);
    return (ability?.metrics || []).find((m: Metric) => m.metric_id === 'round_swing' && String(m.scope.player_id) === String(current) && (team === null ? !m.scope.team : m.scope.team === team));
  }, [ability, current, side]);
  const currentRoundRow = scopeMode === 'round' ? roundData?.rows.find(r => String(r.player_id) === String(current)) : undefined;
  const emptyCoreMessage = currentRoundRow
    ? L(`这名玩家这一回合在 ${currentRoundRow.team === 2 ? 'T' : 'CT'} 方；请切换阵营或选择“双方”。`, `This player was on ${currentRoundRow.team === 2 ? 'T' : 'CT'} this round; switch side or choose Both.`, lang)
    : scopeMode === 'round' && selectedRound && !selectedRound.complete ? L('这一回合未计入统计。', 'This round is excluded from statistics.', lang)
    : scopeMode === 'round' && roundData ? L('这名玩家没有参与这一回合。', 'This player did not take part in this round.', lang)
    : L('这一范围没有基础统计；请重新分析。','No core stats in this scope; re-run the analysis.',lang);
  const coreMetrics = useMemo(() => {
    if (scopeMode === 'round') {
      const row = roundData?.rows.find(r => String(r.player_id) === String(current));
      // Every round row carries the side the player was on, so "both" must keep it.
      const team = sideNum(side);
      return row ? row.metrics.filter(m => CORE.includes(m.metric_id) && (team === null || m.scope.team === team)) : [];
    }
    return CORE.map(id => simple(basic, id, side, String(current))).filter(Boolean) as Metric[];
  }, [basic, side, scopeMode, roundData, current]);

  const openEvidence = (moduleId: string, metric: Metric) => {
    if (metric.damage_sample) {
      const {tick, round_id, evidence_id} = metric.damage_sample;
      onReplay({tick, round_id, player_id: String(current), module: moduleId, evidence: evidence_id}, active);
      return;
    }
    const evidence = metric.evidence_refs?.[0];
    onReplay({tick: 0, round_id: metric.scope.round_id, player_id: String(current), module: moduleId, evidence}, active);
  };
  const corePeers = (metric: Metric) => {
    if (scopeMode === 'round' && roundData) {
      const team = sideNum(side);
      return roundData.rows.filter((r: RoundStatRow) => (team === null || r.team === team)).map((r: RoundStatRow) => r.metrics.find((m: Metric) => m.metric_id === metric.metric_id)?.value).filter((v: any): v is number => typeof v === 'number');
    }
    const team = sideNum(side);
    return (basic?.metrics || []).filter((m: Metric) => m.metric_id === metric.metric_id && (team === null ? !m.scope.team : m.scope.team === team) && m.scope.player_id !== metric.scope.player_id).map((m: Metric) => m.value).filter((v: any): v is number => typeof v === 'number');
  };
  const [chapterQuery,setChapterQuery] = useState('');
  const sections: {id: Section; label: string}[] = [
    {id:'overview', label:t('analysis.overview')}, {id:'rating', label:'Rating Lab'}, {id:'abilities', label:t('analysis.abilities')},
    {id:'aim', label:t('analysis.aim')}, {id:'stop', label:t('analysis.stop')},
    {id:'spray', label:t('analysis.spray')}, {id:'flash', label:t('analysis.flash')},
    {id:'heatmap', label:t('analysis.heatmap')}, {id:'awards', label:t('analysis.awards')},
  ];

  const visibleSections = sections.filter(s => (s.label+' '+s.id).toLowerCase().includes(chapterQuery.trim().toLowerCase()));
  const jumpSection = (id: string) => {
    onSection(id);
    refs.current[id]?.scrollIntoView({block: 'start', behavior: 'instant'});
  };
  return <div className="analysis-ledger">
    <div className="ledger-layout">
      <label className="compact-section-nav">{t('analysis.leftNav')}
        <select value={section} onChange={e=>jumpSection(e.target.value)}>{sections.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>
      </label>
      <nav className="section-rail" aria-label={t('analysis.leftNav')}>
        <input type="search" aria-label={L('查找分析章节','Find section',lang)} placeholder={L('查找章节','Find section',lang)} value={chapterQuery}
          onChange={e=>setChapterQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter' && visibleSections[0]) jumpSection(visibleSections[0].id); if(e.key==='Escape') setChapterQuery('');}}/>
        {!visibleSections.length && <small>{L('没有匹配章节','No matching section',lang)}</small>}
        {visibleSections.map(s => <button key={s.id} type="button" aria-current={section === s.id ? 'true' : undefined} className={section === s.id ? 'active' : ''} onClick={() => jumpSection(s.id)}><span>{String(sections.indexOf(s)+1).padStart(2,'0')}</span>{s.label}</button>)}
      </nav>
      <div className="ledger-main">
        <header className="ledger-hero">
          <div className="ledger-kicker"><span className="hero-index">02</span><span>{t('analysis.eyebrow')} / {mapName || L('地图未知','map unknown',lang)}</span></div>
          <div className="ledger-hero-grid">
            <div className="hero-identity">
              <h1>{playerInfo?.name || t('analysis.pickPlayer')}<span>{playerTeam?.name || L('队伍未知','team unknown',lang)}</span></h1>
              <p>{selectedRound ? <RoundLabel round={selectedRound} lang={lang} /> : (L('全部已收录正式回合','All recorded official rounds',lang))} · {side === 'both' ? L('双方','Both sides',lang) : L(side + ' 方', side + ' side',lang)}</p>
              <div className="hero-actions">

                <button type="button" className="ghost" onClick={onOpenConfig}><Icon name="sliders" size={14} />{lang === 'zh' ? '分析配置' : 'Run config'}</button>
              </div>
            </div>
            <div className="hero-score">
              <span className="hero-team-name">{groups[0]?.name || 'T'}</span>
              <b>{groups[0]?.wins ?? '—'}<i>:</i>{groups[1]?.wins ?? '—'}</b>
              <span className="hero-team-name">{groups[1]?.name || 'CT'}</span>
              <small>{L('已收录回合胜负','recorded round wins',lang)} · {totalRounds} {L('回合','rounds',lang)}</small>
            </div>
            <RatingBadge rating={ratingMetric?.value} swing={swingMetric?.value} lang={lang} />
          </div>
          <RoundCoverageNote coverage={result.round_coverage} lang={lang}/>
        </header>

        <div className="ledger-controls station-filters">
          <label>{t('common.players')}
            <select value={current} onChange={event => onPlayer(event.target.value)}>
              {groups.map(group => <optgroup key={group.team} label={group.name}>
                {group.players.map(p => <option key={p.player_id} value={p.player_id}>{p.name}</option>)}
              </optgroup>)}
            </select>
          </label>
                <label className="hero-round"><span>{t('analysis.roundScope')}</span><select value={scopeMode === 'round' ? round : ''} onChange={e => selectRound(e.target.value)}><option value="">{t('analysis.allRounds')}</option>{roundOptions.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
          <SideSwitch side={side} onChange={onSide} lang={lang} />
          <span className="side-note" title={t('analysis.sideBasis')}>{side === 'both' ? L('双方合计。','Combined sides.',lang) : L('仅显示该阵营的回合。','Only rounds on this side.',lang)}</span>
        </div>

        <section className="ledger-section" id="section-overview" ref={el => {refs.current.overview = el;}}>
          <div className="section-title"><div><span className="section-no">01</span><h2>{t('analysis.basic')}</h2><p>{scopeMode === 'round' ? L('基础统计只显示所选回合。','Core stats show the selected round.',lang) : L('本场表现概览。','A quick read of this match.',lang)}</p></div><span className="section-meta">{scopeMode === 'round' ? <RoundLabel round={selectedRound} lang={lang} compact /> : L('全部回合','all rounds',lang)}</span></div>
          {scopeMode === 'round' && <p className="muted">{L('基础统计、热力图和对局明细按所选回合筛选。能力、瞄准、射击、闪光汇总和奖项采用整场所选阵营。','Core stats, the heatmap and match details use the selected round. Ability, aim, shooting, flash summaries and awards use the selected side across the match.',lang)}</p>}
          <OpeningReview key={[active,current,side,scopeMode,round].join('/')} result={result} player={String(current)} side={side} round={scopeMode==='round'?round:undefined}
            onReplay={focus=>onReplay(focus,active)} onRerun={onRerun}/>
          {scopeMode === 'round' && roundLoading && <p className="muted"><Spinner label={t('common.loading')} /></p>}
          {roundError && <Callout tone="danger" title={L('单回合读取失败','Round stats failed',lang)}>{roundError}</Callout>}
          {scopeMode === 'round' && roundLoading ? <div className="core-skeleton" role="status" aria-live="polite"><Spinner label={t('common.loading')} /></div> : <div className="core-grid">{coreMetrics.map((m: Metric) => <MetricStat key={m.metric_id + JSON.stringify(m.scope)} metric={m} lang={lang} peers={corePeers(m)} onEvidence={m.damage_sample || (scopeMode === 'round' && m.metric_id === 'kast_local') ? () => openEvidence('basic_stats', m) : undefined} />)}</div>}
          {!coreMetrics.length && !roundLoading && <p className="muted">{emptyCoreMessage}</p>}
          <TeammateFlashes module={result.modules.fun_stats} player={String(current)} side={side}
            roundLabel={id => roundOptions.find(r => r.id === id)?.label || id}
            onReplay={row => onReplay({tick: row.tick, round_id: row.round_id, player_id: String(current)}, active)}/>
          <p className="section-footnote">{L('颜色仅表示同场同位置表现；未知保持中性。','Colours compare like-for-like in this match; unknown stays neutral.',lang)}</p>
        </section>

        <section className="ledger-section" id="section-rating" ref={el => {refs.current.rating = el;}}>
          <RatingLab result={result} player={String(current)} side={side} onSide={onSide} onPlayer={onPlayer} onRerun={onRerun}
            onReplay={row => onReplay({tick:row.tick, round_id:row.round_id, player_id:String(current), module:'basic_stats', evidence:row.evidence_id},active)}/>
        </section>

        <MatchHighlights result={result} player={String(current)} roundId={scopeMode === 'round' ? round : undefined} team={sideNum(side) === null ? undefined : String(sideNum(side))} onOpenDetails={() => onOpenDetails(String(current))} onReplay={focus => onReplay(focus, active)} onRerun={onRerun} />

        <section className="ledger-section" id="section-abilities" ref={el => {refs.current.abilities = el;}}>
          <div className="section-title"><div><span className="section-no">02</span><h2>{t('analysis.abilities')}</h2><p>{t('analysis.abilityIntro')}</p></div><span className="section-meta">{ability?.details?.side_support?.supported ? L('分侧可用','side-ready',lang) : L('未能分侧','side unavailable',lang)}</span></div>
          <WeaponPreference role={role} available={Array.isArray(result.modules.role_analysis?.details?.roles)} settings={result.config?.parameters?.role_analysis}
            roundLabel={id=>roundOptions.find(r=>r.id===id)?.label || id}
            onReplay={(tick,id)=>onReplay({tick,round_id:id,player_id:String(current)},active)} />
          {!ability ? <Callout tone="danger" title={L('这次分析没有能力模块','No ability module in this analysis',lang)} action={<button type="button" onClick={onRerun}>{L('重新分析','Re-analyse',lang)}</button>}>{L('历史任务保持原算法版本。重新分析会在新版本中生成能力明细。','Historical jobs keep their algorithm version. Re-analysing creates the new capability module.',lang)}</Callout> : <AbilityPanels module={ability} side={side} playerId={String(current)} lang={lang} onEvidence={m => openEvidence('player_ability', m)} />}
        </section>

        <section className="ledger-section" id="section-aim" ref={el => {refs.current.aim = el;}}>
          <div className="section-title"><div><span className="section-no">03</span><h2>{t('analysis.aim')}</h2><p>{t('analysis.aimHint')}</p></div></div>
          <ModuleGrid module={result.modules.head_line} ids={AIM} side={side} playerId={String(current)} lang={lang} onEvidence={m => openEvidence('head_line', m)} emptyText={t('analysis.unknownSide')} />
          <AimGeometry metrics={result.modules.head_line?.metrics || []} player={String(current)} side={side}
            onReplay={sample => onReplay({tick: sample.tick, round_id: sample.round_id, player_id: String(current),
              module: 'head_line', evidence: sample.evidence_id}, active)}/>
        </section>

        <section className="ledger-section" id="section-stop" ref={el => {refs.current.stop = el;}}>
          <div className="section-title"><div><span className="section-no">04</span><h2>{t('analysis.stop')}</h2><p>{t('analysis.stopHint')}</p></div></div>
          <FirstShotFinding key={[active,current,side,scopeMode,round].join('/')} job={active} player={String(current)} side={side}
            round={scopeMode==='round' ? round : ''} available={!!result.modules.combat_review?.details?.first_shot_review}
            roundLabel={id=>roundOptions.find(r=>r.id===id)?.label || id}
            onReplay={(tick,id)=>onReplay({tick,round_id:id,player_id:String(current)},active)} onRerun={onRerun}/>
          <ModuleGrid module={result.modules.stop_shooting} ids={STOP} side={side} playerId={String(current)} lang={lang} onEvidence={m => openEvidence('stop_shooting', m)} emptyText={t('analysis.unknownSide')} />
        </section>

        <section className="ledger-section" id="section-spray" ref={el => {refs.current.spray = el;}}>
          <div className="section-title"><div><span className="section-no">05</span><h2>{t('analysis.spray')}</h2><p>{t('analysis.sprayHint')}</p></div></div>
          <ModuleGrid module={result.modules.recoil_control} ids={SPRAY} side={side} playerId={String(current)} lang={lang} onEvidence={m => openEvidence('recoil_control', m)} emptyText={t('analysis.unknownSide')} />
        </section>

        <section className="ledger-section" id="section-flash" ref={el => {refs.current.flash = el;}}>
          <div className="section-title"><div><span className="section-no">06</span><h2>{t('analysis.flash')}</h2><p>{t('analysis.flashHint')}</p></div></div>
          <ModuleGrid module={result.modules.utility_analysis} ids={FLASH} side={side} playerId={String(current)} lang={lang} onEvidence={m => openEvidence('utility_analysis', m)} emptyText={t('analysis.unknownSide')} />
          <details className="evidence-note"><summary>{t('common.evidence')} · {L('在哪里看','where to inspect',lang)}</summary><p>{t('analysis.evidenceHint')}</p><button type="button" className="ghost" onClick={() => onReplay({tick: 0, player_id: String(current), module: 'utility_analysis'}, active)}>{t('analysis.openReplay')} <Icon name="arrow-right" size={14} /></button></details>
        </section>

        <section className="ledger-section" id="section-heatmap" ref={el => {refs.current.heatmap = el;}}>
          <div className="section-title"><div><span className="section-no">07</span><h2>{t('analysis.heatmap')}</h2><p>{t('analysis.heatmapHint')}</p></div><span className="section-meta">{L('连续密度','continuous density',lang)}</span></div>
          {current ? <Heatmap jobId={active} playerId={String(current)} side={side} lang={lang} mapName={mapName} round={scopeMode === 'round' ? round : ''} rounds={roundOptions} onRound={selectRound} /> : <p className="muted">{t('analysis.pickPlayer')}</p>}
        </section>

        <section className="ledger-section" id="section-awards" ref={el => {refs.current.awards = el;}}>
          <div className="section-title"><div><span className="section-no">08</span><h2>{t('analysis.mvp')} / {t('analysis.liability')}</h2><p>{t('analysis.awardRule')}</p></div><span className="section-meta">{side === 'both' ? L('双方合计','both sides',lang) : side}</span></div>
          <Awards module={ability} players={result.players} lang={lang} side={side} onSelect={onPlayer} />
        </section>

        <footer className="ledger-footer"><span>{L('数据只来自本机录像与保留事实。','Data comes only from the local demo and retained facts.',lang)}</span><span>{L('算法版本随报告保存','algorithm versions stay with the report',lang)}</span><button type="button" className="ghost" onClick={() => onReplay({tick: 0, player_id: String(current)}, active)}>{L('打开完整回放与证据','Open full replay and evidence',lang)} <Icon name="arrow-right" size={14} /></button></footer>
      </div>
    </div>
  </div>;
}

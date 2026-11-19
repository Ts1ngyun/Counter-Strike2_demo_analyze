import React, {useMemo} from 'react';
import type {Metric, Obj, Result} from '../app/format';
import type {Lang} from '../i18n';
import {L, useI18n} from '../i18n';
import {serverText} from '../explain/serverText';
import {Segmented} from '../ui/primitives';
import {MetricStat, metricTitle, metricValue} from './metrics';

export type Side = 'both' | 'T' | 'CT';
export const sideNum = (side: Side) => side === 'T' ? 2 : side === 'CT' ? 3 : null;

export function SideSwitch({side, onChange, lang}: {side: Side; onChange: (side: Side) => void; lang: Lang}) {
  const {t} = useI18n();
  return <Segmented className="side-switch" label={t('analysis.sideBasis')} value={side}
    onChange={value => onChange(value as Side)} options={[
      {value: 'both', label: t('common.both')}, {value: 'T', label: t('common.t')}, {value: 'CT', label: t('common.ct')},
    ]}/>;

}

export function RoundCoverageNote({coverage, lang}: {coverage: Result['round_coverage']; lang: Lang}) {
  if (!coverage || coverage.status === 'continuous') return null;
  if (coverage.status === 'unknown') return <p className="round-coverage-note">{L('比分记录不足，无法核对正式回合覆盖范围。','The available scores cannot verify which official rounds are covered.',lang)}</p>;
  const missing = (coverage.gaps || []).map(([a,b]) => a === b ? 'R' + a : 'R' + a + '–R' + b).join(', ');
  return <p className="round-coverage-note">{L(
    `本次统计收录 ${coverage.recorded} 个回合（R${coverage.first}–R${coverage.last}）。${missing} 缺少可计入的回合记录。`,
    `Statistics cover ${coverage.recorded} recorded rounds (R${coverage.first}–R${coverage.last}). No countable records for ${missing}.`,lang)}</p>;
}

function scoredNumber(round: Obj) {
  const number = round.round_number_basis === 'scoreboard' ? round.round_number : round.score_after_total;
  if (round.round_number_basis === 'recording_only' || !round.complete || round.score_delta !== 1 || !Number.isInteger(number) || number < 1) return null;
  return number;
}

export function roundNumber(round: Obj) {
  return scoredNumber(round) ?? round.recorded_round_number ?? round.round_number ?? (Number(String(round.round_id || '').replace(/^r/, '')) || '?');
}

/** R denotes a verified scoreboard round. # denotes its place in the recording. */
export function roundIndexLabel(round: Obj) {
  return `${scoredNumber(round) != null ? 'R' : '#'}${roundNumber(round)}`;
}

export function roundCode(round: Obj) {
  return roundIndexLabel(round) + overtimeSuffix(round);
}

export function roundText(round: Obj, lang: Lang) {
  const n = roundNumber(round);
  return (scoredNumber(round) != null ? L(`回合 ${n}`, `Round ${n}`, lang)
    : L(`录像内 #${n}`, `Recording #${n}`, lang)) + overtimeSuffix(round);
}

export function overtimeSuffix(round: Obj) {
  return round.complete && Number.isInteger(round.overtime_period) && round.overtime_period > 0 ? ' · OT' + round.overtime_period : '';
}

export function roundTag(rounds: Obj[] | null | undefined, roundId: unknown) {
  const id = String(roundId ?? '');
  const round = rounds?.find(r => r.round_id === id);
  return round ? roundCode(round) : id;
}

export function roundWinner(round: Obj, lang: Lang): string {
  const side = round.winner_side;
  if (round.winner_clan) return [round.winner_clan, side].filter(Boolean).join(' · ');
  if (side) return L(`${side} 胜 · 队名未知`, `${side} won · team name unknown`, lang);
  return L('胜方未知', 'Winner unknown', lang);
}

export function RoundLabel({round, lang, compact = false}: {round?: Obj | null; lang: Lang; compact?: boolean}) {
  if (!round) return <span>{L('全部回合', 'All rounds', lang)}</span>;
  const base = compact ? roundCode(round) : roundText(round, lang);
  return <span className="round-label"><b>{base}</b>{' · '}<small className={round.winner_clan ? undefined : 'unknown'}>{roundWinner(round, lang)}</small></span>;
}

export function RatingBadge({rating, swing, lang, label = true}: {rating?: number | null; swing?: number | null; lang: Lang; label?: boolean}) {
  return <div className="rating-badge">
    <div><span>{label ? (lang === 'zh' ? 'Rating 2.0 估算' : 'Rating 2.0 estimate') : 'Rating'}</span><strong>{typeof rating === 'number' ? rating.toFixed(2) : '—'}</strong>{label && <small>{L('社区估算', 'community estimate', lang)}</small>}</div>
    <div><span>{label ? (lang === 'zh' ? 'Round Swing 实验' : 'Round Swing experimental') : 'Swing'}</span><strong>{typeof swing === 'number' ? (swing > 0 ? '+' : '') + swing.toFixed(2) : '—'}</strong>{label && <small>{L('百分点 / 回合', 'pp / round', lang)}</small>}</div>
  </div>;
}

export function AbilityPanels({module, side, lang, playerId, onEvidence}: {
  module?: Obj; side: Side; lang: Lang; playerId?: string; onEvidence?: (metric: Metric) => void;
}) {
  const {t} = useI18n();
  const team = sideNum(side);
  const groups = useMemo(() => {
    if (!module?.details?.metric_groups) return [];
    const owner = (m: Metric) => !playerId || String(m.scope?.player_id) === String(playerId);
    return module.details.metric_groups.filter((g: Obj) => g.id !== 'rating').map((g: Obj) => {
      const metrics = (module.metrics || []).filter((m: Metric) => owner(m) && g.metric_ids?.includes(m.metric_id) && (team === null ? !m.scope.team : m.scope.team === team));
      return {...g, metrics};
    }).filter((g: Obj) => g.metrics.length);
  }, [module, side, playerId]);
  if (!module) return <div className="empty-inline">{L('这场结果没有能力模块。', 'This result has no ability module.', lang)}</div>;
  if (!groups.length) return <div className="empty-inline">{serverText(module.details?.side_support?.reason) || t('analysis.unknownSide')}</div>;
  return <div className="ability-stack">
    {groups.map((group: Obj) => <details className="ability-group" key={group.id}>
      <summary>
        <span className="ability-group-title"><b>{lang === 'zh' ? group.title_zh : group.title_en}</b><small>{group.metrics.length} {L('项', 'metrics', lang)}</small></span>
        <span className="ability-group-preview">{group.metrics.slice(0, 2).map((m: Metric) => {
          const v = metricValue(m, lang);
          return <span key={m.metric_id}><i>{metricTitle(m, lang)}</i><strong>{v.text}{v.suffix}</strong></span>;
        })}</span>
        <span className="ability-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div className="ability-body">
        <div className="ability-grid">{group.metrics.map((m: Metric) => {
          const peers = (module.metrics || []).filter((p: Metric) => p.metric_id === m.metric_id && (team === null ? !p.scope.team : p.scope.team === team) && p.scope.player_id !== m.scope.player_id).map((p: Metric) => p.value).filter((v: any) => typeof v === 'number');
          return <MetricStat key={m.metric_id + JSON.stringify(m.scope)} metric={m} lang={lang} peers={peers} onEvidence={onEvidence ? () => onEvidence(m) : undefined} />;
        })}</div>
      </div>
    </details>)}
  </div>;
}

export function Awards({module, players, lang, side, onSelect}: {module?: Obj; players: Obj[]; lang: Lang; side: Side; onSelect?: (id: string) => void}) {
  const {t} = useI18n();
  const awards = module?.details?.awards_by_side?.[side] ?? (side === 'both' ? module?.details?.awards : undefined);
  const name = (id: string) => players.find(p => p.player_id === id)?.name || id;
  if (!awards) return <div className="empty-inline">{L('没有足够完整输入，暂不评选。', 'Not enough complete inputs to rank.', lang)}</div>;
  const item = (entry: Obj, kind: 'mvp'|'liability') => <button type="button" className="award-person" onClick={() => onSelect?.(entry.player_id)}>
    <span className={'award-mark ' + kind}>{kind === 'mvp' ? 'MVP' : (lang === 'zh' ? '背锅' : 'LIABILITY')}</span>
    <strong>{name(entry.player_id)}</strong>
    <small>Rating {entry.rating?.toFixed(2)} · Swing {entry.swing > 0 ? '+' : ''}{entry.swing?.toFixed(2)}</small>
  </button>;
  return <div className="awards-panel">
    <p className="awards-rule">{t('analysis.awardRule')}</p>
    <div className="awards-grid">
      <div><h4>{t('analysis.mvp')}</h4>{awards.mvp?.length ? awards.mvp.map((e: Obj) => <React.Fragment key={e.player_id}>{item(e, 'mvp')}</React.Fragment>) : <p>{t('analysis.notEnough')}</p>}</div>
      <div><h4>{t('analysis.liability')}</h4>{awards.liability?.length ? awards.liability.map((e: Obj) => <React.Fragment key={e.player_id}>{item(e, 'liability')}</React.Fragment>) : <p>{t('analysis.notEnough')}</p>}</div>
    </div>
    {awards.excluded?.length ? <details className="awards-excluded"><summary>{t('analysis.excluded')} ({awards.excluded.length})</summary>{awards.excluded.map((e: Obj) => <p key={e.player_id}>{name(e.player_id)} · {e.missing?.join(', ')} · {lang === 'en' ? 'Missing complete Rating or Swing inputs; excluded from ranking.' : e.reason}</p>)}</details> : null}
    <p className="awards-note">{side === 'both' ? t('analysis.bothSidesNote') : L('仅使用所选阵营的 Rating 与 Swing 评选。', 'Awards use Rating and Swing on the selected side.', lang)}</p>
  </div>;
}

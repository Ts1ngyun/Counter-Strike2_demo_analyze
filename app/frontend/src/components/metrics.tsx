import React from 'react';
import type {Metric, Obj} from '../app/format';
import type {Lang} from '../i18n';
import {L} from '../i18n';
import {assessValue} from '../ui/metricAssessment';
import {METRICS} from '../explain/dictionary';
import {METRICS_EN} from '../explain/dictionary.en';

const EN_NAMES: Record<string, string> = {
  kills: 'Kills', deaths: 'Deaths', assists: 'Assists', flash_assists: 'Flash assists', kd: 'K/D', kpr: 'KPR', dpr: 'DPR',
  hs_kills: 'Headshot kills', hs_kill_pct: 'Headshot %', adr_raw: 'ADR (raw)', adr_effective: 'ADR (effective)',
  participated_rounds: 'Participated rounds', survival_rate: 'Survival rate', kast_local: 'KAST', opening_kills: 'Opening kills',
  opening_deaths: 'Opening deaths', opening_difference: 'Opening diff', multi_kill_rate: 'Multi-kill round share',
  multikill_2k: '2K rounds', multikill_3k: '3K rounds', multikill_4k: '4K rounds', multikill_5k_plus: '5K+ rounds',
  round_swing: 'Round Swing', grenade_damage_raw: 'Utility raw damage', raw_damage: 'Raw damage',
  kill_pitch_span_p50: 'Kill-window pitch span', kill_pitch_range_p50: 'Kill-window pitch range', eligible_kill_windows: 'Eligible kill windows',
  death_pitch_span_p50: 'Death-window pitch span', death_pitch_range_p50: 'Death-window pitch range', death_windows: 'Death windows',
  nonkill_pitch_span_p50: 'No-kill pitch span', nonkill_pitch_range_p50: 'No-kill pitch range', nonkill_windows: 'No-kill windows',
  shot_stationary_ready_rate: 'Stationary-ready rate', movement_to_first_shot_ready_rate: 'Ready on first shot after movement',
  reverse_input_evidence: 'Reverse-input evidence', view_pitch_delta_p50: 'Median view pitch change', descriptive_sequences: 'Described sequences',
  compensation_residual_rms: 'Compensation residual', actual_impact_dispersion: 'Impact dispersion',
  flash_detonations: 'Flash detonations', flash_assists_recorded: 'Recorded flash assists', enemy_blind_records: 'Enemy blind records',
  teammate_blind_records: 'Teammate blind records', self_blind_records: 'Self blind records', enemy_affected_flashes: 'Flashes affecting enemies',
  review_clips: 'Review clips', death_clips: 'Death clips', flagged_clips: 'Flagged clips',
  teammate_flash_effects: 'Teammate flash effects', teammates_flashed: 'Teammates flashed', teammate_blind_seconds: 'Teammate blind seconds',
  teammate_flash_incidents: 'Flash incidents',
  kills_per_round: 'Kills per round', kills_per_win_round: 'Kills per won round', damage_diff_per_round: 'Damage difference per round',
  rounds_with_kill_share: 'Rounds with a kill', multi_kill_round_share: 'Multi-kill round share', tradeable_deaths_per_round: 'Tradeable deaths per round',
  deaths_traded_share: 'Deaths traded', opening_deaths_traded_share: 'Opening deaths traded', trade_opportunities_per_round: 'Trade opportunities per round',
  trade_kills_per_round: 'Trade kills per round', assisted_kills_per_round: 'Assisted kills per round', opening_attempt_share: 'Opening attempt share',
  opening_kill_share: 'Opening kill share', first_contact_time_median: 'Median first-contact time', first_contact_order_p50: 'Median first-contact order',
  time_alive_per_round: 'Time alive per round', alive_post_plant_share: 'Alive at plant', last_alive_share: 'Last alive share',
  clutch_attempts_per_round: 'Clutch attempts per round', clutch_win_share: 'Clutch win share', sniper_round_share: 'Sniper round share',
  sniper_kills_per_round: 'Sniper kills per round', awp_round_share: 'AWP round share', awp_kills_per_round: 'AWP kills per round',
  smokes_per_round: 'Smokes per round', flashbangs_per_round: 'Flashbangs per round', molotovs_per_round: 'Molotovs per round',
  he_per_round: 'HE grenades per round', utility_damage_per_round: 'Utility damage per round', rating_estimate: 'Rating 2.0 estimate',
};

const POSITIVE = new Set(['kills','assists','flash_assists','hs_kills','hs_kill_pct','adr_raw','adr_effective','kpr','kd','kast_local','survival_rate','opening_kills','opening_difference','multi_kill_rate','multikill_2k','multikill_3k','multikill_4k','multikill_5k_plus','kills_per_round','kills_per_win_round','damage_diff_per_round','rounds_with_kill_share','multi_kill_round_share','deaths_traded_share','opening_deaths_traded_share','trade_kills_per_round','assisted_kills_per_round','opening_kill_share','time_alive_per_round','alive_post_plant_share','last_alive_share','clutch_win_share','sniper_kills_per_round','awp_kills_per_round','rating_estimate','flash_detonations','flash_assists_recorded','enemy_affected_flashes','review_clips','descriptive_sequences']);
const NEGATIVE = new Set(['dpr','deaths','tradeable_deaths_per_round','clutch_attempts_per_round','time_alive_per_round_negative']);

const UI_TITLES: Record<string, [string, string]> = {
  kills: ['击杀', 'Kills'], deaths: ['死亡', 'Deaths'], assists: ['助攻', 'Assists'],
  kd: ['K/D', 'K/D'], kpr: ['每回合击杀', 'Kills per round'], dpr: ['每回合死亡', 'Deaths per round'],
  adr_raw: ['每回合原始伤害', 'Raw damage per round'], adr_effective: ['每回合有效伤害', 'Effective damage per round'], kast_local: ['KAST', 'KAST'],
  hs_kill_pct: ['爆头率', 'Headshot rate'], opening_difference: ['首杀净差', 'Opening difference'],
  multi_kill_rate: ['多杀回合占比', 'Multi-kill round share'], survival_rate: ['存活回合占比', 'Survival share'],
};

export function metricTitle(metric: Pick<Metric, 'metric_id' | 'definition'> & {definition?: Obj}, lang: Lang, fallback = ''): string {
  const def = metric.definition || {};
  const ui = UI_TITLES[metric.metric_id];
  if (ui) return lang === 'zh' ? ui[0] : ui[1];
  if (lang === 'en') return def.title_en || EN_NAMES[metric.metric_id] || def.title || fallback || metric.metric_id;
  return def.title_zh || def.title || fallback || EN_NAMES[metric.metric_id] || metric.metric_id;
}

export function metricDefinition(metric: Metric, lang: Lang): string {
  const def: Obj = metric.definition || {};
  return (lang === 'en' ? (def.definition_en || def.definition) : (def.definition_zh || def.definition)) || '';
}

export function metricUnit(metric: Pick<Metric, 'metric_id' | 'unit'>, lang: Lang): string {
  if (metric.unit === 'ratio' && metric.metric_id !== 'kd') return '%';
  if (metric.unit === 'pp/round') return 'pp';
  if (metric.unit === 'per_round') return lang === 'zh' ? ' / 回合' : '/round';
  if (metric.unit === 'hp/round') return lang === 'zh' ? ' 伤害 / 回合' : ' dmg/round';
  if (metric.unit === 'seconds' || metric.unit === 'second') return lang === 'zh' ? ' 秒' : ' s';
  if (metric.unit === 'degrees') return '°';
  if (metric.unit === 'index' || metric.unit === 'ordinal' || metric.unit === 'kills/death') return '';
  if (metric.metric_id === 'teammate_flash_incidents') return lang === 'zh' ? ' 颗' : '';
  if (metric.metric_id === 'teammates_flashed') return lang === 'zh' ? ' 人' : '';
  if (metric.unit === 'count') return lang === 'zh' ? ' 次' : '';
  return '';
}

export function metricValue(metric: Metric | null | undefined, lang: Lang, digits?: number): {text: string; suffix: string; unavailable: boolean; status: string} {
  if (!metric) return {text: lang === 'zh' ? '暂无数据' : 'No data', suffix: '', unavailable: true, status: 'missing'};
  const v = metric.value;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    let why = lang === 'zh' ? '样本不足或未知' : 'not enough data';
    if (metric.denominator === 0) why = lang === 'zh' ? '无可用分母' : 'No eligible denominator';
    return {text: '—', suffix: '', unavailable: true, status: why};
  }
  const ratio = metric.unit === 'ratio' && metric.metric_id !== 'kd';
  const d = digits ?? (ratio ? 1 : metric.unit === 'per_round' || metric.unit === 'hp/round' || metric.unit === 'pp/round' || metric.unit === 'index' || metric.unit === 'kills/death' || metric.unit === 'second' ? 2 : 0);
  const text = ratio ? (v * 100).toFixed(d) : v.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
  return {text, suffix: metricUnit(metric, lang), unavailable: false, status: ''};
}

export function compareTone(id: string, value: number | null, peers: number[], quality?: string, denominator?: number | null): 'good' | 'poor' | 'neutral' {
  if (typeof value !== 'number' || !Number.isFinite(value) || quality === 'unknown' || denominator === 0) return 'neutral';
  if (!POSITIVE.has(id) && !NEGATIVE.has(id)) return 'neutral';
  const vals = peers.filter(x => typeof x === 'number' && Number.isFinite(x)).sort((a,b)=>a-b);
  if (vals.length < 4) return 'neutral';
  const median = vals[Math.floor(vals.length / 2)];
  if (Math.abs(median) < 1e-9) return 'neutral';
  const diff = (value - median) / Math.abs(median);
  if (Math.abs(diff) < 0.08) return 'neutral';
  if (POSITIVE.has(id)) return diff > 0 ? 'good' : 'poor';
  if (NEGATIVE.has(id)) return diff < 0 ? 'good' : 'poor';
  return 'neutral';
}

export function Quality({metric, lang}: {metric: Metric; lang: Lang}) {
  const q = metric.quality;
  const label = q === 'observed' ? L('观测', 'Observed', lang) : q === 'estimated' ? L('估计', 'Estimate', lang) : q === 'unknown' ? L('未知', 'Unknown', lang) : L('计算', 'Derived', lang);
  return <span className={'quality-tag ' + q}>{label}</span>;
}

export function positionMetricDetail(details: HTMLDetailsElement) {
  const body = details.querySelector<HTMLElement>('.metric-detail-body');
  const trigger = details.querySelector('summary');
  if (!details.open || !body || !trigger) return;
  const margin = 12;
  const box = trigger.getBoundingClientRect();
  body.style.visibility = box.bottom < 0 || box.top > innerHeight ? 'hidden' : '';
  const width = Math.min(320, innerWidth - 2 * margin);
  body.style.width = width + 'px';
  const height = body.getBoundingClientRect().height;
  const left = Math.max(margin, Math.min(box.left, innerWidth - margin - width));
  const below = box.bottom + 6;
  const top = below + height <= innerHeight - margin ? below
    : Math.max(margin, Math.min(box.top - height - 6, innerHeight - margin - height));
  const parent = body.offsetParent?.getBoundingClientRect();
  body.style.left = left - (parent?.left || 0) + 'px';
  body.style.top = top - (parent?.top || 0) + 'px';
}

export function MetricStat({metric, lang, peers = [], onEvidence, compact = false}: {
  metric: Metric; lang: Lang; peers?: number[]; onEvidence?: () => void; compact?: boolean;
}) {
  const val = metricValue(metric, lang);
  const assessment = assessValue(metric.metric_id, metric.value, peers, 'match',
    metric.evaluated_count ?? metric.eligible_count ?? 0, metric.quality, metric.coverage);
  const def: Obj = metric.definition || {};
  const plain = lang === 'zh' ? METRICS[metric.metric_id] : METRICS_EN[metric.metric_id];
  const damageCoverage = metric.metric_id === 'adr_effective' && Number.isInteger(metric.evaluated_count) && Number.isInteger(metric.eligible_count)
    ? L(`已核实 ${metric.evaluated_count} / ${metric.eligible_count} 次伤害`, `${metric.evaluated_count} of ${metric.eligible_count} damage events verified`, lang) : '';
  const n = metric.numerator, d = metric.denominator;
  const detailRows: [string, string][] = [];
  if (metric.metric_id === 'kast_local') {
    const seconds = metric.parameter_snapshot?.trade_seconds;
    detailRows.push([L('本次补枪时限', 'Trade window for this analysis', lang), typeof seconds === 'number' && seconds >= 0 && seconds <= 15
      ? seconds + L(' 秒', ' s', lang) : L('未记录', 'Not recorded', lang)]);
  }
  const formula = lang === 'en' ? def.formula_en : def.formula;
  if (formula) detailRows.push([L('公式', 'Formula', lang), String(formula)]);
  if (n !== null && n !== undefined && d !== null && d !== undefined) detailRows.push([L('分子 / 分母', 'Numerator / denominator', lang), `${n} / ${d}`]);
  if (metric.coverage !== null && metric.coverage !== undefined) detailRows.push([L('覆盖', 'Coverage', lang), `${Math.round(metric.coverage * 100)}%`]);
  const algorithm = (metric as any).algorithm_version || def.algorithm_version;
  if (algorithm) detailRows.push([L('算法版本', 'Algorithm', lang), String(algorithm)]);
  if (def.field_dependencies?.length) detailRows.push([L('字段', 'Fields', lang), def.field_dependencies.join(', ')]);
  if (lang === 'zh' && def.limitations) detailRows.push([L('限制', 'Limits', lang), String(def.limitations)]);
  return (
    <article className={'metric-stat' + (compact ? ' compact' : '') + (val.unavailable ? ' unavailable' : '')} title={lang === 'zh' ? assessment.label : undefined}>
      <div className="metric-stat-head">
        <div className="metric-stat-name">
          <h4>{metricTitle(metric, lang)}</h4>
          <details className="metric-detail" onToggle={e => {const details=e.currentTarget; if (details.open) requestAnimationFrame(()=>positionMetricDetail(details));}} onKeyDown={e => { if (e.key === 'Escape') { const details = e.currentTarget as HTMLDetailsElement; details.open = false; details.querySelector<HTMLElement>('summary')?.focus(); e.preventDefault(); } }}>
            <summary aria-label={L('指标定义、分母与限制', 'Metric definition, denominator and limits', lang)} title={L('查看定义与口径', 'Definition and basis', lang)}>?</summary>
            <div className="metric-detail-body">
              {plain ? <><p>{plain.oneLine}</p>{plain.example && <p><b>{L('例子：', 'Example: ', lang)}</b>{plain.example}</p>}{plain.cannot && <p><b>{L('不能说明：', 'Does not show: ', lang)}</b>{plain.cannot}</p>}</> : <p>{String(lang === 'en' ? (def.definition_en || 'No English definition is stored for this legacy metric; its fields and denominator are listed below.') : (def.definition_zh || def.definition || '该旧指标没有存储定义。'))}</p>}
              {detailRows.length > 0 && <dl>{detailRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
              {onEvidence && (metric.damage_sample || metric.evidence_refs?.length) ? <button type="button" className="link" onClick={onEvidence}>{L('在回放中查看证据', 'Open evidence in replay', lang)} →</button> : null}
            </div>
          </details>
        </div>
        {metric.quality === 'estimated' && <span className="quality-tag estimated">{L('估算', 'Estimate', lang)}</span>}
        {metric.quality === 'unknown' && <span className="quality-tag unknown">{L('未知', 'Unknown', lang)}</span>}
      </div>
      <div className={'metric-stat-value metric-' + assessment.tone} title={val.unavailable ? val.status : undefined}>
        <strong>{val.text}</strong>{val.suffix && <em>{val.suffix}</em>}
      </div>
      {damageCoverage ? <small className="metric-sample-note">{damageCoverage}</small> : val.unavailable ? <small className="metric-sample-note">{val.status}</small> :
        metric.unknown_count > 0 && <small className="metric-sample-note">
          {L(`未判定 ${metric.unknown_count} / ${metric.eligible_count}`, `${metric.unknown_count} of ${metric.eligible_count} undetermined`, lang)}
        </small>}
    </article>
  );
}

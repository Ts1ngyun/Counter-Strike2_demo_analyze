import React, {useMemo} from 'react';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';
import {paramName} from '../explain/MetricExplain';

export type TrendChoice = {metric: string; key?: string; variant?: string};

const scopes: Record<string, [string, string]> = {
  self_pose: ['自身姿态', 'Player pose'], target_pose: ['对手姿态', 'Target pose'],
  distance_bucket: ['距离', 'Distance'], grounded: ['着地', 'Grounded'],
};
const values: Record<string, [string, string]> = {
  all: ['全部武器', 'All weapons'], exclude_run_and_gun: ['排除跑打武器', 'Exclude run-and-gun weapons'],
  kill_window: ['击杀窗口', 'Kill window'], death_window: ['死亡窗口', 'Death window'],
  engagement_window: ['交战窗口', 'Engagement window'], experimental_geometry: ['实验性几何筛选', 'Experimental geometry'],
  站立: ['站立', 'Standing'], 蹲伏: ['蹲伏', 'Crouching'], 过渡: ['过渡', 'Transition'],
  true: ['是', 'Yes'], false: ['否', 'No'],
};

function scopeEntries(metric: Obj) {
  return Object.entries(metric.scope || {}).filter(([key]) => key !== 'team' && key !== 'player_id').sort(([a], [b]) => a.localeCompare(b));
}

function variantId(metric: Obj) {
  return JSON.stringify([scopeEntries(metric), metric.algorithm_version, Object.entries(metric.parameter_snapshot || {}).sort(([a], [b]) => a.localeCompare(b))]);
}

function variantLabels(metrics: Obj[], lang: Lang): string[] {
  const keys = Array.from(new Set(metrics.flatMap(m => Object.keys(m.parameter_snapshot || {}))));
  const changed = keys.filter(key => new Set(metrics.map(m => JSON.stringify(m.parameter_snapshot?.[key]))).size > 1);
  const versions = new Set(metrics.map(m => m.algorithm_version));
  const labels = metrics.map(m => {
    const parts = scopeEntries(m).map(([key, raw]) => {
      const v = String(raw);
      const label = values[v] ? L(...values[v], lang) : v;
      return scopes[key] ? L(...scopes[key], lang) + ' ' + label : label;
    });
    for (const key of changed) parts.push((paramName(key) || key) + ' ' + (m.parameter_snapshot?.[key] ?? '—'));
    if (versions.size > 1) parts.push('v' + (m.algorithm_version || '?'));
    return parts.join(' · ') || L('全部样本', 'All samples', lang);
  });
  return labels.map((label, index) => labels.indexOf(label) === labels.lastIndexOf(label) ? label : label + ' · ' + metrics[index].key.slice(0, 8));
}

function display(value: number, unit: string, lang: Lang) {
  if (unit === 'ratio') return (value * 100).toFixed(1) + '%';
  return value.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {maximumFractionDigits: 2});
}

export function ArchiveTrend({metrics, matches, choice, onChoice, lang, onOpen}: {
  metrics: Obj[]; matches: Obj[]; choice: TrendChoice; onChoice: (choice: TrendChoice) => void;
  lang: Lang; onOpen: (point: Obj, module: string) => void;
}) {
  const groups = useMemo(() => {
    const grouped = new Map<string, Obj[]>();
    for (const m of metrics) {
      if (m.scope?.round_id || m.scope?.weapon) continue;
      const id = m.module_id + ':' + m.metric_id;
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id)!.push(m);
    }
    return grouped;
  }, [metrics]);
  const group = groups.has(choice.metric) ? choice.metric : (groups.has('basic_stats:kpr') ? 'basic_stats:kpr' : groups.keys().next().value || '');
  const variants = groups.get(group) || [];
  const series = variants.find(m => m.key === choice.key) || variants.find(m => variantId(m) === choice.variant) || variants[0];
  const labels = variantLabels(variants, lang);
  const byMatch = new Map<string, Obj>((series?.points || []).map((p: Obj) => [p.id, p]));
  const points = matches.map(m => byMatch.get(m.id) || {...m, value: null});
  const known = points.filter(p => Number.isFinite(p.value)).length;
  const open = (point: Obj) => { if (point.job_id) onOpen(point, series.module_id); };
  return <section className="record-trends">
    <div className="section-head"><div><h3>{L('变化趋势', 'Trend', lang)}</h3>
      <p role="status">{L(`所选 ${points.length} 场，${known} 场有同口径数值。`, `${known} of ${points.length} selected matches have a comparable value.`, lang)}</p></div>
      {groups.size > 0 && <div className="trend-fields"><label className="compact-field"><span>{L('趋势指标', 'Trend metric', lang)}</span>
        <select value={group} onChange={e => onChoice({metric: e.target.value})}>{Array.from(groups, ([id, [m]]) =>
          <option key={id} value={id}>{(lang === 'zh' ? m.title : m.title_en) || m.metric_id}</option>)}</select></label>
        {variants.length > 1 && <label className="compact-field"><span>{L('比较口径', 'Comparison scope', lang)}</span><select value={series.key} onChange={e => {
          const next = variants.find(m => m.key === e.target.value);
          if (next) onChoice({metric: group, key: next.key, variant: variantId(next)});
        }}>{variants.map((m, i) => <option key={m.key} value={m.key}>{labels[i]}</option>)}</select></label>}
      </div>}
    </div>
    {known > 0 && <TrendChart points={points} unit={series.unit} lang={lang} onOpen={open}/>}
    {points.length > 0 && <details className="trend-values"><summary>{L('查看逐场数值', 'View match values', lang)}</summary>
      <ol>{points.map(p => <li key={p.id}><span>{p.map_name}</span>{Number.isFinite(p.value) && p.job_id ?
        <button type="button" className="link" onClick={() => open(p)}>{display(p.value, series.unit, lang)} ↗</button> :
        <span className="muted">{Number.isFinite(p.value) ? display(p.value, series.unit, lang) + ' · ' + L('来源任务未知', 'Source job unknown', lang) : L('缺少同口径数值', 'No comparable value', lang)}</span>}</li>)}</ol>
    </details>}
  </section>;
}

function TrendChart({points, unit, lang, onOpen}: {points: Obj[]; unit: string; lang: Lang; onOpen: (p: Obj) => void}) {
  const values = points.map(p => p.value).filter(Number.isFinite);
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (i: number) => points.length === 1 ? 348 : 52 + i / (points.length - 1) * 600;
  const y = (v: number) => hi === lo ? 95 : 150 - (v - lo) / (hi - lo) * 110;
  return <svg className="record-chart" viewBox="0 0 680 190" role="group" aria-label={L('按保存时间排列的趋势', 'Trend by save time', lang)}>
    <path d="M52 20V150H652" fill="none" stroke="var(--chart-grid)" />
    {points.map((p, i) => <g key={p.id}>
      {Number.isFinite(p.value) && <>
        {i > 0 && Number.isFinite(points[i-1].value) && <line x1={x(i-1)} y1={y(points[i-1].value)} x2={x(i)} y2={y(p.value)} stroke="var(--chart-1)" strokeWidth="1.5"/>}
        <circle role={p.job_id ? "button" : "img"} tabIndex={p.job_id ? 0 : undefined} aria-label={p.map_name + ' ' + display(p.value, unit, lang)} cx={x(i)} cy={y(p.value)} r="5" fill="var(--chart-1)"
          onClick={p.job_id ? () => onOpen(p) : undefined} onKeyDown={e => { if (p.job_id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(p); } }}>
          <title>{p.map_name} · {display(p.value, unit, lang)}</title></circle>
      </>}
      {(points.length <= 12 || i % Math.ceil(points.length / 12) === 0 || i === points.length - 1) &&
        <text x={x(i)} y="174" textAnchor="middle" fontSize="11" fill="var(--muted)">{i+1}</text>}
    </g>)}
    {(lo === hi ? [lo] : [lo, hi]).map(v => <text key={v} x="2" y={y(v)+4} fontSize="10" fill="var(--muted)">{display(v, unit, lang)}</text>)}
  </svg>;
}

import React from 'react';
import {useI18n, L} from '../i18n';
import {paramName} from '../explain/MetricExplain';
import {SideSwitch, type Side} from './analysis';

type Counts = {
  value: number | null; numerator: number | null; evaluated_count: number | null;
  eligible_count: number | null; unknown_count: number | null; excluded_count: number | null;
  algorithm_version?: string; parameter_snapshot?: Record<string, number>;
  parser?: {name: string; version: string};
};
type Revision = {revision: number; sides: Partial<Record<Side, Counts>>};

export default function ShootingRevision({history, side, onSide}: {
  history: Revision[]; side: Side; onSide: (side: Side) => void;
}) {
  const {lang} = useI18n();
  const current = history.at(-1)?.sides[side];
  const previous = history.at(-2)?.sides[side];
  const params = current?.parameter_snapshot;
  const prior = previous?.parameter_snapshot;
  const changed = params && prior ? Object.keys(params).filter(k => k in prior && params[k] !== prior[k]) : [];
  const rate = (row: Counts) => row.value == null ? L('无法判定', 'Undetermined', lang) : (100 * row.value).toFixed(1) + '%';
  return <section className="shooting-revision">
    <h4>{L('开枪低速达标率', 'Low-speed shot rate', lang)}</h4>
    <SideSwitch side={side} onChange={onSide} lang={lang}/>
    {history.map(row => {
      const sample = row.sides[side];
      return <p key={row.revision}><b>#{row.revision} · {sample ? rate(sample) : L('未保存此范围', 'Scope unavailable', lang)}</b>
        {sample && <>　{L(`达标 ${sample.numerator ?? '—'} / 可判定 ${sample.evaluated_count ?? '—'} 枪，共 ${sample.eligible_count ?? '—'} 枪，未知 ${sample.unknown_count ?? '—'}，另排除 ${sample.excluded_count ?? '—'}。`,
          `${sample.numerator ?? '—'} qualifying / ${sample.evaluated_count ?? '—'} measurable shots, ${sample.eligible_count ?? '—'} eligible, ${sample.unknown_count ?? '—'} unknown, ${sample.excluded_count ?? '—'} excluded.`, lang)}</>}
      </p>;
    })}
    {changed.map(key => <p key={key}>{paramName(key) || key}　{prior![key]} → {params![key]}</p>)}
    <details><summary>{L('统计范围与方法', 'Scope and method', lang)}</summary>
      <p>{L('所选玩家、整场、全部已登记枪械。相邻采样用于估算开枪地速，地速达标不保证命中。', 'Selected player, full match, all registered firearms. Adjacent samples estimate movement speed at the shot.', lang)}</p>
      {history.map(row => {
        const sample = row.sides[side];
        if (!sample) return null;
        return <div key={row.revision}><b>#{row.revision} · {sample.parser?.name || L('解析器未知', 'Parser unknown', lang)} {sample.parser?.version} · {L('算法','Algorithm',lang)} {sample.algorithm_version || '—'}</b>
          <dl>{Object.entries(sample.parameter_snapshot || {}).map(([key,value]) =>
            <div key={key}><dt>{paramName(key) || key}</dt><dd>{value}</dd></div>)}</dl>
        </div>;
      })}
    </details>
  </section>;
}

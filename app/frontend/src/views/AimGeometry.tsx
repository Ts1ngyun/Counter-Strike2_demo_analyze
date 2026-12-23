import React, {useState} from 'react';
import type {Metric} from '../app/format';
import {L, useI18n} from '../i18n';
import {sideNum, type Side} from '../components/analysis';

const poses: Record<string, string> = {'站立': 'standing', '过渡': 'transitioning', '蹲伏': 'crouching'};
const distances = ['<250','250–500','500–1000','1000–2000','≥2000'];

export default function AimGeometry({metrics, player, side, onReplay}: {
  metrics: Metric[]; player: string; side: Side;
  onReplay: (sample: NonNullable<Metric['quantile_sample']>) => void;
}) {
  const {lang} = useI18n();
  const t = (zh: string, en: string) => L(zh, en, lang);
  const [chosen, setChosen] = useState('');
  const team = sideNum(side);
  const retained = metrics.filter(m => m.scope.player_id === player && (m.scope.team ?? null) === team
    && m.scope.analysis_mode === 'experimental_geometry');
  const coverage = retained.find(m => m.metric_id === 'head_in_band_time' && !m.scope.self_pose && !m.scope.distance_bucket);
  const options = retained.filter(m => m.metric_id === 'head_abs_error_p50');
  const key = (m: Metric) => JSON.stringify([m.scope.distance_bucket, m.scope.self_pose, m.scope.target_pose]);
  const order = (m: Metric) => m.scope.distance_bucket ? 1 + distances.indexOf(m.scope.distance_bucket) : m.scope.self_pose ? 10 : 0;
  options.sort((a,b) => order(a) - order(b));
  const median = options.find(m => key(m) === chosen) || options[0];
  const high = median && retained.find(m => m.metric_id === 'head_abs_error_p90' && key(m) === key(median));
  const label = (m: Metric) => {
    if (m.scope.distance_bucket) return t('水平距离 ', 'Horizontal distance ') + m.scope.distance_bucket + ' u';
    if (m.scope.self_pose) return t('自己' + m.scope.self_pose + ' / 对手' + m.scope.target_pose,
      'Player ' + (poses[m.scope.self_pose] || m.scope.self_pose) + ' / target ' + (poses[m.scope.target_pose] || m.scope.target_pose));
    return t('全部可判定区间', 'All assessed intervals');
  };
  const hasCoverage = coverage && Number.isFinite(coverage.eligible_count) && Number.isFinite(coverage.denominator);
  return <details className="fun-block aim-geometry">
    <summary>{t('实验性头部高度角估计', 'Experimental head-angle estimate')} · {hasCoverage ?
      t(`候选窗口共 ${coverage.eligible_count.toFixed(2)} 秒，可判定 ${coverage.denominator!.toFixed(2)} 秒，未知 ${coverage.unknown_count.toFixed(2)} 秒`,
        `${coverage.eligible_count.toFixed(2)} s in candidate windows, ${coverage.denominator!.toFixed(2)} s assessed, ${coverage.unknown_count.toFixed(2)} s unknown`) :
      t('缺少可核对的时长', 'Sample duration unavailable')}</summary>
    <p>{t('比较开火前视角与候选对手估计头位的垂直角差。可见性和骨骼头位未知。窗口重叠时各自计时。', 'Compares pre-fire aim with an estimated enemy head elevation. Visibility and skeletal head positions are unknown. Overlapping windows count separately.')}</p>
    {side !== 'both' && options.length > 0 && options.every(m => !m.scope.self_pose && !m.scope.distance_bucket) &&
      <p>{t('本次结果只在“双方”保存了姿态和距离明细。','This report stores pose and distance breakdowns under Both.')}</p>}
    {median ? <>
      {options.length > 1 && <label className="compact-field"><span>{t('姿态或距离范围', 'Pose or distance range')}</span><select value={key(median)} onChange={e => setChosen(e.target.value)}>{options.map(m => <option key={key(m)} value={key(m)}>{label(m)}</option>)}</select></label>}
      <p>{t(`所选范围含 ${median.evaluated_count} 个可判定区间。按区间时长加权，P50 和 P90 分别涵盖至少 50% 和 90% 的可判定时间。`,
        `This scope has ${median.evaluated_count} assessed intervals. The absolute angle was at or below P50 for 50% of observed time and P90 for 90%.`)}</p>
      <div className="aim-quantiles">{[median,high].map((m,i) => <div key={i}><span>{i ? 'P90' : 'P50'}</span>
        <strong>{typeof m?.value === 'number' ? m.value.toFixed(2) + '°' : t('未知', 'Unknown')}</strong>
        {m?.quantile_sample && <button className="link" type="button" onClick={() => onReplay(m.quantile_sample!)}>{t('回看该数值', 'Replay interval')} ↗</button>}
      </div>)}</div>
    </> : <p>{t('这个范围没有可展示的分位数。','No percentiles are available in this scope.')}</p>}
  </details>;
}

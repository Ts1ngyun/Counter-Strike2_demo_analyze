import React, {useEffect, useState} from 'react';
import {api} from '../app/api';
import {metricDisplay, type Metric, type Obj, type Result} from '../app/format';
import {roundCode, SideSwitch, sideNum, type Side} from '../components/analysis';
import {useI18n} from '../i18n';
import './rating-lab.css';

const RatingValidation = React.lazy(()=>import('./RatingValidation'));

const dimensions = [
  ['击杀', 'Kills per round', 'kpr', 'lab_kill_rating'],
  ['伤害', 'Raw ADR', 'adr_raw', 'lab_damage_rating'],
  ['存活', 'Survival', 'survival_rate', 'lab_survival_rating'],
  ['KAST', 'KAST', 'kast_local', 'lab_kast_rating'],
  ['多杀', 'Multi-kill rounds', 'multi_kill_rate', 'lab_multi_kill_rating'],
  ['Round Swing', 'Round Swing', 'round_swing', 'lab_swing_rating'],
] as const;

type ModelMetric = Metric & {
  inputs?: Record<string,number>;
  contributions?: Record<string,number>;
  intercept?: number;
  model_version?: string; reference_mean?: number; reference_sd?: number; reference_players?: number};
const value = (m?: Metric) => {
  const d = metricDisplay(m);
  return d.unavailable ? '—' : d.text + d.suffix;
};

function SwingEvents({job, player, side, rounds, onReplay}: {
  job:string; player:string; side:Side; rounds:Obj[]; onReplay:(row:Obj)=>void;
}) {
  const {lang} = useI18n();
  const [page,setPage] = useState(0);
  const [retry,setRetry] = useState(0);
  const [data,setData] = useState<{total:number; rows:Obj[]} | null>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const q = new URLSearchParams({player,side,kind:'round_swing',limit:'8',offset:String(page * 8)});
    setData(null); setError('');
    api('/jobs/'+encodeURIComponent(job)+'/evidence/basic_stats?'+q,{signal:controller.signal})
      .then(d => { if (!controller.signal.aborted) setData(d); })
      .catch(e => { if (!controller.signal.aborted) setError(String(e.message || e)); });
    return () => controller.abort();
  }, [job,player,side,page,retry]);
  if (error) return <p role="alert">{error} <button onClick={() => setRetry(r => r + 1)}>{lang === 'zh' ? '重试' : 'Retry'}</button></p>;
  if (!data) return <p role="status">{lang === 'zh' ? '正在读取事件…' : 'Loading events…'}</p>;
  if (!data.total) return <p>{lang === 'zh' ? '此范围没有已归因的击杀或死亡。' : 'No attributed kills or deaths in this scope.'}</p>;
  const probability = (n:unknown) => typeof n === 'number' && Number.isFinite(n) ? (n*100).toFixed(1)+'%' : '—';
  return <div className="lab-events"><small>{lang === 'zh' ? '击杀方胜率变化 · 该玩家贡献' : 'Killer-side win probability · player contribution'}</small>
    {data.rows.map(row => {
      const r = rounds.find(r => r.round_id === row.round_id);
      const points = row.values?.signed_percentage_points;
      return <button type="button" key={row.evidence_id} disabled={!Number.isInteger(row.tick) || !row.round_id} onClick={() => onReplay(row)}>
        <span>{r ? roundCode(r) : row.round_id} · tick {row.tick}</span>
        <span>{probability(row.values?.attacker_probability_before)} → {probability(row.values?.attacker_probability_after)}</span>
        <b>{typeof points === 'number' ? (points>0 ? '+' : '') + points.toFixed(2)+' pp' : '—'} ↗</b>
      </button>;
    })}
    <div className="lab-pager"><button disabled={page===0} onClick={()=>setPage(page-1)}>{lang==='zh'?'上一页':'Previous'}</button>
      <span>{page+1} / {Math.ceil(data.total/8)}</span>
      <button disabled={(page+1)*8>=data.total} onClick={()=>setPage(page+1)}>{lang==='zh'?'下一页':'Next'}</button></div>
  </div>;
}

function Estimate({score}: {score?:ModelMetric}) {
  const {lang}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  if (!score?.inputs || !score.contributions) return <p role="status">{w(
    '此范围数据不足。需完整 5v5 开局装备、连续计分、至少五个参赛回合和 80% 的下包前 Swing 覆盖率。',
    'Requires complete 5v5 opening equipment, continuous scores, five rounds played and 80% pre-plant Swing coverage.')}</p>;
  const features = [
    ['kills','装备修正击杀','Adjusted kills'], ['damage','装备修正伤害','Adjusted damage'],
    ['survival','装备修正存活指数','Adjusted survival'], ['kast','本地 KAST','Local KAST'],
    ['multi','个人每局第二次起的击杀','Additional kills per round'], ['swing','下包前贡献 / pp','Pre-plant impact / pp'],
  ];
  return <div className="estimate-breakdown">
    <p>{w('用开局装备差修正对局表现，按伤害分配部分胜率变化。下表展示每一项为评分增加或减少了多少分。下方事件列出原始 Swing，未按伤害拆分。','Opening buys adjust performance. Damage contributors share pre-plant Swing. Each row shows its contribution to this estimate. Replay events show Swing before damage sharing.')}</p>
    <table className="lab-dimensions">
      <thead><tr><th>{w('维度','Dimension')}</th><th>{w('每局输入','Per round')}</th><th>{w('评分贡献','Contribution')}</th></tr></thead>
      <tbody>{features.map(([key,zh,en])=>{
        const term=score.contributions![key];
        return <tr key={key}><th scope="row">{w(zh,en)}</th>
          <td>{score.inputs![key].toFixed(3)}</td><td data-gain={term>0}>{term>0?'+':''}{term.toFixed(3)}</td></tr>;
      })}</tbody>
    </table>
    <p>{w('模型基准分','Model intercept')} {score.intercept?.toFixed(3)} · {w('可计算 Swing 的局数','Rounds with Swing')} {score.evaluated_count} / {score.eligible_count}</p>
    <details><summary>{w('模型依据与误差','Calibration and error')}</summary>
      <p>{w('本地估计使用 3 张职业地图的公开评分拟合。另两场整图的平均绝对误差为 Inferno 0.078、Nuke 0.075。T、CT 分侧误差较大。','Fitted to public scores on three pro maps. Whole-map MAE on two held-out matches was 0.078 on Inferno and 0.075 on Nuke. Side scores showed larger errors.')}</p>
      <p>{w('装备以冻结时间结束时为准。每位受害者每局最多计 100 点伤害。下包前的正向 Swing 按最后一击 60%、伤害占比 40% 分配。各项标准化后乘以拟合系数，加上基准分，最低为 0。','Equipment is measured at freeze end. Damage is capped at 100 per victim per round. Pre-plant gains are split 60% to the final hit and 40% by damage share. Standardized contributions are added to the intercept and the result is floored at zero.')}</p>
    </details>
  </div>;
}

export default function RatingLab({result, player, side, onPlayer, onSide, onReplay, onRerun}: {
  result:Result; player:string; side:Side; onPlayer:(id:string)=>void; onSide:(s:Side)=>void;
  onReplay:(row:Obj)=>void; onRerun:()=>void;
}) {
  const {lang} = useI18n();
  const w = (zh:string,en:string)=>lang==='zh'?zh:en;
  const [choice,setModel] = useState<string|null>(null);
  const [events,setEvents] = useState(false);
  const [validation,setValidation] = useState(false);
  const wanted = sideNum(side);
  const scoped = (module?:Obj):ModelMetric[] => (module?.metrics || []).filter((m:Metric) =>
    String(m.scope.player_id) === player && (m.scope.team ?? null) === wanted &&
    Object.keys(m.scope).every(k => ['player_id','team'].includes(k)));
  const basic = scoped(result.modules.basic_stats);
  const ability = scoped(result.modules.player_ability);
  const get = (id:string) => basic.find(m=>m.metric_id===id);
  const lab = get('lab_rating_3_raw');
  const recordedModel = (result.modules.basic_stats?.metrics as ModelMetric[] | undefined)?.find(m=>m.metric_id==='lab_rating_3_raw');
  const legacy = ability.find(m=>m.metric_id==='rating_estimate') || get('rating_estimate');
  const legacyModel = result.modules.player_ability?.details?.formulas?.rating;
  const estimate = get('rating_3_estimate');
  const available = result.modules.basic_stats?.metrics?.some((m:Metric)=>m.metric_id==='rating_3_estimate');
  const model = choice ?? (available ? 'estimate' : 'lab');
  const score = model==='estimate' ? estimate : model==='lab' ? lab : legacy;
  const isV1 = lab?.model_version==='lab-relative-v1';
  return <div className="rating-lab">
    <header><h2>Rating Lab</h2>
      <div className="lab-controls"><select aria-label={w('评分玩家','Rating player')} value={player} onChange={e=>onPlayer(e.target.value)}>
        {result.players.map(p=><option key={p.player_id} value={p.player_id}>{p.name || p.player_id}</option>)}
      </select><SideSwitch side={side} onChange={onSide} lang={lang}/></div>
    </header>
    <div className="lab-score">
      <label>{w('评分模型','Model')}<select value={model} onChange={e=>setModel(e.target.value)}>
        <option value="estimate">Rating 3.0 · {w('本地近似','local estimate')}</option>
        <option value="lab">Lab Rating 3 · {w('实验基线','research baseline')}</option><option value="legacy">Rating 2.0 · {w('社区估算','estimate')}</option>
      </select></label>
      <strong>{value(score)}</strong>
      <small>{model==='estimate' ? estimate?.model_version : model==='lab' ? lab?.model_version || recordedModel?.model_version || w('此报告未计算','Absent from this report') : legacyModel?.id || w('版本未记录','Version unavailable')}</small>
    </div>
    {model==='estimate' ? <Estimate score={estimate}/> : model==='lab' ? <>
      <p>{w('按所选阵营比较该场玩家的六项表现。下方可查独立装备修正实验的验证误差。','Six dimensions compare players within this match and side. The validation table below reports the separate equipment-adjustment experiment.')}</p>
      {recordedModel && !lab && <p>{w('该玩家在此阵营没有参与回合。','No participating rounds on this side for this player.')}</p>}
      {lab && lab.value == null && <p>{w('可计算维度','Available dimensions')} {lab.evaluated_count} / {lab.eligible_count}</p>}
      {!recordedModel && <button type="button" onClick={onRerun}>{w('重新分析以生成评分','Re-analyse for Lab scores')}</button>}
      <table className="lab-dimensions"><thead><tr>{[w('维度','Dimension'),w('原始值','Raw'),w('子评分','Index'),w('覆盖率','Coverage')].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{dimensions.map(([zh,en,raw,id])=>{
          const m=get(id), input=get(raw);
          return <tr key={id}><th scope="row">{w(zh,en)}</th><td>{value(input)}</td><td>{value(m)}</td>
            <td>{m?.coverage != null ? (100*m.coverage).toFixed(0)+'%' : '—'}</td></tr>;
        })}</tbody>
      </table>
      {isV1 && <details><summary>{w('查看公式与参照组','Formula and reference group')}</summary>
        <p>{w('子评分 = 1 + 0.2 ×（原始值 − 加权均值）/ 加权标准差。同场同侧按参与回合加权，零标准差对应 1。总分取六项均值。','Index = 1 + 0.2 × (raw − weighted mean) / weighted SD. Reference players in this match and side are weighted by rounds. Zero SD yields 1. The total averages all six indices.')}</p>
        <table className="lab-dimensions"><thead><tr>{[w('维度','Dimension'),w('均值','Mean'),w('标准差','SD'),w('人数','Players')].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
        {dimensions.map(([zh,en,raw,id])=>{const m=get(id), input=get(raw); return <tr key={id}><th>{w(zh,en)}</th>
          {[m?.reference_mean,m?.reference_sd].map((n,i)=><td key={i}>{typeof n==='number' && input ? value({...input,value:n}) : '—'}</td>)}<td>{m?.reference_players ?? '—'}</td></tr>})}
        </tbody></table></details>}
    </> : <><p>{w('使用本地 KAST、原始 ADR 与录像中的助攻记录。','Uses local KAST, raw ADR and recorded assists.')}</p>{legacyModel?.formula && <code className="lab-formula">{legacyModel.formula}</code>}</>}
    {result.modules.basic_stats && <details onToggle={e=>setEvents(e.currentTarget.open)}><summary>{w('下包前 Swing 事件与回放','Pre-plant Swing events and replay')}</summary>
      <p>{w('理论模型假设每次对枪五五开。选择事件可跳至对应回放时间步。','This baseline assigns a 50% chance to each side per duel. Select an event to replay its tick.')}</p>
      {events && <SwingEvents key={[result.job_id,player,side].join('/')} job={result.job_id} player={player} side={side} rounds={result.rounds} onReplay={onReplay}/>}</details>}
    <details open={validation} onToggle={e=>setValidation(e.currentTarget.open)}>
      <summary>{w('早期模型对照 · 4 张职业地图','Earlier models · 4 professional maps')}</summary>
      {validation && <React.Suspense fallback={<p role="status">{w('读取研究结果…','Loading study…')}</p>}><RatingValidation/></React.Suspense>}
    </details>
  </div>;
}

import frozen from '../../../../docs/v2/research/rating-study-frozen-v2.json';
import external from '../../../../docs/v2/research/rating-study-inferno-test.json';
import {useI18n} from '../i18n';

const modelNames = {
  rating2:['Rating 2 社区估算','Community Rating 2 estimate'],
  lab_relative:['Lab 同场相对指数','Lab within-match index'],
  ridge_raw:['基础岭回归','Base ridge'],
  ridge_equipment:['装备修正岭回归','Equipment-adjusted ridge'],
  ridge_preplant:['下包前 Swing 岭回归','Pre-plant Swing ridge'],
  ridge_equipment_preplant:['装备与下包前 Swing','Equipment and pre-plant Swing'],
} as const;

export default function RatingValidation() {
  const {lang}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const ids=Object.keys(modelNames) as (keyof typeof modelNames)[];
  return <div className="rating-validation">
    <p>{w('2 场职业图训练（20 人次），用较晚的 B8–Vitality Mirage（10 人次）选模型。冻结后，在另一赛事的 9z–PARIVISION Inferno（10 人次）核对公开整图分数。','Two professional maps (20 player-maps) for training. A later B8–Vitality Mirage (10) for model selection. After freezing, scores were checked on 9z–PARIVISION Inferno (10) from a separate event.')}</p>
    <table className="lab-dimensions"><thead><tr><th>{w('研究候选','Candidate')}</th><th>{w('开发 MAE','Dev MAE')}</th><th>{w('保留 MAE','Holdout MAE')}</th><th>Spearman ρ</th></tr></thead>
      <tbody>{ids.map(id=><tr key={id} data-selected={id===frozen.model.selected}><th>{modelNames[id][lang==='zh'?0:1]} {id===frozen.model.selected && '✓'}</th>
        <td>{frozen.model.validation[id].errors.all.mae.toFixed(3)}</td><td>{external.results[id].errors.all.mae.toFixed(3)}</td><td>{external.results[id].errors.all.spearman.toFixed(3)}</td></tr>)}</tbody></table>
    <p>{w('✓ 在开发场选定。MAE 是平均绝对误差，越低越好。保留场中，装备模型的误差高于 Rating 2 基线，单场不足以验证泛化。','✓ Selected on the development map. Lower mean absolute error is better. On the holdout, the equipment model had higher error than the Rating 2 baseline. One test map gives limited evidence about generalization.')}</p>
    <small>{frozen.model.version} · SHA-256 <code title={frozen.model_sha256}>{frozen.model_sha256.slice(0,16)}</code></small>
  </div>;
}

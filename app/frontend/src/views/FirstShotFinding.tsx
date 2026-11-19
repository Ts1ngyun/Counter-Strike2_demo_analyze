import React, {useEffect, useState} from 'react';
import {api} from '../app/api';
import {useI18n} from '../i18n';

type Shot = {status:string; start_tick:number; tick?:number; round_id:string; weapon:string|null; threshold?:number|null; pre_speed?:number|null; end_speed?:number|null};
const speed = (n:number|null|undefined)=>n == null ? "—" : n.toFixed(1);
type Review = {eligible_count:number; evaluated_count:number; moving_count:number; unknown_count:number;
  gap_seconds:number; speed_margin:number; unknown_reasons:Record<string,number>; examples:Shot[]};
type Props = {job:string; player:string; side:string; round:string; available:boolean;
  roundLabel:(id:string)=>string; onReplay:(tick:number,id:string)=>void; onRerun:()=>void};

export default function FirstShotFinding({job,player,side,round,available,roundLabel,onReplay,onRerun}:Props) {
  const {lang} = useI18n();
  const t = (zh:string,en:string)=>lang==='zh'?zh:en;
  const [review,setReview] = useState<Review>();
  const [error,setError] = useState('');
  useEffect(()=>{
    if (!available) return;
    const controller = new AbortController();
    const q = new URLSearchParams({player,side});
    if (round) q.set('round_id',round);
    api('/jobs/'+job+'/first-shot-review?'+q,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) setReview(data);})
      .catch(e=>{if (!controller.signal.aborted) setError(String(e));});
    return ()=>controller.abort();
  },[job,player,side,round,available]);
  const reasons:Record<string,string> = {
    no_shot:t('未记录到已配置枪械的开火','No supported gunfire recorded'),
    ambiguous:t('速度位于阈值边界或两侧采样不一致','Speeds near or across the threshold'),
    airborne_or_unknown:t('空中或地面状态不明','Airborne or missing ground state'),
    unknown:t('缺少可靠速度、武器阈值或连续采样','Missing reliable speed, weapon threshold or continuous samples')
  };
  return <article className="first-shot-finding">
    <strong>{t('交火首枪 · 移动状态','Opening shot · movement')}</strong>
    {!available ? <details><summary>{t('当前报告尚无这项统计','Unavailable in this report')}</summary>
      <p>{t('启用交战复盘模块后重新分析即可生成。','Analyze again with Combat & death review enabled.')}</p>
      <button onClick={onRerun}>{t('重新分析','Analyze again')}</button></details> :
      error ? <p role="alert">{error}</p> : !review ? <p>{t('读取中…','Loading…')}</p> :
      !review.eligible_count ? <p>{t('所选范围没有记录到敌对伤害或击杀交火。','No episodes with enemy damage or kills in this scope.')}</p> :
      <><p>{review.evaluated_count ? t(`可判定的 ${review.evaluated_count} 段交火中，${review.moving_count} 段首枪地速高于阈值。`,
           `Opening speed exceeded the threshold in ${review.moving_count} of ${review.evaluated_count} measurable engagements.`) :
           t('这个范围内的首枪速度均无法判定。','Opening speed could not be determined in this scope.')}
        {' '}{t(`共 ${review.eligible_count} 段，${review.unknown_count} 段未判定。`,`${review.eligible_count} episodes total, ${review.unknown_count} undetermined.`)}</p>
        <details><summary>{t('判定依据与回放','Method and replay evidence')}</summary>
          <p>{t(`仅统计正式回合中有敌对伤害或击杀的片段。对每位玩家按开火与交战事件归并，相邻事件间隔超过 ${review.gap_seconds} 秒另起一段。纯未命中的交火不在样本中。`,
            `Includes official-round episodes with enemy damage or kills. A gap over ${review.gap_seconds}s between a player’s shots or combat events starts a new episode. Miss-only fights are outside this sample.`)}</p>
          <p>{t(`取每段首个已配置枪械的开火。其前后两次地速均高于武器阈值 + ${review.speed_margin} u/s 才计为移动。该判断基于相邻 tick 的速度估计。`,
            `The first supported gunshot counts as moving when both adjacent speed samples exceed the weapon threshold + ${review.speed_margin} u/s. This is a tick-based estimate.`)}</p>
          {review.unknown_count>0 && <ul>{Object.entries(review.unknown_reasons).map(([reason,n])=><li key={reason}>{reasons[reason] || reason} · {n}</li>)}</ul>}
          {review.examples.length>0 && <ul>{review.examples.map(s=><li key={s.round_id+':'+s.start_tick}>
            <button onClick={()=>onReplay(s.tick ?? s.start_tick,s.round_id)}>{t('回看','Replay')} {roundLabel(s.round_id)} · tick {s.tick ?? s.start_tick}</button>{' '}
            {s.status === 'moving' ? t('移动','Moving') : s.status === 'ready' ? t('低速','Low speed') : reasons[s.status]}
            {s.tick != null ? <> · {s.weapon} · {speed(s.pre_speed)} → {speed(s.end_speed)} u/s · {t('阈值','threshold')} {speed(s.threshold)} u/s</> : t(' · 交火起点',' · episode start')}
          </li>)}</ul>}
        </details></>}
  </article>;
}

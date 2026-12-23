import React,{useEffect,useMemo,useState} from 'react';
import {api} from '../app/api';
import {metricDisplay,type Metric,type Obj,type Result} from '../app/format';
import {roundTag,sideNum,type Side} from '../components/analysis';
import {useI18n} from '../i18n';

export type ScoreFocus={tick:number;round_id:string;player_id:string;module?:string;evidence?:string};
type Clip={round_id:string;tick:number;evidence_id?:string;module?:string;caption:string};
const eventMetrics=['kills','deaths','opening_kills','opening_deaths','multi_kill_rate'];
const indexes=['rating_3_estimate','rating_estimate','lab_rating_3_raw'];

export default function ScoreEvidence({result,player,name,metric,stat,label,scopeLabel,side,rounds,onClose,onReplay,onAnalysis}:{
  result:Result;player:string;name:string;metric:string;stat?:Metric;label:string;scopeLabel:string;side:Side;rounds?:string[];
  onClose:()=>void;onReplay:(focus:ScoreFocus)=>void;onAnalysis:(section:string)=>void;
}){
  const {lang}=useI18n(),w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const [fetched,setFetched]=useState<Obj[]|null>(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const basic=result.modules.basic_stats?.details;
  const scope=useMemo(()=>{
    const selected=rounds ? new Set(rounds):null;
    // Side membership comes from the observed roster for each scored round.
    const member:Obj[]=basic?.round_stats || [];
    return new Set(member.filter(r=>String(r.player_id)===player && (side==='both' || r.team===sideNum(side)) && (!selected || selected.has(r.round_id))).map(r=>String(r.round_id)));
  },[basic,player,side,rounds]);
  const kind=indexes.includes(metric) || eventMetrics.includes(metric) ? undefined :
    metric==='round_swing'?'round_swing':metric.startsWith('adr_')?'damage':'round_stats';
  useEffect(()=>{
    if(!kind || !scope.size)return;
    const controller=new AbortController();
    setFetched(null);setError('');
    async function load(){
      const visible:Obj[]=[];
      let offset=0;
      while(visible.length<5){
        const params=new URLSearchParams({player,side,kind:kind!,offset:String(offset),limit:'50'});
        if(scope.size===1)params.set('round_id',scope.values().next().value!);
        const page=await api('/jobs/'+encodeURIComponent(result.job_id)+'/evidence/basic_stats?'+params,{signal:controller.signal});
        for(const item of page.rows){
          if(!scope.has(item.round_id) || !Number.isInteger(item.tick))continue;
          if(metric==='assists' && !(item.values?.assists>0))continue;
          visible.push(item);
        }
        offset+=page.rows.length;
        if(offset>=page.total || !page.rows.length)break;
      }
      if(!controller.signal.aborted)setFetched(visible.slice(0,5));
    }
    load().catch(e=>{if(!controller.signal.aborted)setError(String(e.message || e));});
    return ()=>controller.abort();
  },[kind,scope,result.job_id,player,side,metric,retry]);
  const names=new Map(result.players.map(p=>[String(p.player_id),p.name||String(p.player_id)]));
  const clips:Clip[]=[];
  let hasEventList=true;
  if(metric==='kills'||metric==='deaths'){
    hasEventList=Array.isArray(basic?.highlights?.duels);
    for(const d of basic?.highlights?.duels||[]){
      if(!scope.has(d.round_id) || String(metric==='kills'?d.attacker_id:d.victim_id)!==player)continue;
      const other=metric==='kills'?d.victim_id:d.attacker_id;
      clips.push({round_id:d.round_id,tick:d.tick,caption:(names.get(String(other)) || other)+' · '+(d.weapon || '—')});
    }
  }else if(metric==='opening_kills'||metric==='opening_deaths'){
    const openings=result.modules.combat_review?.details?.opening_deaths;
    hasEventList=Array.isArray(openings);
    for(const d of openings||[]){
      if(!scope.has(d.round_id) || String(metric==='opening_kills'?d.attacker_id:d.player_id)!==player)continue;
      // Opening-death evidence follows the victim. A killer's view opens at the same tick without switching observer.
      clips.push({round_id:d.round_id,tick:d.tick,evidence_id:metric==='opening_deaths'?d.evidence_id:undefined,
        module:metric==='opening_deaths'?'combat_review':undefined,caption:(names.get(String(metric==='opening_kills'?d.player_id:d.attacker_id))||'—')+' · '+(d.weapon || '—')});
    }
  }else if(metric==='multi_kill_rate'){
    hasEventList=Array.isArray(basic?.highlights?.multi_kills);
    for(const d of basic?.highlights?.multi_kills||[])if(scope.has(d.round_id) && String(d.player_id)===player)clips.push({tick:d.tick,round_id:d.round_id,caption:d.kills+'K'});
  }else if(fetched){
    for(const d of fetched){
      const v=d.values || {};
      const caption=metric==='round_swing'?((v.signed_percentage_points??0)>0?'+':'')+(v.signed_percentage_points?.toFixed(2)??'—')+' pp':
        metric.startsWith('adr_')?(v[metric==='adr_raw'?'raw_damage':'effective_damage']??'—')+' HP · '+(d.weapon || '—'):
        metric==='kast_local'?'KAST · '+(v.kast_unknown?'—':v.kast===1?w('满足','Yes'):v.kast===0?w('未满足','No'):'—'):
        metric==='survival_rate'?w('存活','Survived')+' · '+(v.survived_unknown?'—':v.survived===1?w('是','Yes'):v.survived===0?w('否','No'):'—'):
        w('助攻','Assists')+' · '+(v.assists??'—');
      clips.push({round_id:d.round_id,tick:d.tick,evidence_id:d.evidence_id,module:'basic_stats',caption});
    }
  }
  const fmt=metricDisplay(stat),index=indexes.includes(metric);
  return <section className="score-evidence" id="score-evidence" aria-label={w('数据依据','Stat evidence')}>
    <header><div><span>{name} · {scopeLabel} · {side==='both'?w('双方','Both sides'):side}</span>
      <h3>{label} <strong>{fmt.unavailable?'—':fmt.text+fmt.suffix}</strong></h3></div><button type="button" onClick={onClose}>{w('关闭','Close')}</button></header>
    {fmt.unavailable && <p>{fmt.unavailable}</p>}
    {stat && <p>{w('已计算 / 合格样本','Evaluated / eligible samples')} {stat.evaluated_count??'—'} / {stat.eligible_count??'—'}
      {stat.unknown_count>0 && ' · '+w('未知','Unknown')+' '+stat.unknown_count}</p>}
    {index?<button type="button" onClick={()=>onAnalysis('rating')}>{w('查看计算口径和六维分解','Open rating method and dimensions')} ↗</button>:
      !scope.size?<p>{w('该范围缺少可核对的参赛回合。','This scope has no verified participation rows.')}</p>:
      !hasEventList?<p>{w('此报告未保留该项事件明细。','This report does not retain these event details.')}</p>:
      error?<p role="alert">{error} <button type="button" onClick={()=>setRetry(i=>i+1)}>{w('重试','Retry')}</button></p>:
      kind && !fetched?<p role="status">{w('读取证据…','Loading evidence…')}</p>:
      clips.length?<><small>{kind==='round_stats'?w('代表回合，定位至开局','Sample rounds, seek to round start'):w('代表事件','Sample events')}</small>
        <div className="score-clip-list">{clips.slice(0,5).map(c=><button type="button" key={c.round_id+'/'+c.tick+'/'+c.caption} onClick={()=>onReplay({tick:c.tick,round_id:c.round_id,player_id:player,module:c.module,evidence:c.evidence_id})}>
          <b>{roundTag(result.rounds,c.round_id)}</b> {c.caption} · tick {c.tick} ↗</button>)}</div></>:
      <p>{w('此范围内没有对应事件。','No matching events in this scope.')}</p>}
  </section>;
}

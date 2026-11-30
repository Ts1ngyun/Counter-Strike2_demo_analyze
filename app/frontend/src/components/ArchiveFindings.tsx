import React,{useMemo,useState} from 'react';
import type {Obj} from '../app/format';
import {useI18n} from '../i18n';
import {patternText} from './reviewPatterns';
import './archive-findings.css';

type Finding={
  key:string;code:string;version:string;clips:number;hits:number;matches:number;affected:number;
  previous:{hits:number;clips:number}|null;latest:{hits:number;clips:number};samples:Obj[];
};

export function archiveFindings(patterns:Obj[],metrics:Obj[]):Finding[]{
  const groups:Finding[]=[];
  for(const series of metrics){
    if(series.module_id!=='combat_review' || series.metric_id!=='review_clips')continue;
    const points:Obj[]=(series.points || []).filter((p:Obj)=>Number.isInteger(p.value) && p.value>=0)
      .slice().sort((a:Obj,b:Obj)=>a.saved-b.saved || String(a.id).localeCompare(String(b.id)));
    const clips=points.reduce((n,p)=>n+p.value,0);
    if(!points.length || !clips)continue;
    const pointIds=new Set(points.map(p=>p.id));
    for(const pattern of patterns){
      if(pattern.algorithm_version!==series.algorithm_version || pattern.player_id!==series.scope?.player_id)continue;
      const occurrences:Obj[]=(pattern.occurrences || []).filter((e:Obj)=>pointIds.has(e.id));
      if(!occurrences.length)continue;
      // The archive entry identifies the exact saved revision in this comparison series.
      const counts=new Map<string,Set<string>>();
      for(const e of occurrences){
        if(!e.evidence_id)continue;
        if(!counts.has(e.id))counts.set(e.id,new Set());
        counts.get(e.id)!.add(e.evidence_id);
      }
      if(points.some(p=>(counts.get(p.id)?.size || 0)>p.value))continue;
      const hits=[...counts.values()].reduce((n,items)=>n+items.size,0);
      if(!hits)continue;
      const last=points[points.length-1];
      const latest={hits:counts.get(last.id)?.size || 0,clips:last.value};
      const samples=occurrences.filter(e=>Number.isSafeInteger(e.tick) && e.round_id && e.evidence_id)
        .sort((a,b)=>b.saved-a.saved || a.tick-b.tick);
      groups.push({key:series.key+'-'+pattern.key,code:pattern.code,version:series.algorithm_version,
        clips,hits,matches:points.length,affected:counts.size,latest,
        previous:points.length>1 && clips>latest.clips?{hits:hits-latest.hits,clips:clips-latest.clips}:null,samples});
    }
  }
  return groups.sort((a,b)=>b.affected-a.affected || b.hits-a.hits || a.code.localeCompare(b.code));
}

export default function ArchiveFindings({data,player,onReplay}:{
  data:Obj;player:string;onReplay?:(job:string,focus:{tick:number;round_id:string;player_id:string;module:string;evidence:string})=>void;
}){
  const {lang}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const [expanded,setExpanded]=useState(false);
  const findings=useMemo(()=>archiveFindings(data.patterns || [],data.metrics || []),[data]);
  const rows=expanded?findings:findings.slice(0,3);
  return <section className="archive-findings" aria-label={w('复盘观察','Review findings')}>
    <header><h3>{w('复盘观察','Review findings')}</h3><span>{w('所选范围的交战片段','Combat clips in this scope')}</span></header>
    {!findings.length?<p>{w('当前筛选下没有同时具备证据标签与同版本片段分母的记录。','No tagged clips with a compatible sample count in this scope.')}</p>:
      <><p>{w('每项频率按同一算法版本的可复盘片段计算。一个片段可出现多项观察。','Frequency uses reviewable clips in the same analysis version. A clip can contain several observations.')}</p>
        <div className="finding-list">{rows.map(f=>{
          const text=patternText(f.code,lang),s=f.samples[0],pct=100*f.hits/f.clips;
          const delta=f.previous && f.latest.clips ? 100*(f.latest.hits/f.latest.clips-f.previous.hits/f.previous.clips):null;
          return <article key={f.key}><div className="finding-magnitude"><strong>{pct.toFixed(0)}<small>%</small></strong>
            <span>{f.hits} / {f.clips} {w('段','clips')}</span></div>
            <div className="finding-detail"><h4>{text.label}</h4>
              <p>{text.cue}</p><small>{w('涉及','Seen in')} {f.affected} / {f.matches} {w('场','matches')} · {w('版本','version')} {f.version}</small>
              {delta!==null && <small>{w('最近保存场次与此前相比','Latest save vs earlier matches')} {delta>0?'+':''}{delta.toFixed(1)} pp · {f.latest.hits}/{f.latest.clips} {w('对','vs')} {f.previous!.hits}/{f.previous!.clips}</small>}
              {s && onReplay && <button type="button" disabled={!s.job_id} onClick={()=>onReplay(s.job_id,{tick:s.tick,round_id:s.round_id,player_id:player,module:'combat_review',evidence:s.evidence_id})}>
                {w('回看','Replay')} {s.map_name || ''} · {s.round_id} · tick {s.tick} ↗</button>}
            </div></article>;
        })}</div>
        {findings.length>3 && <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?w('收起','Show less'):w('查看全部','Show all')+' ('+findings.length+')'}</button>}
      </>}
  </section>;
}

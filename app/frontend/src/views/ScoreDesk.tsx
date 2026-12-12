import React, {useEffect, useMemo, useState} from 'react';
import {api} from '../app/api';
import {metricDisplay, type Metric, type Result} from '../app/format';
import {roundCode, SideSwitch, sideNum, type Side} from '../components/analysis';
import {useI18n} from '../i18n';
import ScoreEvidence,{type ScoreFocus} from './ScoreEvidence';
import './score-desk.css';

const columns = [
  {id:'rating_3_estimate', short:'R3 ≈', zh:'Rating 3.0 本地估计', en:'Local Rating 3.0 estimate'},
  {id:'lab_rating_3_raw', short:'Lab 3', zh:'Lab Rating 3 同场相对指数', en:'Lab Rating 3 within-match index'},
  {id:'rating_estimate', short:'R2', zh:'Rating 2.0 社区估算', en:'Rating 2.0 estimate'},
  {id:'round_swing', short:'Swing', zh:'下包前净 Swing，每回合百分点', en:'Net pre-plant swing in pp per round'},
  {id:'kills', short:'K', zh:'对敌击杀', en:'Enemy kills'},
  {id:'deaths', short:'D', zh:'死亡', en:'Deaths'},
  {id:'assists', short:'A', zh:'助攻', en:'Assists'},
  {id:'adr_raw', short:'ADR', zh:'每回合原始伤害', en:'Raw damage per round'},
  {id:'kast_local', short:'KAST', zh:'本地规则 KAST', en:'Local KAST'},
  {id:'opening_kills', short:'OK', zh:'首杀', en:'Opening kills'},
  {id:'opening_deaths', short:'OD', zh:'首死', en:'Opening deaths'},
  {id:'multi_kill_rate', short:'MK%', zh:'多杀回合占比', en:'Multi-kill round share'},
  {id:'survival_rate', short:'SUR%', zh:'存活回合占比', en:'Survival rate'},
  {id:'adr_effective', short:'eADR', zh:'可核对的有效 ADR', en:'Verified effective ADR'},
] as const;
type StatId = typeof columns[number]['id'];
const defaults:StatId[]=['rating_3_estimate','lab_rating_3_raw','round_swing','kills','deaths','adr_raw','kast_local','opening_kills','opening_deaths'];
const preferencesKey='demo-lab.score-columns.v1';
function preferredColumns():StatId[]{
  try {
    const list:unknown=JSON.parse(localStorage.getItem(preferencesKey) || 'null');
    const valid=columns.filter(c=>Array.isArray(list) && list.includes(c.id)).map(c=>c.id);
    return valid.length ? valid : defaults;
  } catch {return defaults;}
}
function display(m?:Metric){
  const formatted=metricDisplay(m);
  return formatted.unavailable?'—':formatted.text+formatted.suffix;
}

type RangeRow={player_id:string;metrics:Record<string,number|null>;metric_coverage:Record<string,{eligible_count:number;evaluated_count:number;unknown_count:number;missing_metric_rounds:number}>};
type RangeData={round_ids:string[];rows:RangeRow[]};
const rangeUnits:Record<string,string>={round_swing:'pp/round',adr_raw:'hp/round',adr_effective:'hp/round',kast_local:'ratio',multi_kill_rate:'ratio',survival_rate:'ratio'};
type PlayerRow={id:string; name:string; team:string; metrics:Map<string,Metric>};

export default function ScoreDesk({result,onOpen,onReplay}:{
  result:Result; onOpen:(id:string,side:Side,round?:string,section?:string)=>void;onReplay:(focus:ScoreFocus)=>void;
}){
  const {lang}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const [side,setSide]=useState<Side>('both');
  const [round,setRound]=useState('');
  const [last,setLast]=useState('');
  const [detail,setDetail]=useState<{player:string;metric:StatId}|null>(null);
  const [text,setText]=useState('');
  const [chosen,setChosen]=useState<StatId[]>(preferredColumns);
  const [sort,setSort]=useState<{id:StatId;desc:boolean}>({id:'lab_rating_3_raw',desc:true});
  const [compared,setCompared]=useState<string[]>([]);
  const [response,setResponse]=useState<{key:string;data:RangeData}|null>(null);
  const [error,setError]=useState('');
  const [request,setRequest]=useState(0);
  const rounds=result.rounds.filter(r=>r.complete && r.phase==='official');
  const end=last || round;
  const range=round+'|'+end+'|'+side;
  useEffect(()=>{
    setError('');setResponse(null);
    if(!round)return;
    const c=new AbortController();
    api('/jobs/'+encodeURIComponent(result.job_id)+'/scoreboard-range?'+new URLSearchParams({first:round,last:end,side}),{signal:c.signal})
      .then(data=>{if(!c.signal.aborted)setResponse({key:range,data});})
      .catch(e=>{if(!c.signal.aborted)setError(String(e.message || e));});
    return ()=>c.abort();
  },[range,request,result.job_id]);
  useEffect(()=>{try{localStorage.setItem(preferencesKey,JSON.stringify(chosen));}catch{}},[chosen]);
  const available=columns.filter(c=>chosen.includes(c.id) && !(round && ['rating_3_estimate','lab_rating_3_raw','rating_estimate'].includes(c.id)));
  const shown=available.length ? available : columns.filter(c=>c.id==='kills');
  const sortKey=shown.find(c=>c.id===sort.id)?.id || shown[0]?.id;
  const rows=useMemo(()=>{
    const wanted=sideNum(side);
    const teams=new Map<string,string>();
    for(const s of result.demo.final_state || []) {
      if(s.team_clan_name)teams.set(String(s.player_id),s.team_clan_name);
    }
    const records=new Map<string,PlayerRow>();
    for(const p of result.players) {
      const id=String(p.player_id);
      records.set(id,{id,name:p.name || id,team:teams.get(id) || '',metrics:new Map()});
    }
    const append=(m:Metric)=>{
      if(!columns.some(c=>c.id===m.metric_id))return;
      const row=records.get(String(m.scope.player_id));
      if(row)row.metrics.set(m.metric_id,m);
    };
    if(round){
      if(response?.key!==range)return [];
      const selected:PlayerRow[]=[];
      for(const r of response.data.rows){
        const row=records.get(String(r.player_id));if(!row)continue;
        for(const [id,value] of Object.entries(r.metrics)){
          const coverage=r.metric_coverage[id];if(!coverage)continue;
          const total=coverage.eligible_count;
          row.metrics.set(id,{metric_id:id,value,unit:rangeUnits[id] || 'count',
            numerator:null,denominator:null,eligible_count:total,evaluated_count:coverage.evaluated_count,
            unknown_count:coverage.unknown_count,excluded_count:0,coverage:total?coverage.evaluated_count/total:null,
            quality:value===null?'unknown':id==='round_swing'?'estimated':'derived',scope:{player_id:row.id}});
        }
        selected.push(row);
      }
      return selected;
    }
    for(const module of [result.modules.player_ability,result.modules.basic_stats]) {
      for(const m of module?.metrics || []){
        if((m.scope.team??null)===wanted && Object.keys(m.scope).every(k=>k==='player_id'||k==='team'))append(m);
      }
    }
    return [...records.values()].filter(r=>wanted===null || r.metrics.size>0);
  },[result,side,range,response]);
  const filtered=rows.filter(r=>(r.name+' '+r.team+' '+r.id).toLowerCase().includes(text.trim().toLowerCase()));
  const ranked=filtered.sort((a,b)=>{
    const x=sortKey?a.metrics.get(sortKey)?.value:null, y=sortKey?b.metrics.get(sortKey)?.value:null;
    if(x==null || y==null) return Number(x==null)-Number(y==null) || a.name.localeCompare(b.name);
    return (sort.desc ? y-x : x-y) || a.name.localeCompare(b.name);
  });
  const comparison=compared.map(id=>rows.find(r=>r.id===id)).filter((r):r is PlayerRow=>!!r);
  const loading=!!round && !error && response?.key!==range;
  const roundLabel=rounds.find(r=>r.round_id===round);
  const lastLabel=rounds.find(r=>r.round_id===end);
  const scopeLabel=roundLabel ? roundCode(roundLabel)+(lastLabel && end!==round?'–'+roundCode(lastLabel):'') : w('整场','Whole match');
  const selection=rows.find(r=>r.id===detail?.player);
  const selectedColumn=shown.find(c=>c.id===detail?.metric);
  const detailId=detail && selection && selectedColumn ? detail.metric : null;
  const drill=detailId && selection ? selection.metrics.get(detailId):undefined;
  const showSelection=(player:string,metric:StatId)=>{
    setDetail({player,metric});
    requestAnimationFrame(()=>document.getElementById('score-evidence')?.scrollIntoView({block:'nearest'}));
  };
  function exportRows(){
    // Spreadsheet applications may execute player names beginning with formula characters.
    const safe=(s:string)=>'"'+(/^[\s]*[=+@-]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';
    const lines=[['SteamID','player','team','side','round_first','round_last',...shown.map(c=>c.id)].join(',')];
    for(const r of ranked)lines.push([safe(r.id),safe(r.name),safe(r.team),safe(side),safe(round),safe(end),...shown.map(c=>r.metrics.get(c.id)?.value ?? '')].join(','));
    const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='scoreboard-'+result.job_id+'-'+side+(round?'-'+round+'-'+end:'')+'.csv';a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="score-desk" aria-label={w('比赛数据','Match scoreboard')}>
    <header className="score-heading"><div><h2>{w('比赛数据','Match scoreboard')}</h2><p>{w('选中两名玩家即可逐项对照。','Select two players to compare their stats.')}</p></div>
      <button type="button" onClick={exportRows} disabled={loading || !ranked.length}>↓ CSV</button></header>
    <div className="score-filters"><SideSwitch side={side} onChange={s=>{setSide(s);setDetail(null);}} lang={lang}/>
      <select aria-label={w('数据回合','Scoreboard round')} value={round} onChange={e=>{setRound(e.target.value);setLast('');setDetail(null);}}><option value="">{w('整场','Whole match')}</option>
        {rounds.map(r=><option key={r.round_id} value={r.round_id}>{roundCode(r)}</option>)}</select>
      {round && <label className="score-range-end">{w('至','To')} <select aria-label={w('末回合','Last scoreboard round')} value={end} onChange={e=>{setLast(e.target.value);setDetail(null);}}>
        {rounds.slice(rounds.findIndex(r=>r.round_id===round)).map(r=><option key={r.round_id} value={r.round_id}>{roundCode(r)}</option>)}</select></label>}
      <input type="search" aria-label={w('查找玩家或队伍','Find player or team')} placeholder={w('玩家、队伍或 SteamID','Player, team or SteamID')} value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setText('');}}/>
      <details className="score-columns" onKeyDown={e=>{
        if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}
      }}><summary>{w('数据列','Columns')}</summary><fieldset><legend>{w('显示指标','Visible stats')}</legend>
        {columns.map(c=><label key={c.id}><input type="checkbox" checked={chosen.includes(c.id)} disabled={chosen.length===1 && chosen.includes(c.id)}
          onChange={e=>setChosen(prev=>e.target.checked?[...prev,c.id]:prev.filter(id=>id!==c.id))}/>{c.short} · {w(c.zh,c.en)}</label>)}
        <button type="button" onClick={()=>setChosen(defaults)}>{w('恢复默认','Restore defaults')}</button></fieldset></details>
    </div>
    {round && <p className="score-scope-note">{w('范围覆盖已收录的正式回合。Rating 2 和 Lab Rating 3 仅在整场或整场分侧计算。','Ranges include recorded official rounds. Rating 2 and Lab Rating 3 use the whole match or a whole-match side.')}{!available.length && ' '+w('此处临时显示击杀数。','Kills are shown for this range.')}</p>}
    {error?<p role="alert">{error} <button type="button" onClick={()=>setRequest(v=>v+1)}>{w('重试','Retry')}</button></p>:
      loading?<p role="status">{w('正在读取回合数据…','Loading round stats…')}</p>:
      <div className="score-table-wrap" tabIndex={0} role="region" aria-label={w('玩家数据，可横向滚动','Player scoreboard, horizontally scrollable')}>
        <table><thead><tr><th scope="col">{w('玩家','Player')}</th>
          {shown.map(c=><th key={c.id} scope="col" aria-sort={sortKey===c.id?(sort.desc?'descending':'ascending'):'none'}>
            <button title={w(c.zh,c.en)} onClick={()=>setSort({id:c.id,desc:sortKey!==c.id || !sort.desc})}>{c.short}{sortKey===c.id ? sort.desc?' ↓':' ↑':''}</button></th>)}</tr></thead>
          <tbody>{ranked.map(r=><tr key={r.id} data-selected={compared.includes(r.id)}>
            <th scope="row"><div className="score-player"><input type="checkbox" aria-label={w('对比 ','Compare ')+r.name} checked={compared.includes(r.id)}
              onChange={e=>setCompared(prev=>e.target.checked?[...prev.slice(-1),r.id]:prev.filter(id=>id!==r.id))}/>
              <button type="button" onClick={()=>onOpen(r.id,side,end===round?round:undefined)}><b>{r.name}</b>{r.team && <small>{r.team}</small>}</button></div></th>
            {shown.map(c=><td key={c.id} data-main={c.id==='lab_rating_3_raw'}><button type="button" className="score-cell"
              title={w(c.zh,c.en)+' · '+(metricDisplay(r.metrics.get(c.id)).unavailable || w('查看依据','Inspect evidence'))} onClick={()=>showSelection(r.id,c.id)}>
                {display(r.metrics.get(c.id))}{(r.metrics.get(c.id)?.coverage ?? 1)<1 && <sup aria-label={w('覆盖不完整','Partial coverage')}>*</sup>}</button></td>)}</tr>)}</tbody></table>
        {!ranked.length && <p>{w('所选范围没有匹配玩家。','No players match this scope.')}</p>}
      </div>}
    {!loading && !error && ranked.length>0 && <div className="score-inspect-actions"><label>{w('核对数据','Inspect a stat')} <select aria-label={w('证据玩家','Evidence player')} value={ranked.some(r=>r.id===detail?.player)?detail!.player:''} onChange={e=>e.target.value?showSelection(e.target.value,selectedColumn?.id || shown[0].id):setDetail(null)}>
      <option value="">{w('选择玩家','Choose player')}</option>{ranked.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      {detailId && selection && <select aria-label={w('证据指标','Evidence metric')} value={detailId} onChange={e=>showSelection(selection.id,e.target.value as StatId)}>{shown.map(c=><option key={c.id} value={c.id}>{c.short} · {w(c.zh,c.en)}</option>)}</select>}</div>}
    {detailId && selectedColumn && selection && !loading && !error && <ScoreEvidence key={[selection.id,detailId,range].join('|')} result={result} player={selection.id} name={selection.name}
      metric={detailId} stat={drill} label={w(selectedColumn.zh,selectedColumn.en)} scopeLabel={scopeLabel} side={side} rounds={round?response?.data.round_ids:undefined}
      onClose={()=>setDetail(null)} onReplay={onReplay} onAnalysis={section=>onOpen(selection.id,side,end===round?round:undefined,section)}/>}
    {comparison.length===2 && <section className="score-compare" aria-label={w('玩家对比','Player comparison')}>
      <header><h3>{comparison[0].name} <small>vs</small> {comparison[1].name}</h3>
        <button type="button" onClick={()=>setCompared([])}>{w('清除对比','Clear comparison')}</button></header>
      <dl>{shown.map(c=><div key={c.id}><dt>{w(c.zh,c.en)}</dt><dd>{display(comparison[0].metrics.get(c.id))} <span>/</span> {display(comparison[1].metrics.get(c.id))}</dd></div>)}</dl>
    </section>}
    <small className="score-caption">{scopeLabel} · {side==='both'?w('双方','Both sides'):side} · {ranked.length} {w('名玩家','players')} · {w('横线表示缺失，* 表示覆盖不完整。CSV 为原始数值，比例以 0–1 表示。','A dash indicates missing data. * indicates partial coverage. CSV contains raw values with ratios on a 0–1 scale.')}</small>
  </section>;
}

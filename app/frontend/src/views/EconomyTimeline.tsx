import React, {useState} from 'react';
import type {Obj} from '../app/format';
import {roundCode} from '../components/analysis';
import {useI18n} from '../i18n';
import './economy-timeline.css';

type SideSnapshot = {value:number|null; observed:number; players:{player_id:string;value:number|null}[]};
type Equipment = {basis:string; tick:number|null; field:string; teams:Record<string,SideSnapshot>};

export default function EconomyTimeline({rounds, players, onReplay}:{
  rounds:Obj[]; players:Obj[]; onReplay:(round:Obj,tick:number)=>void;
}) {
  const {lang}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const [player,setPlayer]=useState('');
  const money = new Intl.NumberFormat(lang==='zh'?'zh-CN':'en-US',{maximumFractionDigits:0});
  const rows=rounds.filter(r=>r.complete && r.phase==='official').map(round=>{
    const e:Equipment|undefined = round.opening_equipment;
    const snapshot = e?.basis==='freeze_end' ? e : undefined;
    const sides=['2','3'].map(team=>{
      const side=snapshot?.teams?.[team];
      const entry=side?.players?.find(p=>p.player_id===player);
      const value=player ? entry?.value : side?.value;
      const known=typeof value==='number' && Number.isFinite(value) && value>=0;
      const missing = player && !entry ? w('未记录','Unrecorded') :
        !player && Number.isInteger(side?.observed) ? w('已观测 ','Observed ')+side!.observed+(side!.players.length===5 ? '/5' : '') : w('未知','Unknown');
      return {value:known ? value : null, text:known ? '$'+money.format(value) : missing};
    });
    return {round,snapshot,sides};
  });
  const available=rows.some(row=>row.snapshot);
  const max=rows.reduce((max,row)=>Math.max(max,...row.sides.map(s=>s.value ?? 0)),0);
  const title=w('回合开局装备','Round opening equipment');
  return <section className="economy-timeline" aria-label={title}>
    <header><h2>{title}</h2>
      {available && <select aria-label={w('装备统计范围','Equipment scope')} value={player} onChange={e=>setPlayer(e.target.value)}>
        <option value="">{w('全队合计','Team totals')}</option>
        {players.map(p=><option key={p.player_id} value={p.player_id}>{p.name || p.player_id}</option>)}
      </select>}
    </header>
    {!available ? <p>{w('此报告没有可用的正式回合冻结结束装备快照。','This report has no freeze-end equipment snapshots for counted rounds.')}</p> :
      <><p>{w('以冻结结束时的装备价值对照各回合。全队总值需要五名队员的完整记录。选择回合可回看该 tick。',
        'Compare equipment values at freeze end. Team totals require observations for all five players. Select a round to replay that tick.')}</p>
      <div className="economy-rows"><div className="economy-row economy-head"><span>{w('回合','Round')}</span><span>T</span><span>CT</span></div>
        {rows.map(({round,snapshot,sides})=><button key={round.round_id} type="button" className="economy-row"
          disabled={!Number.isSafeInteger(snapshot?.tick)} title={snapshot ? snapshot.field+' · tick '+snapshot.tick : undefined}
          onClick={()=>{if(snapshot?.tick!=null)onReplay(round,snapshot.tick)}}>
          <b>{roundCode(round)}</b>
          {sides.map((s,i)=><span key={i} className="economy-side"><span>{s.text}</span>
            {s.value!==null && <i aria-hidden="true" style={{width:(max ? 100*s.value/max : 0)+'%'}}/>}
          </span>)}
        </button>)}
      </div></>}
  </section>;
}

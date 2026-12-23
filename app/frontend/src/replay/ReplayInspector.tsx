import {useEffect, useMemo, useState} from 'react';
import {api} from '../app/api';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';
import type {Layers} from './TacticalLayers';

const eventGroups = {
  kills: (e:Obj)=>e.event_name==='player_death',
  utility: (e:Obj)=>/detonate|inferno_startburn|grenade_thrown/.test(e.event_name),
  bomb: (e:Obj)=>e.event_name.startsWith('bomb_'),
  all: (e:Obj)=>e.event_name!=='weapon_fire',
};

export default function ReplayInspector({lang, jobId, round, tick, players, selected, events, layers, describe, seek, onSelect}:{
  lang:Lang;jobId:string;round?:Obj;tick:number;players:Obj[];selected:string;events:Obj[];layers:Layers;
  describe:(e:Obj)=>string;seek:(tick:number)=>void;onSelect:(id:string)=>void;
}) {
  const tr = (zh:string,en:string)=>L(zh,en,lang);
  const [tab,setTab]=useState<'events'|'players'>('events');
  const [group,setGroup]=useState<keyof typeof eventGroups>('kills');
  const [only,setOnly]=useState(false);
  const [swing,setSwing]=useState<{key:string;rows:Obj[];error?:string}|null>(null);
  const showSwing=layers.has('swing');
  const rid=round?.round_id;
  const swingKey=[jobId,rid,selected].join('/');
  useEffect(()=>{
    if(!showSwing || !rid) return;
    const controller=new AbortController();
    const q=new URLSearchParams({round_id:rid,kind:'round_swing',limit:'100'});
    if(selected) q.set('player',selected);
    api('/jobs/'+encodeURIComponent(jobId)+'/evidence/basic_stats?'+q,{signal:controller.signal})
      .then(d=>{if(!controller.signal.aborted) setSwing({key:swingKey,rows:d.rows});})
      .catch(e=>{if(!controller.signal.aborted) setSwing({key:swingKey,rows:[],error:e.message});});
    return ()=>controller.abort();
  },[swingKey,rid,selected,showSwing,jobId]);
  const filtered=useMemo(()=>events.filter(e=>eventGroups[group](e) && (!selected||!only||
    [e.user_steamid,e.attacker_steamid,e.assister_steamid].includes(selected))),[events,group,only,selected]);
  const current=filtered.reduce<Obj|null>((last,e)=>e.tick<=tick?e:last,null);
  return <aside className="replay-inspector" aria-label={tr('回合观察','Round inspector')}>
    <div className="inspector-tabs" role="group" aria-label={tr('观察面板','Inspector view')}>
      <button type="button" aria-pressed={tab==='events'} onClick={()=>setTab('events')}>{tr('事件','Events')}</button>
      <button type="button" aria-pressed={tab==='players'} onClick={()=>setTab('players')}>{tr('阵容','Roster')}</button>
    </div>
    {layers.has('economy') && <section className="opening-kit"><h4>{tr('开局装备价值','Opening equipment')}</h4>
      {[2,3].map(side=><span key={side}>{side===2?'T':'CT'} <b>{Number.isFinite(round?.opening_equipment?.teams?.[side]?.value)
        ? '$'+Number(round?.opening_equipment?.teams?.[side]?.value).toLocaleString('en-US'):'—'}</b></span>)}
      <small>{round?.opening_equipment?.tick!=null?'tick '+round.opening_equipment.tick:tr('无开局样本','No opening sample')}</small>
    </section>}
    {showSwing && <details className="swing-list" open><summary>{tr('下包前 Swing','Pre-plant Swing')}</summary>
      {swing?.key!==swingKey ? <p>{tr('读取中…','Loading…')}</p> : swing.error ? <p role="alert">{swing.error}</p> :
        (swing.rows.length?swing.rows.filter(e=>selected || e.values?.signed_percentage_points>0).map(row=>
          <button key={row.evidence_id} onClick={()=>seek(row.tick)} title={row.reason}><code>{row.tick}</code>
            <b>{row.values?.signed_percentage_points>0?'+':''}{row.values?.signed_percentage_points?.toFixed(1) ?? '—'} pp</b></button>)
          :<p>{tr('此范围无归因样本','No attributed events')}</p>)}
    </details>}
    {tab==='players'?<div className="inspector-roster" id="replay-roster">
      {[2,3,0].map(side=>{
        const team=players.filter(p=>side?p.team_num===side:![2,3].includes(p.team_num));
        return team.length>0 && <section key={side} data-team={side}><h4>{side===2?'T':side===3?'CT':'?'} <span>{team.filter(p=>p.is_alive===true).length} {tr('存活','alive')}</span></h4>
          {team.map(p=><button type="button" key={p.player_id} aria-pressed={selected===p.player_id} onClick={()=>onSelect(p.player_id)}>
            <strong>{p.name}</strong><b>{p.health ?? '—'} HP</b>
            <small>{p.active_weapon_name || tr('武器未知','Unknown weapon')}</small>
          </button>)}</section>;
      })}
      {!players.length && <p>{tr('当前 tick 缺少位置采样','No position sample at this tick')}</p>}
    </div>:<div className="inspector-log"><label className="event-filter">{tr('事件类型','Event type')}
      <select value={group} onChange={e=>setGroup(e.target.value as keyof typeof eventGroups)}>
        <option value="kills">{tr('击杀与死亡','Eliminations')}</option><option value="utility">{tr('道具','Utility')}</option>
        <option value="bomb">C4</option><option value="all">{tr('所有关键事件','All key events')}</option>
      </select></label>
      {selected && <label className="inspector-only"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>{tr('只看关注玩家','Selected player only')}</label>}
      <div className="inspector-rows">{filtered.map(e=><button type="button" key={e.event_id} data-current={current===e} onClick={()=>seek(e.tick)}>
        <code>{e.tick}</code><span>{e.event_name==='player_death'? [e.attacker_name,e.user_name].filter(Boolean).join(' → ') || describe(e):describe(e)}</span>
        {e.event_name==='player_death' && <small>{e.weapon}{e.headshot?' · HS':''}</small>}
      </button>)}</div>
      {!filtered.length && <p>{tr('这个筛选范围没有事件。','No events match this filter.')}</p>}
    </div>}
  </aside>;
}

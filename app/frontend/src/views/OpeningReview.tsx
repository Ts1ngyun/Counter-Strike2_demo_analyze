import React,{useMemo} from 'react';
import type {Obj,Result} from '../app/format';
import {roundCode,sideNum,type Side} from '../components/analysis';
import {useI18n} from '../i18n';
import './opening-review.css';

type Focus={tick:number;round_id:string;player_id:string;module?:string;evidence?:string};

export default function OpeningReview({result,player,side,round,onReplay,onRerun}:{
  result:Result;player:string;side:Side;round?:string;onReplay:(focus:Focus)=>void;onRerun:()=>void;
}){
  const {lang}=useI18n(),w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const details=result.modules.combat_review?.details;
  const membership:Obj[]=result.modules.basic_stats?.details?.round_stats || [];
  const scoped=useMemo(()=>{
    const played=new Map<string,number>();
    for(const r of membership)if(String(r.player_id)===player && [2,3].includes(r.team))played.set(r.round_id,r.team);
    return result.rounds.filter(r=>{
      if(!r.complete || r.phase!=='official' || (round && r.round_id!==round))return false;
      let team=played.get(r.round_id);
      if(!team){
        try{
          const people:Obj[]=JSON.parse(r.participants_json || '[]');
          const rows=people.filter(p=>String(p.player_id)===player && [2,3].includes(p.team_num));
          if(rows.length===1)team=rows[0].team_num;
        }catch{}
      }
      return team!=null && (side==='both' || sideNum(side)===team);
    });
  },[membership,result.rounds,player,round,side]);
  const rounds=new Map(scoped.map(r=>[r.round_id,r]));
  const available=Array.isArray(details?.opening_deaths);
  const report:Obj[]=available?details.opening_deaths:[];
  const rows=report.filter(d=>rounds.has(d.round_id) && String(d.player_id)===player);
  const resolved=new Set(report.filter(d=>rounds.has(d.round_id)).map(d=>d.round_id)).size;
  const ambiguous=(details?.ambiguous_openings || []).filter((r:Obj)=>rounds.has(r.round_id)).length;
  const names=new Map(result.players.map(p=>[String(p.player_id),p.name || String(p.player_id)]));
  const value=(n:unknown,places=0)=>typeof n==='number' && Number.isFinite(n)?n.toLocaleString(lang==='zh'?'zh-CN':'en-US',{maximumFractionDigits:places}):'—';
  const shot:Record<string,string>={ready:w('达到速度阈值','Within speed threshold'),moving:w('移动中','Moving'),unknown:w('样本不足','Insufficient samples'),no_shot:w('未记录开枪','No shot recorded'),airborne_or_unknown:w('离地或状态未知','Airborne or unknown'),ambiguous:w('接近或跨越阈值','Near or crossing the threshold')};
  return <section className="opening-review" aria-label={w('首死复盘','Opening death review')}>
    <header><h3>{w('首死复盘','Opening death review')}</h3>{available && <b>{rows.length} / {resolved}</b>}</header>
    {!available ? <p>{w('此报告未保存首死的交战上下文。','This report has no opening-death context.')} <button type="button" onClick={onRerun}>{w('重新分析','Re-analyse')}</button></p> :
      <><p>{w('该玩家首死','Opening deaths for this player')} {rows.length} · {w('可唯一判定首个对敌击杀','Rounds with one identifiable opening kill')} {resolved} / {scoped.length}
        {ambiguous>0 && ' · '+w('同 tick 首杀并列','Same-tick openings')+' '+ambiguous}</p>
        {rows.length ? <div className="opening-events">{rows.map((d,index)=>{
          const context=d.context || {},near=context.nearest_teammate,econ=context.freeze_equipment,trade=context.trade,swing=context.swing;
          const title=roundCode(rounds.get(d.round_id)!);
          const death:Focus={tick:d.tick,round_id:d.round_id,player_id:player,module:'combat_review',evidence:d.evidence_id};
          return <details key={d.evidence_id} open={index===0?true:undefined}><summary>
            <b>{title}</b><span>{names.get(String(d.attacker_id)) || d.attacker_id} · {d.weapon || '—'}</span>
            <small>tick {d.tick}</small></summary>
            <dl>
              <div><dt>{w('最近存活队友','Nearest living teammate')}</dt><dd>{near?.distance_units!=null ? value(near.distance_units,1)+' '+w('单位','units'):'—'}</dd>
                <small>{near?.player_ids?.map((id:string)=>names.get(id)||id).join(' / ') || w('无法确认距离','Distance unavailable')}</small></div>
              <div><dt>{w('开局装备 · 自己 / 击杀者','Opening gear · self / killer')}</dt><dd>{value(econ?.player_value)} / {value(econ?.attacker_value)}</dd>
                <small>{w('双方队伍','Teams')} {value(econ?.team_value)} / {value(econ?.opponent_team_value)}</small></div>
              <div><dt>{w('补枪','Trade')}</dt><dd>{trade ? value(trade.seconds,2)+' s' : w('窗口内未记录','None in window')}</dd>
                <small>{trade?names.get(String(trade.player_id))||trade.player_id:w('按当前分析参数判定','Using the saved trade window')}</small></div>
              <div><dt>{w('死亡 Swing 估算','Estimated death Swing')}</dt><dd>{swing?.signed_pp!=null ? value(swing.signed_pp,2)+' pp':'—'}</dd>
                <small>{swing?.version || w('缺少合格的下包前事件','No eligible pre-plant event')}</small></div>
              <div><dt>{w('交战首枪状态','First shot in clip')}</dt><dd>{shot[context.first_shot_status]||w('未知','Unknown')}</dd></div>
              <div><dt>{w('片段内被闪记录','Blind events in clip')}</dt><dd>{Array.isArray(context.blind_event_ids)?context.blind_event_ids.length:'—'}</dd></div>
            </dl><div className="opening-links">
              <button type="button" onClick={()=>onReplay(death)}>{w('复盘首死','Replay opening death')} ↗</button>
              {typeof econ?.tick==='number' && <button type="button" onClick={()=>onReplay({tick:econ.tick,round_id:d.round_id,player_id:player})}>{w('查看开局装备','Inspect opening gear')} ↗</button>}
              {trade && <button type="button" onClick={()=>onReplay({tick:trade.tick,round_id:d.round_id,player_id:String(trade.player_id)})}>{w('回看补枪','Replay trade')} ↗</button>}
            </div></details>;
        })}</div>:<p>{resolved ? w('可判定的回合中，该玩家没有首死。','This player had no opening deaths in the resolved rounds.'):w('该范围没有可判定的首个对敌击杀。','No identifiable opening kill in this scope.')}</p>}
        {rows.length>0 && <p className="opening-note">{w('复盘时从死亡前一刻检查队友间距和掩体视野，再判断补枪路线。距离取上一 tick 的三维坐标，单凭距离不能推断视野。','Review spacing and cover just before the death, then check the trade route. Distance uses positions one tick earlier. Visibility requires reviewing the scene.')}</p>}
      </>}
  </section>;
}

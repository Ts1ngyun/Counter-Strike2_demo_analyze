import React, {useState} from 'react';
import type {Obj, Result} from '../app/format';
import './match-highlights.css';

type Props = {result: Result; player: string; roundId?: string; team?: string; onPlayer:(id:string)=>void;
  onReplay:(focus:{tick:number;round_id?:string;player_id?:string})=>void; onRerun:()=>void};

export default function MatchHighlights({result,player,roundId,team,onPlayer,onReplay,onRerun}:Props) {
  const [tab,setTab]=useState('duels');
  const details=result.modules.basic_stats?.details;
  const data=details?.highlights;
  const name=(id:string)=>result.players.find(p=>p.player_id===id)?.name || id;
  const roundLabel=(id:string)=>{const r=result.rounds.find(r=>r.round_id===id);return r?.score_after_total ? '第 ' + r.score_after_total + ' 回合' : id;};
  const membership:Obj[]=details?.round_stats || [];
  const ownRounds=membership.filter(r=>r.player_id===player && (!roundId||r.round_id===roundId) && (!team||String(r.team)===team));
  const ids=new Set(ownRounds.map(r=>r.round_id));
  const inScope=(row:Obj)=>ids.has(row.round_id);
  const duels:Obj[]=(data?.duels||[]).filter(inScope).filter((d:Obj)=>d.attacker_id===player||d.victim_id===player);
  const enemies=new Set<string>();
  ownRounds.forEach(own=>membership.filter(r=>r.round_id===own.round_id&&r.team!==own.team&&[2,3].includes(r.team)).forEach(r=>enemies.add(r.player_id)));
  duels.forEach(d=>enemies.add(d.attacker_id===player?d.victim_id:d.attacker_id));
  const multi:Obj[]=(data?.multi_kills||[]).filter(inScope).filter((r:Obj)=>r.player_id===player);
  const clutches:Obj[]=(data?.clutches||[]).filter(inScope).filter((r:Obj)=>r.player_id===player);
  const unknown:Obj[]=(data?.clutch_rounds||[]).filter(inScope).filter((r:Obj)=>!r.known);
  const replay=(row:Obj)=>onReplay({tick:row.tick,round_id:row.round_id,player_id:player});

  return (
    <section className="highlights" aria-label="对位、多杀与残局">
      <div className="highlights-head">
        <div>
          <span className="eyebrow">Duels / Highlights</span>
          <h3>对局细看</h3>
          <p>{player ? name(player) + ' · ' : ''}{roundId ? roundLabel(roundId) : '全场'}{team ? (String(team) === '2' ? ' · T 方' : ' · CT 方') : ''} · 全武器 · 仅正式计分回合</p>
        </div>
        <div className="mini-seg" role="group" aria-label="对局细看内容">
          {[['duels','对位'],['highlights','多杀与残局']].map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}
        </div>
      </div>
      {!data ? <p className="highlights-empty">旧报告还没有这些明细。<button type="button" className="link" onClick={onRerun}>重新分析</button></p>
        : !player ? <p className="highlights-empty">先选择一名玩家，查看他与每位对手的击杀互换、多杀和残局。</p>
        : !ownRounds.length ? <p className="muted">该范围没有这名玩家的正式回合记录。</p>
        : tab === 'duels' ? (
          <div className="duel-table">
            <div className="duel-head"><span>对手</span><span className="num">击杀对方</span><span className="num">被其击杀</span><span className="num">净胜</span></div>
            {[...enemies].sort((a,b)=>name(a).localeCompare(name(b))).map(id => {
              const rows=duels.filter(d=>d.attacker_id===id||d.victim_id===id);
              const kills=rows.filter(d=>d.attacker_id===player).length;
              const deaths=rows.length-kills;
              const delta=kills-deaths;
              return (
                <details className="duel-row" key={player+id+roundId+team}>
                  <summary>
                    <span>{name(id)}</span>
                    <strong className="num">{kills}</strong>
                    <strong className="num">{deaths}</strong>
                    <strong className={'num ' + (delta>0?'positive':delta<0?'negative':'')}>{delta>0?'+':''}{delta}</strong>
                  </summary>
                  <div className="duel-events">
                    {rows.length ? rows.map(d=><button key={d.event_id} type="button" onClick={()=>replay(d)} title="在 2D 回放中定位">{roundLabel(d.round_id)} · {d.attacker_id===player?'击杀':'阵亡'} · {d.weapon||'未知武器'} <span aria-hidden="true">↗</span></button>) : <span className="muted">没有击杀互换</span>}
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <div className="highlights-multi">
            <div className="multi-block">
              <div className="multi-block-head"><h4>多杀</h4><span>单回合击杀数，互不重复计数</span></div>
              <div className="multi-cards">
                {[2,3,4,5].map(n=>{const rows=multi.filter(r=>n===5?r.kills>=5:r.kills===n);return (
                  <article key={n}><span>{n===5?'5+':n} 杀</span><strong>{rows.length}<small> 回合</small></strong><div className="event-links">{rows.map(r=><button key={r.round_id} type="button" onClick={()=>replay(r)}>{roundLabel(r.round_id)} ↗</button>)}{!rows.length&&<small className="muted">暂无</small>}</div></article>
                );})}
              </div>
            </div>
            <div className="multi-block">
              <div className="multi-block-head"><h4>残局</h4><span>只剩自己、对面仍有人时记为一次残局</span></div>
              <details className="clutch-note"><summary>残局口径</summary><p>按当时敌人数分类。最终队伍赢下回合就算成功，包括下包后阵亡但炸弹爆炸获胜。1v3 打到 1v1 只算一次 1v3；同一时间步的死亡一起处理。</p></details>
              {unknown.length>0&&<details className="clutch-unknown"><summary>{unknown.length} / {ownRounds.length} 回合的残局数据不完整，未计入</summary><ul>{unknown.map(r=><li key={r.round_id}>{roundLabel(r.round_id)}：{r.reason}</li>)}</ul></details>}
              <div className="table-scroll">
                <table className="clutch-table">
                  <thead><tr><th>局面</th><th>成功 / 尝试</th><th>回合记录</th></tr></thead>
                  <tbody>{[1,2,3,4,5].map(n=>{const rows=clutches.filter(r=>r.opponents===n);return (
                    <tr key={n}><th>1v{n}</th><td>{unknown.length===ownRounds.length?'—':rows.filter(r=>r.outcome==='won').length + ' / ' + rows.length}</td><td><div className="event-links">{rows.map(r=><button className={r.outcome==='won'?'positive':''} key={r.round_id} type="button" onClick={()=>replay(r)}>{roundLabel(r.round_id)} · {r.outcome==='won'?'成功':r.outcome==='lost'?'失利':'胜负未知'} ↗</button>)}{!rows.length&&<span className="muted">{unknown.length===ownRounds.length?'数据不足':'暂无记录'}</span>}</div></td></tr>
                  );})}</tbody>
                </table>
              </div>
            </div>
          </div>
        )}
    </section>
  );
}
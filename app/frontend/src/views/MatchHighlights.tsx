import React from 'react';
import type {Obj, Result} from '../app/format';
import {L, useI18n} from '../i18n';
import {roundText} from '../components/analysis';
import './match-highlights.css';

type Props = {result: Result; player: string; roundId?: string; team?: string; onOpenDetails?:()=>void;
  tab?: string; onTab?:(tab:string)=>void;
  onReplay:(focus:{tick:number;round_id?:string;player_id?:string})=>void; onRerun:()=>void};

export default function MatchHighlights({result,player,roundId,team,onOpenDetails,tab,onTab,onReplay,onRerun}:Props) {
  const {lang} = useI18n();
  const T = (zh: string, en: string) => L(zh, en, lang);
  const details=result.modules.basic_stats?.details;
  const data=details?.highlights;
  const name=(id:string)=>result.players.find(p=>p.player_id===id)?.name || id;
  const roundLabel=(id:string)=>{const r=result.rounds.find(r=>r.round_id===id);return r ? roundText(r,lang) : id;};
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
  const clutchReasons: Record<string, string> = {
    '开局存活名单不完整': 'Incomplete starting roster',
    '死亡记录缺失或重复': 'Missing or duplicate death events',
    '阵营记录不一致': 'Inconsistent team observations',
    '攻击者状态不明': 'Unknown attacker state',
    '缺少回合结束时的存活状态': 'Missing alive state at round end',
    '存活状态与死亡记录不一致': 'Alive state and death events disagree',
  };
  const replay=(row:Obj)=>onReplay({tick:row.tick,round_id:row.round_id,player_id:player});

  const coverageAvailable = Array.isArray(data?.clutch_rounds) && Array.isArray(details?.round_stats);
  const knownRounds = new Set((data?.clutch_rounds || []).filter((r:Obj)=>r.known && ids.has(r.round_id)).map((r:Obj)=>r.round_id));
  const missingRounds = ids.size - knownRounds.size;
  const won = clutches.filter(r=>r.outcome==='won');
  const undecided = clutches.filter(r=>r.outcome!=='won' && r.outcome!=='lost');
  const examples = [won[0], clutches.find(r=>r.outcome==='lost'), undecided[0]].filter((row): row is Obj => row !== undefined);

  if (onOpenDetails) return <>
    <article className="clutch-finding">
      <strong>{T('最后一名队员存活时', 'When you were the last teammate alive')}</strong>
      {!coverageAvailable ? <p>{T('这份报告缺少残局判定范围。启用基础统计后重新分析可补齐。','Clutch coverage is missing. Re-analyze with Basic stats enabled.')}</p>
        : !ids.size ? <p>{T('这组筛选下没有正式参赛回合。','No official rounds played in this selection.')}</p>
        : <>
          <p>{T(`可判定 ${knownRounds.size} / ${ids.size} 回合`,`Assessable rounds: ${knownRounds.size} of ${ids.size}`)}
            {knownRounds.size>0 && T(`，进入残局 ${clutches.length} 次，赢下 ${won.length} 次`,`. Clutches: ${clutches.length}, won: ${won.length}`)}
            {missingRounds>0 && T(`，${missingRounds} 回合数据不足`,`. Incomplete rounds: ${missingRounds}`)}
            {undecided.length>0 && T(`，${undecided.length} 次胜负未知`,`. Unknown outcomes: ${undecided.length}`)}{T('。','.')}</p>
          <details><summary>{T('判定方法与回看片段','Method and replay clips')}</summary>
            <p>{T('正式回合中首次只剩该玩家、对手仍存活时记一次。按该回合最终胜方判定结果。同一 tick 的死亡同时处理。','Count the first time this player was alone against living opponents in each official round. Use the round winner for the outcome and apply deaths on the same tick together.')}</p>
            {unknown.map(r=><p key={r.round_id}>{roundLabel(r.round_id)} · {lang==='zh' ? r.reason : clutchReasons[r.reason] || 'Incomplete round data'}</p>)}
            {examples.map(r=><button type="button" key={r.round_id} onClick={()=>replay(r)}>{roundLabel(r.round_id)} · 1v{r.opponents} · {r.outcome==='won'?T('胜','Won'):r.outcome==='lost'?T('负','Lost'):T('胜负未知','Unknown')} · tick {r.tick} ↗</button>)}
          </details>
        </>}
    </article>
    <button type="button" className="open-match-details" onClick={onOpenDetails}>{T('在回放查看对位、多杀与残局','Review duels, multi-kills and clutches in replay')} ↗</button>
  </>;
  return <section className="highlights" aria-label={T('对位、多杀与残局', 'Duels, multi-kills and clutches')}>
      <div className="highlights-head">
        <div>
          <span className="eyebrow">Duels / Highlights</span>
          <h3>{T('对局细看', 'Match details')}</h3>
          <p>{player ? name(player) + ' · ' : ''}{roundId ? roundLabel(roundId) : T('全场', 'Whole match')}{team ? (String(team) === '2' ? ' · T' : ' · CT') : ''} · {T('全武器 · 正式计分回合', 'All weapons · Official scored rounds')}</p>
        </div>
        <div className="mini-seg" role="group" aria-label={T('对局细看内容', 'Match detail tabs')}>
          {[['duels',T('对位', 'Duels')],['highlights',T('多杀与残局', 'Multi-kills and clutches')]].map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>onTab?.(id)}>{label}</button>)}
        </div>
      </div>
      {!data ? <p className="highlights-empty">{T('旧报告还没有这些明细。', 'This report predates match details. ')}<button type="button" className="link" onClick={onRerun}>{T('重新分析', 'Re-analyse')}</button></p>
        : !player ? <p className="highlights-empty">{T('先选择一名玩家，查看他与每位对手的击杀互换、多杀和残局。', 'Select a player to view duels, multi-kills and clutches.')}</p>
        : !ownRounds.length ? <p className="muted">{T('该范围没有这名玩家的正式回合记录。', 'This player has no official rounds in the selected scope.')}</p>
        : tab === 'duels' ? (
          <div className="duel-table">
            <div className="duel-head"><span>{T('对手', 'Opponent')}</span><span className="num">{T('击杀对方', 'Kills')}</span><span className="num">{T('被其击杀', 'Deaths')}</span><span className="num">{T('净胜', 'Net')}</span></div>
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
                    {rows.length ? rows.map(d=><button key={d.event_id} type="button" onClick={()=>replay(d)} title={T('在 2D 回放中定位', 'Jump to 2D replay')}>{roundLabel(d.round_id)} · {d.attacker_id===player?T('击杀', 'Kill'):T('阵亡', 'Death')} · {d.weapon||T('未知武器', 'Unknown weapon')} <span aria-hidden="true">↗</span></button>) : <span className="muted">{T('没有击杀互换', 'No recorded kills or deaths against this opponent')}</span>}
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <div className="highlights-multi">
            <div className="multi-block">
              <div className="multi-block-head"><h4>{T('多杀', 'Multi-kills')}</h4><span>{T('单回合击杀数，互不重复计数', 'Kills per round, grouped by exact count')}</span></div>
              <div className="multi-cards">
                {[2,3,4,5].map(n=>{const rows=multi.filter(r=>n===5?r.kills>=5:r.kills===n);return (
                  <article key={n}><span>{n===5?'5+':n} {T('杀', 'kills')}</span><strong>{rows.length}<small> {T('回合', 'rounds')}</small></strong><div className="event-links">{rows.map(r=><button key={r.round_id} type="button" onClick={()=>replay(r)}>{roundLabel(r.round_id)} ↗</button>)}{!rows.length&&<small className="muted">{T('暂无', 'None')}</small>}</div></article>
                );})}
              </div>
            </div>
            <div className="multi-block">
              <div className="multi-block-head"><h4>{T('残局', 'Clutches')}</h4><span>{T('只剩自己、对面仍有人时记为一次残局', 'A clutch starts when you are the last teammate alive and at least one opponent remains.')}</span></div>
              <details className="clutch-note"><summary>{T('残局口径', 'How clutches are counted')}</summary><p>{T('按当时敌人数分类。最终队伍赢下回合就算成功，包括下包后阵亡但炸弹爆炸获胜。1v3 打到 1v1 只算一次 1v3；同一时间步的死亡一起处理。', 'The group uses the number of opponents alive when the clutch began. A round win counts even if you die after planting and the bomb detonates. A 1v3 that becomes a 1v1 counts once as a 1v3. Deaths on the same tick are processed together.')}</p></details>
              {unknown.length>0&&<details className="clutch-unknown"><summary>{unknown.length} / {ownRounds.length} {T('回合因数据不完整未计入', 'rounds excluded due to incomplete data')}</summary><ul>{unknown.map(r=><li key={r.round_id}>{roundLabel(r.round_id)} · {lang === 'zh' ? r.reason : clutchReasons[r.reason] || 'Incomplete clutch data'}</li>)}</ul></details>}
              <div className="table-scroll">
                <table className="clutch-table">
                  <thead><tr><th>{T('局面', 'Situation')}</th><th>{T('成功 / 尝试', 'Wins / attempts')}</th><th>{T('回合记录', 'Rounds')}</th></tr></thead>
                  <tbody>{[1,2,3,4,5].map(n=>{const rows=clutches.filter(r=>r.opponents===n);return (
                    <tr key={n}><th>1v{n}</th><td>{unknown.length===ownRounds.length?'—':rows.filter(r=>r.outcome==='won').length + ' / ' + rows.length}</td><td><div className="event-links">{rows.map(r=><button className={r.outcome==='won'?'positive':''} key={r.round_id} type="button" onClick={()=>replay(r)}>{roundLabel(r.round_id)} · {r.outcome==='won'?T('成功', 'Won'):r.outcome==='lost'?T('失利', 'Lost'):T('胜负未知', 'Unknown outcome')} ↗</button>)}{!rows.length&&<span className="muted">{unknown.length===ownRounds.length?T('数据不足', 'Insufficient data'):T('暂无记录', 'No records')}</span>}</div></td></tr>
                  );})}</tbody>
                </table>
              </div>
            </div>
          </div>
        )}
    </section>;
}
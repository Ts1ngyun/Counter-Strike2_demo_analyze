import type {Obj} from '../app/format';
import {roundCode} from '../components/analysis';
import {L, type Lang} from '../i18n';

export default function RoundScore({round, map, tick, lang}: {round?:Obj;map:string;tick:number;lang:Lang}) {
  if (!round) return null;
  const ended=round.complete && tick>=round.end_tick;
  const score=(ended?round.score_after_by_clan:round.score_before_by_clan) || {};
  const teams=round.team_names || {};
  return <div className="replay-scoreline">
    <div className="score-map"><strong>{map || '—'}</strong><span>{roundCode(round)}</span></div>
    <div className="score-sides" aria-label={ended?L('回合结束比分','Score after round',lang):L('回合开始比分','Score before round',lang)}>
      <span className="t-side"><i>T</i>{teams['2'] || '—'}</span><b>{score[teams['2']] ?? '—'}</b>
      <em>·</em><b>{score[teams['3']] ?? '—'}</b><span className="ct-side">{teams['3'] || '—'}<i>CT</i></span>
    </div>
    <small>{ended?L('回合结束','Round ended',lang):tick<round.live_tick?L('冻结时间','Freeze time',lang):L('进行中','Round live',lang)}</small>
  </div>;
}

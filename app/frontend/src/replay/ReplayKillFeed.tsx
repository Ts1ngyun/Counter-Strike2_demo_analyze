import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';

export default function ReplayKillFeed({deaths, tick, tickSeconds, lang}: {
  deaths: Obj[]; tick: number; tickSeconds?: number; lang: Lang;
}) {
  const recent = deaths.filter(e => e.tick <= tick && (tickSeconds && tickSeconds > 0 ? (tick - e.tick) * tickSeconds <= 4 : e.tick === tick)).slice(-3);
  if (!recent.length) return null;
  return <ol className="replay-kill-feed" aria-label={L('近期击杀','Recent eliminations',lang)}>
    {recent.map(e => <li key={e.event_id} title={'tick ' + e.tick}>
      <span data-team={e.attacker_team_num}>{e.attacker_name || L('未知来源','Unknown source',lang)}</span>
      <small>{e.weapon || L('死亡','Death',lang)}{e.headshot ? ' · HS' : ''}</small>
      <span data-team={e.user_team_num}>{e.user_name || L('未知玩家','Unknown player',lang)}</span>
    </li>)}
  </ol>;
}

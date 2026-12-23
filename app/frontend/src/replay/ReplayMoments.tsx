import React, {useMemo, useState} from 'react';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';
import Icon from '../ui/Icon';

type Props = {
  events: Obj[];
  tick: number;
  lang: Lang;
  canPlay: boolean;
  repeat: boolean;
  onRepeat: (value:boolean) => void;
  describe: (event: Obj) => string;
  onJump: (event: Obj) => void;
  onWatch: (event: Obj) => void;
};

const momentTypes = ['player_death', 'bomb_planted', 'bomb_defused', 'bomb_exploded', 'flashbang_detonate', 'hegrenade_detonate', 'smokegrenade_detonate', 'inferno_startburn'];

export default function ReplayMoments({events, tick, lang, canPlay, repeat, onRepeat, describe, onJump, onWatch}: Props) {
  const [chosenId, setChosenId] = useState('');
  const moments = useMemo(() => events.filter(event => momentTypes.includes(event.event_name)), [events]);
  const moment = moments.find(event => event.event_id === chosenId)
    || moments.find(event => event.tick >= tick) || moments[moments.length - 1];
  const before = moments.reduce<Obj|undefined>((last,e)=>e.tick<tick?e:last,undefined);
  const after = moments.find(e=>e.tick>tick);
  const step = (event?: Obj) => {if(event){setChosenId(event.event_id);onJump(event);}};
  if (!moment) return <p className="replay-moments-empty">{L('此回合没有已提取的关键事件。','No key events were extracted for this round.',lang)}</p>;
  return <div className="replay-moments">
    <label><span>{L('关键事件','Key event',lang)}</span>
      <select value={moment.event_id} onChange={e => {
        const event = moments.find(item => item.event_id === e.target.value);
        if (event) { setChosenId(event.event_id); onJump(event); }
      }}>{moments.map(event => <option key={event.event_id} value={event.event_id}>
        {event.tick} · {describe(event)}
      </option>)}</select>
    </label>
    <button type="button" disabled={!before} aria-label={L('上个关键事件','Previous key event',lang)} onClick={()=>step(before)}><Icon name="arrow-left" size={15}/></button>
    <button type="button" disabled={!after} aria-label={L('下个关键事件','Next key event',lang)} onClick={()=>step(after)}><Icon name="arrow-right" size={15}/></button>
    <label className="moment-loop"><input type="checkbox" checked={repeat} onChange={e=>onRepeat(e.target.checked)}/>
      {L('循环片段','Loop clip',lang)}</label>
    <button type="button" disabled={!canPlay} onClick={() => {setChosenId(moment.event_id); onWatch(moment);}}>
      <Icon name="play" size={15}/>{L('回看前 3 秒','Watch 3s lead-in',lang)}
    </button>
    <button type="button" onClick={() => {setChosenId(moment.event_id); onJump(moment);}}>
      {L('定位事件','Seek to event',lang)}
    </button>
  </div>;
}

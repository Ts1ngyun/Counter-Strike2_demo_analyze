import {useMemo} from 'react';
import type {Obj} from '../app/format';
import {tailSamples, type ProjectileData} from '../components/replay3d/scene';
import type {Layers, LayerId} from './TacticalLayers';

type Point = {x:number;y:number};
type Props = {
  layers:Layers; data:Obj|null; tick:number; sampleTick:number; selected:string; recent:Obj[];
  frames:Map<number,Obj[]>; project:(x:number,y:number)=>Point; onFloor:(z:unknown)=>boolean;
  tracks?:ProjectileData; describe:(e:Obj)=>string;
};
const kind:Record<string,LayerId> = {
  player_death:'kills',player_hurt:'damage',weapon_fire:'shots',smokegrenade_detonate:'smoke',
  flashbang_detonate:'flash',inferno_startburn:'fire',hegrenade_detonate:'he',
};
const colors:Partial<Record<LayerId,string>> = {
  kills:'#ff7675',damage:'#8ccaff',shots:'#ffab70',smoke:'#91d2cc',flash:'#fff4ab',fire:'#ff9865',he:'#e5a7ff',
};
const valid = (x:unknown):x is number => typeof x==='number' && Number.isFinite(x);
const sideTone = (s:Obj) => s.team_num===2?'#ffc577':s.team_num===3?'#7bc9ff':'#a9b4bd';

export default function TacticalOverlay({layers,data,tick,sampleTick,selected,recent,frames,project,onFloor,tracks,describe}:Props) {
  const density=layers.has('density'), deathHeat=layers.has('deathHeat');
  const cells = useMemo(()=>{
    const counts = new Map<string,{x:number;y:number;n:number}>();
    function add(x:unknown,y:unknown,z:unknown) {
      if(!valid(x)||!valid(y)||!onFloor(z)) return;
      const p=project(x,y);
      const cellX=Math.floor(p.x/22)*22, cellY=Math.floor(p.y/22)*22;
      const key=cellX+','+cellY, cell=counts.get(key) ?? {x:cellX,y:cellY,n:0};
      cell.n++; counts.set(key,cell);
    }
    if(density) for(const row of data?.states || []) {
      if(row.is_alive===true && (!selected || row.player_id===selected)) add(row.X,row.Y,row.Z);
    }
    return Array.from(counts.values());
  },[density,data,selected,project,onFloor]);
  const max=Math.max(1,...cells.map(c=>c.n));
  const paths = useMemo(()=>{
    if(!layers.has('paths') || !data?.tick_seconds || sampleTick<0) return [];
    const start=Math.max(data.start, sampleTick-Math.round(3/data.tick_seconds));
    const traces=new Map<string,{segments:string[];last:number;color:string}>();
    // The final stored frame may be off grid. A break in the samples or a floor
    // change starts a new segment instead of drawing through missing positions.
    const draw=(at:number)=>{
      for(const p of frames.get(at)||[]) {
        if(p.is_alive!==true || !valid(p.X)||!valid(p.Y)||!onFloor(p.Z)||(selected && p.player_id!==selected)) continue;
        const trace=traces.get(p.player_id) ?? {segments:[],last:-Infinity,color:sideTone(p)};
        const xy=project(p.X,p.Y);
        trace.segments.push((at-trace.last<=data.step?'L':'M')+xy.x.toFixed(1)+' '+xy.y.toFixed(1));
        trace.last=at; traces.set(p.player_id,trace);
      }
    };
    const first=data.start+Math.ceil((start-data.start)/data.step)*data.step;
    for(let t=first;t<=sampleTick;t+=data.step) draw(t);
    if((sampleTick-data.start)%data.step!==0) draw(sampleTick);
    return Array.from(traces);
  },[layers,data,sampleTick,selected,frames,project,onFloor]);
  const bomb = layers.has('bomb') && (data?.events as Obj[]|undefined)?.filter(e=>
    e.tick<=tick && ['bomb_planted','bomb_defused','bomb_exploded'].includes(e.event_name)).at(-1);
  const bombPos=bomb && bomb.event_name==='bomb_planted' && (valid(bomb.x)&&valid(bomb.y)?bomb:bomb.subject_position);
  const planted=bombPos && onFloor(bombPos.z) ? project(bombPos.x,bombPos.y) : null;
  return <g className="tactical-overlay" pointerEvents="none">
    {cells.map(c=><rect key={c.x+','+c.y} x={c.x} y={c.y} width="22" height="22" fill="#f9c957" opacity={.12+.63*Math.sqrt(c.n/max)}/>)}
    {deathHeat && (data?.events||[]).filter((e:Obj)=>e.event_name==='player_death' && (!selected || e.user_steamid===selected)).map((e:Obj)=>{
      const pos=e.subject_position;
      if(!pos || !onFloor(pos.z)) return null;
      const p=project(pos.x,pos.y);
      return <circle key={e.event_id} cx={p.x} cy={p.y} r="18" fill="#ff7971" fillOpacity=".28" stroke="#ff968b"/>;
    })}
    {paths.map(([id,path])=><path key={id} fill="none" d={path.segments.join(' ')} stroke={path.color} strokeWidth="4" opacity=".8"/>)}
    {layers.has('trajectory') && tracks?.status==='ready' && tracks.tracks.map(track=>{
      const tail=tailSamples(track,tick,data?.tick_seconds ? Math.round(.7/data.tick_seconds) : 0);
      const head=tail.at(-1);
      if(!head || !onFloor(head[3])) return null;
      const p=project(head[1],head[2]);
      let previous=false;
      const line=tail.map(([,x,y,z])=>{
        if(!onFloor(z)){previous=false; return '';}
        const dot=project(x,y), command=previous?'L':'M'; previous=true; return command+dot.x+' '+dot.y;
      }).join(' ');
      return <g key={track.entity_id+'-'+track.samples[0][0]}><path d={line} fill="none" stroke="#93edca" strokeWidth="4"/>
        <circle cx={p.x} cy={p.y} r="7" fill="#93edca"/></g>;
    })}
    {recent.map(e=>{
      const layer=kind[e.event_name];
      if(!layers.has(layer)) return null;
      const pos=valid(e.x)&&valid(e.y) ? e : e.subject_position;
      if(!pos || !onFloor(pos.z)) return null;
      const p=project(pos.x,pos.y), color=colors[layer];
      const attacker=layer==='kills' && e.attacker_position && onFloor(e.attacker_position.z) ? project(e.attacker_position.x,e.attacker_position.y) : null;
      return <g key={e.event_id}><title>{describe(e)}</title>
        {attacker && <line x1={attacker.x} y1={attacker.y} x2={p.x} y2={p.y} stroke={color} strokeDasharray="9 6" strokeWidth="4"/>}
        <circle cx={p.x} cy={p.y} r={layer==='shots'?8:18} fill="none" strokeWidth="3" stroke={color}/>
        {layer==='kills' && <path d={`M${p.x-7} ${p.y-7}l14 14m0 -14l-14 14`} stroke={color} strokeWidth="3"/>}
      </g>;
    })}
    {planted && <g transform={`translate(${planted.x} ${planted.y})`}><rect x="-16" y="-13" width="32" height="26" rx="4" fill="#ffdd42" stroke="#161913" strokeWidth="2"/>
      <text y="6" textAnchor="middle" fontSize="18" fontWeight="bold" fill="#151a16">C4</text></g>}
  </g>;
}

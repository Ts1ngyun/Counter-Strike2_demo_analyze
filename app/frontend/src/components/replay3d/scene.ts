import type {Obj} from '../../app/format';

export type Point = {x: number; y: number; z: number};
export type ScenePlayer = {
  id: string;
  name: string;
  position: Point;
  team: 2 | 3;
  alive: boolean | null;
  yaw: number | null;
  pitch: number | null;
  duck: number | null;
  hp: number | null;
  weapon: string | null;
};
export type Bounds = {min: Point; max: Point};
export type Scene = {
  map: {name: string; patch: string | null};
  bounds: Bounds;
  roundId: string;
  tick: number;
  sampleTick: number | null;
  tickSeconds: number | null;
  players: ScenePlayer[];
};
export const cameraModes = ['director','overview','tactical','follow','pov','engagement','projectile','event'] as const;
export type CameraMode = typeof cameraModes[number];
export type CameraAnchor = {key:string; position:Point; span:number; tick:number};

// Frame rows can arrive in a different order after an exact-tick lookup.
// Keep the selected slot even after death so stepping continues from that slot.
export function spectatorTargets(players: ScenePlayer[], selected: string, mode: CameraMode) {
  const order = players.filter(p => p.id === selected ||
    (p.alive === true && (mode !== 'pov' || p.yaw !== null)))
    .sort((a,b) => a.team - b.team || a.id.localeCompare(b.id));
  const index = order.findIndex(p => p.id === selected);
  if (index < 0) return {previous: order.at(-1), next: order.at(0)};
  if (order.length < 2) return {previous: undefined, next: undefined};
  return {
    previous: order.at(index - 1),
    next: order[(index + 1) % order.length],
  };
}

export const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const numberOrNull = (n: unknown) => finite(n) ? n : null;

export function replayScene(meta: Obj, roundId: string, tick: number, sampleTick: number | null, rows: Obj[]): Scene {
  const seen = new Set<string>();
  const players: ScenePlayer[] = [];
  for (const row of rows) {
    const {X, Y, Z, team_num, player_id, is_alive} = row;
    if (!player_id || !finite(X) || !finite(Y) || !finite(Z) || (team_num !== 2 && team_num !== 3)) continue;
    const id = String(player_id);
    if (seen.has(id)) continue;
    seen.add(id);
    players.push({
      id, name: String(row.name || id), position: {x: X, y: Y, z: Z}, team: team_num,
      alive: typeof is_alive === 'boolean' ? is_alive : null,
      yaw: numberOrNull(row.yaw), pitch: numberOrNull(row.pitch), duck: numberOrNull(row.duck_amount),
      hp: numberOrNull(row.health), weapon: typeof row.active_weapon_name === 'string' ? row.active_weapon_name : null,
    });
  }
  const b = meta.bounds;
  const bounds = b && [b.x_min,b.x_max,b.y_min,b.y_max,b.z_min,b.z_max].every(finite)
    && b.x_min <= b.x_max && b.y_min <= b.y_max && b.z_min <= b.z_max
    ? {min: {x: b.x_min, y: b.y_min, z: b.z_min}, max: {x: b.x_max, y: b.y_max, z: b.z_max}}
    : {min: {x: -2400, y: -2400, z: -100}, max: {x: 2400, y: 2400, z: 100}};
  return {roundId, tick, sampleTick, tickSeconds: numberOrNull(meta.tick_seconds), map: {name: meta.map_name || '', patch: meta.patch_version || null}, bounds, players};
}

export type SpatialEvent = {position: Point; color: number; source: 'event' | 'subject'; key: string};
export function spatialEvents(events: Obj[], tick: number): SpatialEvent[] {
  const marks: SpatialEvent[] = [];
  for (const e of events) {
    if (!finite(e.tick) || e.tick > tick) continue;
    const own = [e.x, e.y, e.z].every(finite);
    const position = own ? {x: e.x, y: e.y, z: e.z} : e.subject_position;
    if (!position || ![position.x, position.y, position.z].every(finite)) continue;
    const color = e.event_name === 'player_death' ? 0xff7268 :
      e.event_name === 'smokegrenade_detonate' ? 0x91d2cc :
      e.event_name === 'flashbang_detonate' ? 0xfff2ae : 0xffad53;
    marks.push({key: String(e.event_id), position, source: own ? 'event' : 'subject', color});
  }
  return marks;
}

export type ProjectileTrack = {
  entity_id: number;
  grenade_type: string;
  thrower_id: string | null;
  samples: [number, number, number, number][];
};
export type ProjectileData = {status: 'ready' | 'unavailable'; reason?: string; tracks: ProjectileTrack[]};
export function tailSamples(track: ProjectileTrack, tick: number, windowTicks: number) {
  const a = track.samples;
  if (!a.length || tick < a[0][0] || tick > a[a.length - 1][0]) return [];
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (a[mid][0] <= tick) lo = mid + 1; else hi = mid;
  }
  let first = lo - 1;
  while (first > 0 && a[first - 1][0] >= tick - windowTicks) first--;
  return a.slice(first, lo);
}

/** Locate the camera using observed event origins or actor feet at the event tick. */
export function observationAnchor(mode: CameraMode, events: Obj[], tracks: ProjectileTrack[], tick: number, player: string): CameraAnchor | null {
  if (mode === 'projectile') {
    const samples = tracks.map(track => ({track, sample:tailSamples(track,tick,0).at(-1)}))
      .filter(item => item.sample).sort((a,b) => Number(b.track.thrower_id === player)-Number(a.track.thrower_id === player)
        || b.track.samples[0][0]-a.track.samples[0][0] || a.track.entity_id-b.track.entity_id);
    const item = samples[0];
    if (!item?.sample) return null;
    const [at,x,y,z] = item.sample;
    return {key:'projectile/'+item.track.entity_id+'/'+item.track.samples[0][0],position:{x,y,z},span:260,tick:at};
  }
  if (mode !== 'engagement' && mode !== 'event') return null;
  for (let i=events.length-1;i>=0;i--) {
    const e=events[i];
    if (e.tick>tick) continue;
    const duel = e.event_name === 'player_death' || e.event_name === 'player_hurt';
    if (mode==='engagement' && !duel || mode==='event' && !duel && !/detonate|bomb_planted|bomb_defused|bomb_exploded|inferno_startburn/.test(e.event_name)) continue;
    const validPoint = (p:Obj | undefined):p is Point => !!p && [p.x,p.y,p.z].every(finite);
    const position = validPoint(e) ? e : e.subject_position;
    if (!validPoint(position)) continue;
    if (mode==='engagement') {
      const a=e.attacker_position;
      if (!validPoint(a) || !validPoint(e.subject_position)) continue;
      const b=e.subject_position;
      return {key:e.event_id, tick:e.tick, position:{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2},
        span:Math.max(280,Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*1.25)};
    }
    return {key:e.event_id,tick:e.tick,position,span:380};
  }
  return null;
}

// A cut list is deterministic in demo time, including after seeking or changing
// playback speed. Hold on the first usable observation through a burst of kills.
export type DirectorCut={mode:'event'|'engagement';anchor:CameraAnchor;end:number};
export function directorCuts(events:Obj[],tickSeconds:number|null,selected:string):DirectorCut[]{
  if(!tickSeconds || tickSeconds<=0)return [];
  const hold=Math.max(1,Math.round(2/tickSeconds));
  const relevant=events.filter(e=>finite(e.tick) && (
    e.event_name==='player_death' && (!selected || [e.attacker_steamid,e.user_steamid].includes(selected)) ||
    ['bomb_planted','bomb_defused','bomb_exploded'].includes(e.event_name)
  )).sort((a,b)=>a.tick-b.tick);
  const cuts:DirectorCut[]=[];
  for(const event of relevant){
    if(cuts.length && cuts[cuts.length-1].end>event.tick)continue;
    const duel=event.event_name==='player_death' && observationAnchor('engagement',[event],[],event.tick,selected);
    const anchor=duel || observationAnchor('event',[event],[],event.tick,selected);
    if(anchor)cuts.push({anchor,mode:duel?'engagement':'event',end:event.tick+hold});
  }
  return cuts;
}

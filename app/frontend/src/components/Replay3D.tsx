import React from 'react';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';

type WorldPoint = {x: number; y: number; z: number};
type PlayerEntity = {id: string; name: string; position: WorldPoint; team: 2 | 3; alive: boolean | null};

type ReplayScene = {
  roundId: string;
  tick: number;
  sampleTick: number | null;
  map: {name: string; patch: string | null; geometry: 'unavailable'};
  players: PlayerEntity[];
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function replayScene(meta: Obj, roundId: string, tick: number, sampleTick: number | null, rows: Obj[]): ReplayScene {
  const players: PlayerEntity[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const {X, Y, Z, team_num, player_id, name, is_alive} = row;
    if (!player_id || !finite(X) || !finite(Y) || !finite(Z) || (team_num !== 2 && team_num !== 3)) continue;
    const id = String(player_id);
    if (seen.has(id)) continue;
    seen.add(id);
    players.push({id, name: name || id, position: {x: X, y: Y, z: Z}, team: team_num, alive: typeof is_alive === 'boolean' ? is_alive : null});
  }
  return {roundId, tick, sampleTick, map: {name: meta.map_name || '', patch: meta.patch_version || null, geometry: 'unavailable'}, players};
}

type RendererProps = {scene: ReplayScene; selected: string; label: string};

function CoordinateRenderer({scene, selected, label}: RendererProps) {
  const points = scene.players.map(({position: {x, y, z}, ...entity}) => ({
    ...entity, u: (x - y) / Math.SQRT2, v: (x + y) * 0.35 - z * 0.87, z,
  }));
  const us = points.map(p => p.u), vs = points.map(p => p.v);
  const minU = Math.min(...us), maxU = Math.max(...us);
  const minV = Math.min(...vs), maxV = Math.max(...vs);
  const scale = Math.min(480 / Math.max(256, maxU - minU), 220 / Math.max(256, maxV - minV));
  return <svg className="replay-coordinate-preview" viewBox="0 0 600 300" role="img" aria-label={label}>
    <path d="M 40 256 l 24 12 M 40 256 l -24 12 M 40 256 v -26" stroke="#a6b6c7" fill="none" />
    <text x="67" y="273" fill="#a6b6c7" fontSize="12">X</text>
    <text x="7" y="273" fill="#a6b6c7" fontSize="12">Y</text>
    <text x="36" y="224" fill="#a6b6c7" fontSize="12">Z</text>
    {points.map(p => {
      const x = 300 + (p.u - (minU + maxU) / 2) * scale;
      const y = 150 + (p.v - (minV + maxV) / 2) * scale;
      const color = p.team === 2 ? '#f6c477' : '#71c6ff';
      return <g key={p.id} transform={`translate(${x} ${y})`} opacity={p.alive === false || (selected && selected !== p.id) ? 0.45 : 1}>
        <title>{p.name} · Z {p.z.toFixed(0)}</title>
        <circle r="5" fill={color} stroke={selected === p.id ? '#fff' : '#101b27'} strokeWidth="2" />
        {selected === p.id && <text x="9" y="-7" fill={color} fontSize="14" stroke="#101b27" strokeWidth="3" paintOrder="stroke">{p.name}</text>}
      </g>;
    })}
  </svg>;
}

export default function Replay3D({scene, selected, busy, lang}: {scene: ReplayScene; selected: string; busy: boolean; lang: Lang}) {
  return <section className="panel replay-coordinate-panel" aria-labelledby="replay-coordinate-title">
    <h2 id="replay-coordinate-title">{L('实验性坐标预览', 'Experimental coordinate preview', lang)}</h2>
    <p>{L('斜视投影会随当前样本自动缩放。标记来自录像的 X、Y、Z 坐标。', 'The oblique view fits each sample. Markers use recorded X, Y and Z coordinates.', lang)}</p>
    <p className="muted">{scene.map.name || '—'} · {L('录像补丁', 'Demo patch', lang)} {scene.map.patch || '—'} · {L('地图网格与 3D 场景渲染器尚未接入', 'Map geometry and the 3D scene renderer are pending', lang)}</p>
    {busy ? <p role="status">{L('正在加载此回合…', 'Loading round…', lang)}</p>
      : scene.players.length ? <>
        <CoordinateRenderer scene={scene} selected={selected} label={L('玩家世界坐标斜视投影', 'Oblique projection of player world coordinates', lang)} />
        <p className="muted">{L('显示样本 tick', 'Displayed sample tick', lang)} {scene.sampleTick ?? '—'} · {L('当前 tick', 'Requested tick', lang)} {scene.tick}</p>
      </> : <p role="status">{L('当前时间步没有可投影的玩家坐标。', 'No player coordinates are available at this tick.', lang)}</p>}
  </section>;
}

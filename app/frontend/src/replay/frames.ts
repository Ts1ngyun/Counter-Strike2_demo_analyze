import type {Obj} from '../app/format';

/** Expand once per response so the map, evidence list and scene use one shared round. */
export function unpackFrames(packet: Obj): Obj {
  if (packet.encoding !== 'replay-rows-v1') return packet;
  const {actors, columns, rows, ...meta} = packet;
  const states = rows.map((row: unknown[]) => {
    const [player_id, name] = actors[row[0] as number];
    const state: Obj = {player_id, name, round_id: meta.round_id};
    for (let i = 0; i < columns.length; i++) state[columns[i]] = row[i + 1];
    return state;
  });
  return {...meta, states};
}

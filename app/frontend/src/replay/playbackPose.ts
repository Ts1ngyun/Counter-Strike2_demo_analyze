import type {Obj} from '../app/format';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Positions between observations are for moving the 3D playhead only. */
export function blendPoses(before: Obj[], after: Obj[], tick: number, secondsPerTick: number, maxStep: number) {
  const start = before[0]?.tick;
  const end = after[0]?.tick;
  const duration = (end - start) * secondsPerTick;
  if (!(start < tick && tick < end && end - start <= maxStep && duration > 0 && duration <= .25))
    return {rows: before, endTick: undefined};
  const fraction = (tick - start) / (end - start);
  const following = new Map(after.map(row => [row.player_id, row]));
  let blended = false;
  const rows = before.map(a => {
    const b = following.get(a.player_id);
    if (!b || a.is_alive !== true || b.is_alive !== true || a.team_num !== b.team_num ||
        ![a.X, a.Y, a.Z, b.X, b.Y, b.Z].every(finite)) return a;
    // A teleport or reset should snap to the next observed state.
    if (Math.hypot(b.X - a.X, b.Y - a.Y, b.Z - a.Z) > 16 + 2048 * duration) return a;
    const lerp = (from: number, to: number) => from + (to - from) * fraction;
    const row: Obj = {...a, X: lerp(a.X, b.X), Y: lerp(a.Y, b.Y), Z: lerp(a.Z, b.Z)};
    if (finite(a.yaw) && finite(b.yaw)) row.yaw = a.yaw + ((b.yaw - a.yaw + 540) % 360 - 180) * fraction;
    if (finite(a.pitch) && finite(b.pitch)) row.pitch = lerp(a.pitch, b.pitch);
    if (finite(a.duck_amount) && finite(b.duck_amount)) row.duck_amount = lerp(a.duck_amount, b.duck_amount);
    blended = true;
    return row;
  });
  return {rows: blended ? rows : before, endTick: blended ? end : undefined};
}

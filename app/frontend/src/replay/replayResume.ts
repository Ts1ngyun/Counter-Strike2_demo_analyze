import {cameraModes, type CameraMode} from '../components/replay3d/scene';

export type ReplayResume = {
  jobId: string; round: string; tick: number; player: string;
  speed: number; panel: '2d' | '3d'; camera: CameraMode; updatedAt: number;
};

const key = 'demo-lab.replay-positions.v1';
export const playbackSpeeds = [.25, .5, 1, 2, 4];
export {cameraModes};

function entries(): ReplayResume[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter(r => r && typeof r.jobId === 'string' && typeof r.player === 'string'
      && typeof r.round === 'string' && r.round.length && Number.isSafeInteger(r.tick) && r.tick >= 0
      && playbackSpeeds.includes(r.speed) && ['2d','3d'].includes(r.panel)
      && cameraModes.includes(r.camera) && Number.isFinite(r.updatedAt));
  } catch { return []; }
}

export function readReplayResume(jobId?: string): ReplayResume | null {
  return entries().find(row => jobId === undefined || row.jobId === jobId) || null;
}

export function saveReplayResume(position: Omit<ReplayResume, 'updatedAt'>) {
  try {
    const rows = entries().filter(r => r.jobId !== position.jobId);
    localStorage.setItem(key, JSON.stringify([{...position, updatedAt: Date.now()}, ...rows.slice(0, 29)]));
  } catch { /* Playback remains available if browser storage is disabled or full. */ }
}

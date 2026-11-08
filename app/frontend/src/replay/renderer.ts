/** Reserved adapter for a future 3D replay renderer.
 *
 * The current build has no 3D scene geometry, visibility reconstruction or
 * renderer dependency. This interface exists so a renderer can be added
 * without changing the replay data contract. It deliberately has no fake
 * implementation: create3DRenderer reports unsupported.
 */
export type Vec3 = {x: number; y: number; z: number};
export type ReplayScenePlayer = {
  playerId: string;
  name: string;
  team: 2 | 3 | null;
  position: Vec3 | null;
  yaw: number | null;
  pitch: number | null;
  alive: boolean | null;
  health: number | null;
  weapon: string | null;
};
export type ReplaySceneFrame = {
  tick: number;
  players: ReplayScenePlayer[];
  events: Array<{tick: number; kind: string; position: Vec3 | null; label: string}>;
};
export type ReplayScene = {
  mapName: string | null;
  tickSeconds: number | null;
  bounds: {xMin: number; xMax: number; yMin: number; yMax: number; zMin?: number; zMax?: number} | null;
  frames: ReplaySceneFrame[];
};
export interface ReplayRenderer3D {
  readonly kind: 'webgl' | 'webgpu' | 'canvas3d';
  mount(host: HTMLElement, scene: ReplayScene): Promise<void>;
  seek(tick: number): void;
  render(): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
export class UnsupportedRendererError extends Error {
  constructor(message: string) { super(message); this.name = 'UnsupportedRendererError'; }
}
export function is3DRendererAvailable(): boolean { return false; }
export async function create3DRenderer(): Promise<ReplayRenderer3D> {
  throw new UnsupportedRendererError('No 3D scene provider or renderer is packaged; 3D replay is intentionally disabled.');
}

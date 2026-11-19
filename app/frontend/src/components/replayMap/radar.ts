import * as THREE from 'three';

type Overview = {pos_x: number; pos_y: number; scale: number; verticalsections?: {lower?: {AltitudeMax: string}}};
type OverviewIndex = Record<string, Overview>;
let index: Promise<OverviewIndex> | null = null;

export async function getRadar(name: string) {
  if (!name || name === 'rush_001' || !/^[a-z0-9_-]+$/.test(name)) return null;
  if (!index) index = fetch('/maps/map_data.json').then(async r => {
    if (!r.ok) throw new Error('overview');
    return await r.json() as OverviewIndex;
  }).catch(e => { index = null; throw e; });
  const radar = (await index)[name];
  if (!Object.hasOwn(await index, name) || !radar || !Number.isFinite(radar.pos_x) || !Number.isFinite(radar.pos_y) || !(radar.scale > 0)) return null;
  return radar;
}

export async function getRadarBounds(name: string) {
  const radar = await getRadar(name);
  if (!radar) return null;
  const width = radar.scale * 1024;
  return {xMin: radar.pos_x, xMax: radar.pos_x + width, yMin: radar.pos_y - width, yMax: radar.pos_y};
}


export async function radarSurface(name: string, radar: Overview, lower: boolean) {
  const texture = await new THREE.TextureLoader().loadAsync('/maps/' + name + (lower ? '_lower' : '') + '.png');
  texture.colorSpace = THREE.SRGBColorSpace;
  const size = radar.scale * 1024;
  const geometry = new THREE.PlaneGeometry(size, size);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({map: texture, color: 0xb8bdc2, transparent: true,
    opacity: 0.89, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: false});
  const surface = new THREE.Mesh(geometry, material);
  surface.position.set(radar.pos_x + size / 2, 0, -radar.pos_y + size / 2);
  return surface;
}

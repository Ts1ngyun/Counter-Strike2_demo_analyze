import * as T from 'three';
import type { Sky } from './look';
const horizon = {
  studio: ['#23333f', '#a9bbb8', '#313938'],
  night: ['#091126', '#495575', '#171d25'],
  dusk: ['#313252', '#efb382', '#4a4140'],
} as const;
export function backdrop(sky: Sky, panorama: string | undefined, refresh: () => void) {
  if (sky === 'panorama' && panorama) {
    const texture = new T.TextureLoader().load(panorama, refresh);
    texture.mapping = T.EquirectangularReflectionMapping;
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }
  if (sky === 'green' || sky === 'black') return new T.Color(sky === 'green' ? 0x00ff00 : 0x000000);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const [zenith, line, ground] = horizon[sky === 'panorama' ? 'studio' : sky];
  const ramp = ctx.createLinearGradient(0, 0, 0, 256);
  ramp.addColorStop(0, zenith);
  ramp.addColorStop(0.48, line);
  ramp.addColorStop(0.62, ground);
  ctx.fillStyle = ramp;
  ctx.fillRect(0, 0, 512, 256);
  const tex = new T.CanvasTexture(c);
  tex.mapping = T.EquirectangularReflectionMapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export async function panoramaImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw Error('format');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width !== bitmap.height * 2 || bitmap.width > 8192) throw Error('dimensions');
    const c = document.createElement('canvas');
    c.width = Math.min(bitmap.width, 1024);
    c.height = c.width / 2;
    c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.84);
  } finally {
    bitmap.close();
  }
}

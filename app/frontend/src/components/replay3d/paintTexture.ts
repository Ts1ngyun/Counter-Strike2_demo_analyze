import * as T from 'three';
import { plain, type Paint } from './look';
export const finishColors = {
  graphite: '#566368',
  copper: '#d57752',
  glacier: '#5bb5cd',
  signal: '#dac735',
};

// Only materials used by the current subjects survive a frame. Actors and the
// close-up view share textures, including a single decode of each custom decal.
export class PaintLibrary {
  private cached = new Map<
    Paint,
    { mat: T.MeshStandardMaterial; tex: T.CanvasTexture; live: boolean }
  >();
  private used = new Set<Paint>();
  constructor(private refresh: () => void) {}
  get(paint: Paint = plain) {
    this.used.add(paint);
    const old = this.cached.get(paint);
    if (old) return old.mat;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = paint.tint || finishColors[paint.finish];
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(12,23,29,.17)';
    for (let x = -64; x < 300; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 44, 0);
      ctx.lineTo(x + 12, 64);
      ctx.fill();
    }
    const tx = new T.CanvasTexture(c);
    tx.colorSpace = T.SRGBColorSpace;
    const mat = new T.MeshStandardMaterial({ map: tx, roughness: 0.58, metalness: 0.18 });
    const item = { mat, tex: tx, live: true };
    this.cached.set(paint, item);
    const x = 40 + 176 * (paint.offset ?? 0.52);
    ctx.translate(x, 32);
    ctx.rotate(((paint.angle ?? 0) * Math.PI) / 180);
    ctx.fillStyle = '#fff3c9';
    if (paint.decal === 'stripe') {
      ctx.transform(1, 0, -0.38, 1, 0, 0);
      ctx.fillRect(-15, -21, 9, 42);
      ctx.fillRect(2, -21, 9, 42);
    } else if (paint.decal === 'diamond') {
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-14, -14, 28, 28);
    } else if (paint.decal === 'cross') {
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-19, -5, 38, 10);
      ctx.fillRect(-5, -19, 10, 38);
    } else if (paint.decal === 'custom' && paint.image) {
      const img = new Image();
      img.onload = () => {
        if (item.live) {
          ctx.drawImage(img, -24, -24, 48, 48);
          tx.needsUpdate = true;
          this.refresh();
        }
      };
      img.src = paint.image;
    }
    return mat;
  }
  sweep() {
    for (const [key, item] of this.cached)
      if (!this.used.has(key)) {
        item.live = false;
        item.tex.dispose();
        item.mat.dispose();
        this.cached.delete(key);
      }
    this.used.clear();
  }
  dispose() {
    this.used.clear();
    this.sweep();
  }
}

export async function stickerImage(file: File) {
  if (file.size > 2 * 1024 * 1024 || file.type !== 'image/png') throw Error('format');
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  if (
    header.byteLength !== 24 ||
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(16) > 2048 ||
    header.getUint32(20) > 2048
  )
    throw Error('dimensions');
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const scale = 96 / Math.max(bitmap.width, bitmap.height),
      w = bitmap.width * scale,
      h = bitmap.height * scale;
    c.getContext('2d')!.drawImage(bitmap, (96 - w) / 2, (96 - h) / 2, w, h);
    return c.toDataURL('image/png');
  } finally {
    bitmap.close();
  }
}

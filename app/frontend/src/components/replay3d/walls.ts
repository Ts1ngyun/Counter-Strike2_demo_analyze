import * as T from 'three';

// Static collision vertices are already in scene space. Bucket triangle bounds in the
// horizontal map plane once. A chase-camera query visits only cells the ray crosses.
const CELL = 192;
const cellKey = (x: number, z: number) => x + ',' + z;
export class WallIndex {
  private cells = new Map<string,number[]>();
  private broad: number[] = [];
  private pos: T.BufferAttribute | T.InterleavedBufferAttribute;
  private ids: T.BufferAttribute;
  private tested: Uint32Array;
  private serial = 0;
  private a = new T.Vector3();
  private b = new T.Vector3();
  private c = new T.Vector3();
  private point = new T.Vector3();
  private ray = new T.Ray();

  constructor(geometry: T.BufferGeometry) {
    this.pos = geometry.getAttribute('position');
    this.ids = geometry.getIndex()!;
    this.tested = new Uint32Array(this.ids.count / 3);
    for (let base = 0; base < this.ids.count; base += 3) {
      const i = this.ids.getX(base), j = this.ids.getX(base+1), k = this.ids.getX(base+2);
      const xs = [this.pos.getX(i),this.pos.getX(j),this.pos.getX(k)];
      const zs = [this.pos.getZ(i),this.pos.getZ(j),this.pos.getZ(k)];
      const left = Math.floor(Math.min(...xs)/CELL), right = Math.floor(Math.max(...xs)/CELL);
      const top = Math.floor(Math.min(...zs)/CELL), bottom = Math.floor(Math.max(...zs)/CELL);
      if (![left,right,top,bottom].every(Number.isSafeInteger) || (right-left+1)*(bottom-top+1) > 36) {this.broad.push(base); continue;}
      for (let x = left; x<=right; x++) for (let z = top; z<=bottom; z++) {
        const key = cellKey(x,z);
        let bin = this.cells.get(key);
        if (!bin) {bin = []; this.cells.set(key,bin);}
        bin.push(base);
      }
    }
  }

  clearance(origin: T.Vector3, direction: T.Vector3, far: number, cutHeight: number) {
    let nearest = far;
    this.serial = (this.serial+1) >>> 0;
    if (!this.serial) {this.tested.fill(0); this.serial = 1;}
    this.ray.set(origin,direction);
    const test = (bin?: number[]) => {
      if (!bin) return;
      for (const base of bin) {
        const face = base / 3;
        if (this.tested[face] === this.serial) continue;
        this.tested[face] = this.serial;
        this.a.fromBufferAttribute(this.pos,this.ids.getX(base));
        this.b.fromBufferAttribute(this.pos,this.ids.getX(base+1));
        this.c.fromBufferAttribute(this.pos,this.ids.getX(base+2));
        if (!this.ray.intersectTriangle(this.a,this.b,this.c,false,this.point) || this.point.y > cutHeight) continue;
        const d = origin.distanceTo(this.point);
        if (d >= 1 && d < nearest) nearest = d;
      }
    };
    test(this.broad);
    let x = Math.floor(origin.x/CELL), z = Math.floor(origin.z/CELL);
    const dx = Math.sign(direction.x), dz = Math.sign(direction.z);
    let crossX = dx ? ((x+(dx>0 ? 1 : 0))*CELL-origin.x)/direction.x : Infinity;
    let crossZ = dz ? ((z+(dz>0 ? 1 : 0))*CELL-origin.z)/direction.z : Infinity;
    const stepX = dx ? CELL/Math.abs(direction.x) : Infinity, stepZ = dz ? CELL/Math.abs(direction.z) : Infinity;
    for (;;) {
      test(this.cells.get(cellKey(x,z)));
      if (Math.min(crossX,crossZ) >= nearest) break;
      if (crossX < crossZ) {x += dx; crossX += stepX;}
      else {z += dz; crossZ += stepZ;}
    }
    return nearest < far ? Math.max(0,nearest-9) : far;
  }
}

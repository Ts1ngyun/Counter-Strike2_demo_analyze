import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PaintLibrary } from './paintTexture';
import { plain, weaponClass, type Paint } from './look';

// Original, shared low-poly props. Silhouettes distinguish two recorded equipment classes.
export class PropLibrary {
  private box = new RoundedBoxGeometry(1, 1, 1, 1, 0.11);
  private base = new T.MeshStandardMaterial({ color: 0x273238, roughness: 0.78 });
  readonly paints: PaintLibrary;
  constructor(refresh: () => void) {
    this.paints = new PaintLibrary(refresh);
  }
  private glove = new T.MeshStandardMaterial({ color: 0x393e3b, roughness: 0.93 });
  private sleeves = [
    new T.MeshStandardMaterial({ color: 0x8d7753 }),
    new T.MeshStandardMaterial({ color: 0x4a6070 }),
  ];
  make(firstPerson = false) {
    const group = new T.Group();
    const piece = (
      x: number,
      y: number,
      width: number,
      height: number,
      depth: number,
      material: T.Material,
    ) => {
      const mesh = new T.Mesh(this.box, material);
      mesh.position.set(x, y, 0);
      mesh.scale.set(width, height, depth);
      group.add(mesh);
      return mesh;
    };
    const body = piece(4, 0, 15, 3.6, 3.5, this.base);
    const tip = piece(16, 0.6, 12, 1.4, 1.4, this.base);
    const tail = piece(-7, -0.8, 8, 3.4, 2.5, this.base);
    piece(0, -2.6, 3, 4, 2.6, this.base).rotation.z = -0.17;
    const trim = piece(2, 1.85, 11, 0.6, 3.7, this.base);
    const sleeve = firstPerson ? piece(-12, -8, 17, 5.8, 6.1, this.sleeves[1]) : null;
    if (sleeve) {
      sleeve.rotation.z = 0.32;
      sleeve.position.z = 2;
    }
    if (firstPerson) {
      const grip = piece(-2.8, -4.2, 7.8, 4.8, 4.6, this.glove);
      grip.rotation.z = 0.24;
      grip.position.z = 1;
    }
    const update = (weapon: string | null, paint: Paint = plain, team?: number) => {
      const kind = weaponClass(weapon);
      group.visible = !!kind;
      if (!kind) return;
      tip.visible = tail.visible = kind === 'long';
      body.scale.x = kind === 'long' ? 15 : 10;
      trim.scale.x = kind === 'long' ? 12 : 8;
      if (sleeve) sleeve.material = this.sleeves[team === 2 ? 0 : 1];
      body.material = this.paints.get(paint);
    };
    return { group, update };
  }
  dispose() {
    this.box.dispose();
    this.base.dispose();
    this.glove.dispose();
    this.sleeves.forEach((m) => m.dispose());
    this.paints.dispose();
  }
}

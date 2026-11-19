import * as T from 'three';
import type {ScenePlayer} from './scene';

const amber = 0xffbc5a, blue = 0x66c9ff;
export const sideColor = (team: 2 | 3) => team === 2 ? amber : blue;

// Shared primitives. Rig joints are schematic. A demo sample supplies the feet, stance and view.
// Y is up in Three; avatars face +X at Source yaw zero.
export class ActorKit {
  readonly box = new T.BoxGeometry(1, 1, 1);
  readonly helmet = new T.SphereGeometry(1, 12, 8);
  readonly limb = new T.CylinderGeometry(1, .82, 1, 8);
  readonly arrow = new T.ConeGeometry(6, 15, 3);
  readonly ring = new T.RingGeometry(15, 18, 36);
  readonly t = new T.MeshStandardMaterial({color: 0xcca05f, roughness: .85});
  readonly ct = new T.MeshStandardMaterial({color: 0x648eaa, roughness: .85});
  readonly vest = new T.MeshStandardMaterial({color: 0x536269});
  readonly boots = new T.MeshStandardMaterial({color: 0x313e43});
  readonly gear = new T.MeshStandardMaterial({color: 0x82928e});
  readonly visor = new T.MeshStandardMaterial({color: 0x354247, metalness: .30, roughness: .4});
  readonly chosen = new T.MeshBasicMaterial({color: 0xffde58, side: T.DoubleSide});
  readonly dead = new T.MeshBasicMaterial({color: 0xa7aeb5});
  readonly tMark = new T.MeshBasicMaterial({color: amber, side: T.DoubleSide});
  readonly ctMark = new T.MeshBasicMaterial({color: blue, side: T.DoubleSide});

  make() {
    const group = new T.Group(), torso = new T.Group(), legs = new T.Group(), marker = new T.Group();
    const part = (parent: T.Group, geo: T.BufferGeometry, mat: T.Material, xyz: number[], size: number[]) => {
      const mesh = new T.Mesh(geo, mat);
      mesh.position.set(xyz[0], xyz[1], xyz[2]);
      mesh.scale.set(size[0], size[1], size[2]);
      parent.add(mesh);
      return mesh;
    };
    const cylinder = (node: T.Group, mat: T.Material, a: number[], b: number[], r: number) => {
      const va = new T.Vector3(...a), vb = new T.Vector3(...b);
      const delta = vb.clone().sub(va);
      const m = part(node, this.limb, mat, va.add(vb).multiplyScalar(.5).toArray(),[r,delta.length(),r]);
      m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize());
      return m;
    };
    const cloth: T.Mesh[] = [];
    for (const side of [-1,1]) {
      const z = side*5.7, stride = side*2.5;
      const hip = [0,34,z], knee = [3+stride,18,z+side], ankle = [stride-2,5,z+side*2];
      cloth.push(cylinder(legs,this.ct,knee,hip,5));
      cylinder(legs,this.vest,ankle,knee,4);
      part(legs,this.helmet,this.gear,knee,[4.7,5,4.6]);
      part(legs,this.helmet,this.boots,[stride,3,z+side*2],[7,4,4.2]);
    }
    part(torso,this.helmet,this.vest,[-1,44,0],[8.5,13,11.5]);
    part(torso,this.limb,this.boots,[0,34,0],[8.1,4.2,10]);
    // Separate vest plates and pack give the standing silhouette a front and a back.
    part(torso,this.box,this.gear,[6.7,46,0],[3.4,11,14]);
    part(torso,this.helmet,this.boots,[-7.5,45,0],[4.8,9.8,8.2]);
    part(torso,this.box,this.gear,[-10.6,46,0],[1.3,3.5,12.5]);
    const headJoint = new T.Group(); headJoint.position.set(1,62,0); torso.add(headJoint);
    part(headJoint,this.helmet,this.vest,[0,0,0],[6.8,7.9,6.4]);
    cloth.push(part(headJoint,this.helmet,this.ct,[-.6,3,0],[7.5,5.7,7]));
    const face = part(headJoint,this.helmet,this.visor,[5.5,.8,0],[2.7,2.6,6.1]);
    for (const side of [-1,1]) {
      const shoulder = [0,52,side*10], elbow=[side<0 ? 3.2 : 4.4,41,side*12], hand=[side<0 ? 14.5 : 10,46,side*4];
      cloth.push(part(torso,this.helmet,this.ct,shoulder,[5,5.4,5]));
      cloth.push(cylinder(torso,this.ct,elbow,shoulder,3.8));
      cylinder(torso,this.vest,elbow,hand,3);
      part(torso,this.helmet,this.boots,hand,[3.6,3,3]);
    }
    const heading = part(torso, this.arrow,this.ctMark,[28,52,0],[.55,.6,.55]);
    heading.rotation.z = -Math.PI / 2;
    const ring = part(marker, this.ring, this.chosen, [0, 1.5, 0], [1,1,1]);
    ring.rotation.x = -Math.PI / 2;
    const cross = new T.Group();
    for (const angle of [-Math.PI / 4, Math.PI / 4]) {
      const bar = part(cross, this.box, this.dead, [0, 3, 0], [5, 4, 32]); bar.rotation.y = angle;
    }
    group.add(legs, torso, marker, cross);
    const update = (p: ScenePlayer, selected: boolean) => {
      group.position.set(p.position.x,p.position.z,-p.position.y);
      group.rotation.y = T.MathUtils.degToRad(p.yaw ?? 0);
      for (const piece of cloth) piece.material = p.team === 2 ? this.t : this.ct;
      headJoint.rotation.z = -T.MathUtils.degToRad(T.MathUtils.clamp(p.pitch ?? 0,-60,60));
      heading.material = p.team === 2 ? this.tMark : this.ctMark;
      heading.visible = face.visible = p.yaw !== null;
      const duck = T.MathUtils.clamp(p.duck ?? 0, 0, 1);
      legs.scale.y = 1 - .48 * duck;
      torso.position.y = -15 * duck;
      torso.rotation.z = -.07 * duck;
      torso.visible = legs.visible = p.alive !== false;
      cross.visible = p.alive === false;
      ring.visible = selected;
    };
    return {group, update};
  }

  dispose() {
    for (const value of Object.values(this)) value.dispose();
  }
}

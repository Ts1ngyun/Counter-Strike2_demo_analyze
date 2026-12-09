import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import type {PropLibrary} from './props';
import type {Paint} from './look';
import type {ScenePlayer} from './scene';

const amber = 0xffbc5a, blue = 0x66c9ff;
export const sideColor = (team: 2 | 3) => team === 2 ? amber : blue;

// Shared primitives. Rig joints are schematic. A demo sample supplies the feet, stance and view.
// Y is up in Three; avatars face +X at Source yaw zero.
export class ActorKit {
  readonly box = new T.BoxGeometry(1, 1, 1);
  readonly helmet = new T.SphereGeometry(1, 10, 6);
  readonly plate = new RoundedBoxGeometry(1,1,1,1,.16);
  readonly limb = new T.CylinderGeometry(1, .82, 1, 8);
  readonly arrow = new T.ConeGeometry(6, 15, 3);
  readonly ring = new T.RingGeometry(15, 18, 36);
  readonly t = new T.MeshStandardMaterial({color: 0xc29a57, roughness: .9, flatShading:true});
  readonly ct = new T.MeshStandardMaterial({color: 0x456781, roughness: .9, flatShading:true});
  readonly vest = new T.MeshStandardMaterial({color: 0x37454b, roughness:.91});
  readonly boots = new T.MeshStandardMaterial({color: 0x313e43});
  readonly gear = new T.MeshStandardMaterial({color: 0x798782, roughness:.75});
  readonly visor = new T.MeshStandardMaterial({color: 0x354247, metalness: .30, roughness: .4});
  readonly chosen = new T.MeshBasicMaterial({color: 0xffde58, side: T.DoubleSide});
  readonly dead = new T.MeshBasicMaterial({color: 0xa7aeb5});
  readonly tMark = new T.MeshBasicMaterial({color: amber, side: T.DoubleSide});
  readonly ctMark = new T.MeshBasicMaterial({color: blue, side: T.DoubleSide});

  make(props: PropLibrary) {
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
    part(torso,this.plate,this.vest,[-1,45,0],[16,22,20]);
    for(const side of [-1,1]){
      const strap=part(torso,this.plate,this.boots,[6.8,48,side*6.4],[3,16,3]);
      strap.rotation.x=side*.12;
      part(torso,this.plate,this.gear,[8.1,41,side*5.8],[4,6,5.4]);
      part(torso,this.plate,this.boots,[-7.4,45,side*8.6],[4,17,3.5]);
    }
    part(torso,this.limb,this.boots,[0,34,0],[8.1,4.2,10]);
    // Separate vest plates and pack give the standing silhouette a front and a back.
    part(torso,this.plate,this.gear,[7.3,49,0],[3,5.5,8.4]);
    part(torso,this.plate,this.boots,[-9,45,0],[7.4,17,15]);
    part(torso,this.box,this.gear,[-12.9,46,0],[1.3,3.5,12.5]);
    const headJoint = new T.Group(); headJoint.position.set(1,62,0); torso.add(headJoint);
    part(headJoint,this.helmet,this.vest,[0,0,0],[6.8,7.9,6.4]);
    cloth.push(part(headJoint,this.helmet,this.ct,[-.6,3,0],[7.5,5.7,7]));
    cloth.push(part(headJoint,this.plate,this.ct,[2.6,3.2,0],[12.2,2.3,14.4]));
    const face = part(headJoint,this.plate,this.visor,[5.8,.5,0],[4.2,3.6,11.2]);
    for(const side of [-1,1])part(headJoint,this.plate,this.boots,[-1,.3,side*6.2],[5.8,5.6,2.4]);
    part(headJoint,this.plate,this.gear,[-5,4.2,0],[3.3,2.2,8]);
    for (const side of [-1,1]) {
      const shoulder = [0,52,side*10], elbow=[side<0 ? 3.2 : 4.4,41,side*12], hand=[side<0 ? 14.5 : 10,46,side*4];
      cloth.push(part(torso,this.helmet,this.ct,shoulder,[5,5.4,5]));
      cloth.push(cylinder(torso,this.ct,elbow,shoulder,3.8));
      cylinder(torso,this.vest,elbow,hand,3);
      part(torso,this.helmet,this.boots,hand,[3.6,3,3]);
    }
    const equipped=props.make(); torso.add(equipped.group); equipped.group.position.set(11,47,-3);
    const heading = part(torso, this.arrow,this.ctMark,[28,52,0],[.55,.6,.55]);
    heading.rotation.z = -Math.PI / 2;
    const ring = part(marker, this.ring, this.chosen, [0, 1.5, 0], [1,1,1]);
    ring.rotation.x = -Math.PI / 2;
    const cross = new T.Group();
    for (const angle of [-Math.PI / 4, Math.PI / 4]) {
      const bar = part(cross, this.box, this.dead, [0, 3, 0], [5, 4, 32]); bar.rotation.y = angle;
    }
    const rig=new T.Group(),distant=new T.Group();
    rig.add(legs,torso);
    const silhouette=part(distant,this.limb,this.ct,[0,28,0],[8,53,9]);
    part(distant,this.helmet,this.vest,[1,60,0],[7,8,7]);
    group.add(rig,distant,marker,cross);
    const detail=(full:boolean)=>{rig.visible=full;distant.visible=!full && torso.visible;};
    const update = (p: ScenePlayer, selected: boolean, hud:boolean, paint?:Paint) => {
      equipped.update(p.weapon,paint);
      group.position.set(p.position.x,p.position.z,-p.position.y);
      group.rotation.y = T.MathUtils.degToRad(p.yaw ?? 0);
      for (const piece of cloth) piece.material = p.team === 2 ? this.t : this.ct;
      headJoint.rotation.z = -T.MathUtils.degToRad(T.MathUtils.clamp(p.pitch ?? 0,-60,60));
      heading.material = p.team === 2 ? this.tMark : this.ctMark;
      face.visible=p.yaw!==null;heading.visible=hud && face.visible;
      const duck = T.MathUtils.clamp(p.duck ?? 0, 0, 1);
      legs.scale.y = 1 - .48 * duck;
      torso.position.y = -15 * duck;
      torso.rotation.z = -.07 * duck;
      torso.visible = legs.visible = p.alive !== false;
      silhouette.material=p.team===2?this.t:this.ct;
      distant.scale.y=1-.23*duck;
      cross.visible = hud && p.alive === false;
      ring.visible = hud && selected;
    };
    return {group, update,detail};
  }

  dispose() {
    for (const value of Object.values(this)) value.dispose();
  }
}

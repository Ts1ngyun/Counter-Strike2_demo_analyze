import * as T from 'three';
import {tailSamples, type ProjectileTrack, type SpatialEvent} from './scene';

// Buffers are retained across frames. No future sample is used when seeking a projectile.
export class ReplayEffects {
  readonly group = new T.Group();
  private ring = new T.TorusGeometry(23, 3, 6, 32);
  private body = new T.OctahedronGeometry(7);
  private items = new Map<string, T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>>();
  private lines = new T.BufferGeometry();
  private lineMaterial = new T.LineBasicMaterial({vertexColors: true, transparent: true, opacity: .9});
  private segments = new T.LineSegments(this.lines, this.lineMaterial);

  constructor() {
    this.segments.frustumCulled = false;
    this.group.add(this.segments);
  }

  update(events: SpatialEvent[], tracks: ProjectileTrack[], tick: number, windowTicks: number) {
    const used = new Set<string>(), vertices: number[] = [], colors: number[] = [];
    let activeCount = 0;
    const put = (id: string, geo: T.BufferGeometry, color: number, x: number, y: number, z: number) => {
      let mesh = this.items.get(id);
      if (!mesh) {
        mesh = new T.Mesh(geo, new T.MeshBasicMaterial({color}));
        this.items.set(id, mesh); this.group.add(mesh);
      }
      mesh.position.set(x,z,-y); mesh.material.color.setHex(color); used.add(id);
      return mesh;
    };
    for (const e of events) {
      const p = e.position;
      const mesh = put('event-' + e.key, this.ring, e.color, p.x, p.y, p.z + 3);
      mesh.rotation.x = -Math.PI / 2;
    }
    for (const track of tracks) {
      const samples = tailSamples(track, tick, windowTicks);
      if (!samples.length) continue;
      activeCount++;
      const color = /smoke/i.test(track.grenade_type) ? 0x75e2c8 :
        /flash/i.test(track.grenade_type) ? 0xfff3b2 :
        /molotov|incendiary/i.test(track.grenade_type) ? 0xff8862 : 0xf5b9ff;
      const tone = new T.Color(color);
      const [,x,y,z] = samples[samples.length - 1];
      put('flying-' + track.entity_id + '-' + track.samples[0][0], this.body, color, x,y,z);
      for (let i = 1; i < samples.length; i++) {
        for (const j of [i - 1,i]) {
          const [,x,y,z] = samples[j];
          const brightness = .28 + .72 * (j + 1) / samples.length;
          vertices.push(x,z,-y); colors.push(tone.r * brightness, tone.g * brightness, tone.b * brightness);
        }
      }
    }
    for (const [id, mesh] of this.items) if (!used.has(id)) {
      mesh.removeFromParent(); mesh.material.dispose(); this.items.delete(id);
    }
    const old = this.lines.getAttribute('position') as T.BufferAttribute | undefined;
    if (!old || old.array.length < vertices.length) {
      const capacity = Math.max(384,vertices.length);
      this.lines.dispose();
      this.lines.setAttribute('position',new T.BufferAttribute(new Float32Array(capacity),3).setUsage(T.DynamicDrawUsage));
      this.lines.setAttribute('color',new T.BufferAttribute(new Float32Array(capacity),3).setUsage(T.DynamicDrawUsage));
    }
    const pos = this.lines.getAttribute('position') as T.BufferAttribute;
    const rgb = this.lines.getAttribute('color') as T.BufferAttribute;
    pos.array.set(vertices); rgb.array.set(colors);
    pos.needsUpdate = rgb.needsUpdate = true;
    this.lines.setDrawRange(0,vertices.length / 3);
    return activeCount;
  }

  sizeMarkers(camera: T.PerspectiveCamera, height: number, tactical: boolean) {
    const pixelFactor = 2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2) / height;
    for (const mesh of this.items.values()) {
      if (mesh.geometry !== this.body) continue;
      // Keep a small tactical glyph readable in overview; close cameras use the
      // nominal marker size. Its anchor never moves away from the recorded point.
      const units = mesh.position.distanceTo(camera.position) * pixelFactor;
      mesh.scale.setScalar(tactical ? T.MathUtils.clamp(units * .62,1,6) : 1);
    }
  }

  dispose() {
    this.ring.dispose(); this.body.dispose(); this.lines.dispose(); this.lineMaterial.dispose();
    for (const mesh of this.items.values()) mesh.material.dispose();
    this.items.clear();
  }
}

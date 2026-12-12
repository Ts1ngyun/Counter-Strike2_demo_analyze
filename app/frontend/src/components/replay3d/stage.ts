import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {PropLibrary} from './props';
import {backdrop} from './backdrop';
import {paintKey,type Look} from './look';
import {ActorKit} from './actors';
import {ReplayEffects} from './effects';
import {WallIndex} from './walls';
import type {Bounds, CameraAnchor, CameraMode, ProjectileTrack, Scene, ScenePlayer, SpatialEvent} from './scene';

type Actor = ReturnType<ActorKit['make']> & {button: HTMLButtonElement; name: HTMLSpanElement; player: ScenePlayer};
type Snapshot = {
  look:Look; scene: Scene; selected: string; mode: CameraMode; names: boolean; anchor: CameraAnchor | null;
  events: SpatialEvent[]; tracks: ProjectileTrack[]; windowTicks: number;
};
const world = (p: ScenePlayer) => new T.Vector3(p.position.x,p.position.z,-p.position.y);
const radians = T.MathUtils.degToRad;
const orbitVector = new T.Vector3(.42, 1.08, 1).normalize();
const tacticalVector = new T.Vector3(0,1,.001).normalize();
const orbitFov = 41;
export type SceneQuality = 'low'|'medium'|'high';

export class ReplayStage {
  readonly canvas = document.createElement('canvas');
  private labels = document.createElement('div');
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(orbitFov, 1, 3, 50000);
  private drawCamera = new T.PerspectiveCamera();
  private walls = new WeakMap<T.BufferGeometry,WallIndex>();
  private controls: OrbitControls;
  private props = new PropLibrary(()=>this.invalidate());
  private foreground = new T.Scene();
  private propCamera = new T.PerspectiveCamera(50,1,.1,300);
  private prop = this.props.make(true);
  private kit = new ActorKit();
  private effects = new ReplayEffects();
  private actors = new Map<string,Actor>();
  private grid = new T.GridHelper(16384, 64, 0x33484e, 0x33484e);
  private layer: T.Group | null = null;
  private current: Snapshot | null = null;
  private lastCameraKey = '';
  private followAnchor = new T.Vector3();
  private orbits = new Map<CameraMode,{target:T.Vector3;position:T.Vector3}>();
  private quality:SceneQuality='medium';
  private renderedTick:number|null=null;
  private frame: number | null = null;
  private width = 1;
  private height = 1;
  private previewRatio=1;
  private outputSize:{width:number;height:number}|null=null;
  private observer: ResizeObserver;
  private listeners = new AbortController();
  private pointer: [number,number] | null = null;
  private dead = false;
  private raycaster = new T.Raycaster();
  private projection = new T.Vector3();

  constructor(private host: HTMLElement, private select: (id: string) => void, lost: () => void, label: string) {
    this.canvas.className = 'replay3d-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role','region');
    this.canvas.setAttribute('aria-label',label);
    this.renderer = new T.WebGLRenderer({canvas: this.canvas, antialias: true, powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(1.65,window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x111b20);
    this.labels.className = 'replay3d-labels';
    host.append(this.canvas, this.labels);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.minDistance = 70; this.controls.maxDistance = 42000;
    this.controls.minPolarAngle = .025; this.controls.maxPolarAngle = Math.PI * .492;
    this.controls.enableDamping = false; this.controls.zoomSpeed = 1.1;
    let interacting = false;
    this.controls.addEventListener('start',() => {interacting = true;});
    this.controls.addEventListener('end',() => {interacting = false;});
    this.controls.addEventListener('change',() => {
      if (interacting) this.rememberOrbit();
      this.invalidate();
    });
    this.grid.material.transparent = true; this.grid.material.opacity = .38;
    const sky = new T.HemisphereLight(0xfff2d9,0x83a0b2,1.8);
    const sun = new T.DirectionalLight(0xfff4da,2.4); sun.position.set(-1000,2200,1200);
    this.prop.group.rotation.set(.12,1.85,.09);
    this.foreground.add(this.prop.group,sky.clone(),sun.clone());
    this.scene.add(sky,sun,this.grid,this.effects.group);
    const signal = this.listeners.signal;
    this.canvas.addEventListener('webglcontextlost',e => { e.preventDefault(); if (!this.dead) lost(); },{signal});
    this.canvas.addEventListener('keydown',this.onKey,{signal});
    this.canvas.addEventListener('pointerdown',e => {this.pointer = e.button === 0 ? [e.clientX,e.clientY] : null;},{signal});
    this.canvas.addEventListener('pointercancel',() => {this.pointer = null;},{signal});
    this.canvas.addEventListener('pointerup',this.pick,{signal});
    this.observer = new ResizeObserver(this.resize); this.observer.observe(host); this.resize();
  }

  private resize = () => {
    this.width = Math.max(1,this.host.clientWidth); this.height = Math.max(1,this.host.clientHeight);
    const output=this.outputSize;
    const aspect=output ? output.width/output.height : this.width/this.height;
    // Keep the camera-held prop within the lower right of a vertical take.
    const framing=Math.min(1,aspect);
    this.prop.group.position.set(8*framing-1.5*(1-framing),-7-(1-framing),-23);
    this.prop.group.scale.setScalar(.65*(.65+.35*framing));
    this.propCamera.aspect=aspect;this.propCamera.updateProjectionMatrix();
    this.camera.aspect=aspect;this.camera.updateProjectionMatrix();
    this.renderer.setDrawingBufferSize(output?.width ?? this.width,output?.height ?? this.height,output?1:this.previewRatio);
    if (this.current && this.controls.enablePan && !this.orbits.has(this.current.mode)) this.fit(this.current.scene.bounds);
    this.invalidate();
  };
  // Save only deliberate pan/orbit/zoom changes. A simple click should leave
  // automatic framing active when the inspector or studio changes the viewport.
  private rememberOrbit() {
    const mode = this.current?.mode;
    if (mode !== 'overview' && mode !== 'tactical') return;
    const orbit = this.orbits.get(mode) ?? {target:new T.Vector3(),position:new T.Vector3()};
    orbit.target.copy(this.controls.target);
    orbit.position.copy(this.camera.position);
    this.orbits.set(mode,orbit);
  }
  private invalidate = () => {
    if (this.dead || this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.camera.updateMatrixWorld();
      this.drawCamera.copy(this.camera);
      this.avoidWall();
      this.drawCamera.updateMatrixWorld();
      this.effects.sizeMarkers(this.drawCamera,this.height,this.host.dataset.camera === 'overview');
      const focalPixels=(this.outputSize?.height ?? this.height)/(2*Math.tan(radians(this.drawCamera.fov)/2));
      const fullSize=this.quality==='high'?12:this.quality==='low'?32:20;
      for(const actor of this.actors.values()){
        const depth=-this.projection.copy(actor.group.position).applyMatrix4(this.drawCamera.matrixWorldInverse).z;
        actor.detail(depth>0 && 72*focalPixels/depth>=fullSize);
      }
      this.renderer.render(this.scene,this.drawCamera);
      if(this.prop.group.visible && this.current?.mode==='pov'){
        this.renderer.autoClear=false; this.renderer.clearDepth();
        this.renderer.render(this.foreground,this.propCamera); this.renderer.autoClear=true;
      }
      this.renderedTick=this.current?.scene.tick ?? null;
      if(this.current?.look.hud)this.positionLabels();
    });
  };

  lockOutput(shortEdge:number){
    const format=this.current?.look.format;
    const aspect=format==='wide'?16/9:format==='portrait'?9/16:this.width/this.height;
    const edge=shortEdge || Math.min(this.canvas.width,this.canvas.height);
    const width=edge*Math.max(1,aspect),height=edge*Math.max(1,1/aspect);
    const cap=Math.min(1,4096/Math.max(width,height));
    const even=(v:number)=>Math.max(2,2*Math.round(v*cap/2));
    this.outputSize={width:even(width),height:even(height)};
    this.renderedTick=null;this.resize();
    return ()=>{if(!this.dead){this.outputSize=null;this.resize();}};
  }

  frameReady(tick:number){
    if(this.dead || this.renderedTick!==tick || this.current?.scene.tick!==tick)return false;
    this.invalidate();
    return true;
  }

  setQuality(quality: SceneQuality) {
    this.quality=quality;
    const device = window.devicePixelRatio || 1;
    const ratio = quality === 'low' ? Math.min(.85, device) : quality === 'high'
      ? Math.min(2.25, Math.max(1.5, device)) : Math.min(1.5, device);
    this.previewRatio=ratio;
    if (!this.outputSize && ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.host.dataset.pixelRatio = String(ratio);
    this.invalidate();
  }

  private surfaceStyle(look:Look){
    if(this.layer?.userData.mode!=='collision')return;
    const mesh=this.layer.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>|undefined;
    const uniforms=mesh?.material.uniforms;
    if(!uniforms?.surfaceStyle)return;
    uniforms.surfaceStyle.value=look.surface==='blueprint'?2:look.surface==='slate'?1:0;
    uniforms.showGrid.value=look.grid?1:0;
  }

  setMap(layer: T.Group | null) {
    if (this.layer === layer) {this.invalidate(); return;}
    this.layer?.removeFromParent(); this.layer = layer;
    if (layer) this.scene.add(layer);
    if(this.current)this.surfaceStyle(this.current.look);
    this.invalidate();
  }

  update(s: Snapshot) {
    if(this.current?.look.sky!==s.look.sky || this.current?.look.panorama!==s.look.panorama){
      if(this.scene.background instanceof T.Texture)this.scene.background.dispose();
      this.scene.background=backdrop(s.look.sky,s.look.panorama,this.invalidate);
    }
    if(this.current?.look!==s.look)this.surfaceStyle(s.look);
    if (this.current?.scene.map.name !== s.scene.map.name) this.orbits.clear();
    this.current = s;
    const keys = new Set(s.scene.players.map(p => p.id));
    for (const [id, a] of this.actors) if (!keys.has(id)) {
      a.group.removeFromParent(); a.button.remove(); this.actors.delete(id);
    }
    const focus = s.scene.players.find(p => p.id === s.selected);
    const mode = s.mode === 'pov' && (!focus || focus.yaw === null || focus.alive === false) ? 'overview' :
      s.mode === 'follow' && !focus ? 'overview' : s.mode;
    this.host.dataset.camera = mode;
    this.prop.update(mode==='pov' && focus ? focus.weapon:null,focus ? s.look.paints[paintKey(focus.id,focus.weapon)] : undefined,focus?.team);
    for (const player of s.scene.players) {
      let actor = this.actors.get(player.id);
      if (!actor) {
        const button = document.createElement('button'), name = document.createElement('span');
        button.type = 'button'; button.className = 'replay3d-tag'; name.className = 'replay3d-tag-name';
        button.append(name); button.addEventListener('click',() => this.select(player.id));
        button.dataset.player = player.id;
        this.labels.append(button);
        actor = {...this.kit.make(this.props),button,name,player};
        this.actors.set(player.id,actor); this.scene.add(actor.group);
      }
      const chosen = player.id === s.selected;
      actor.player = player; actor.update(player,chosen,s.look.hud,s.look.paints[paintKey(player.id,player.weapon)]);
      actor.group.visible = !(mode === 'pov' && chosen);
      actor.name.textContent = player.name;
      actor.button.setAttribute('aria-label',player.name + ' · ' + (player.team === 2 ? 'T' : 'CT'));
      actor.button.setAttribute('aria-pressed',String(chosen));
      actor.button.dataset.side = String(player.team);
      actor.button.dataset.life = player.alive === null ? 'unknown' : player.alive ? 'alive' : 'dead';
    }
    this.props.paints.sweep();
    const count = this.effects.update(s.look.hud?s.events:[],s.tracks,s.scene.tick,s.windowTicks);
    this.host.dataset.projectiles = String(count);
    this.host.dataset.spatialEvents = String(s.events.length);
    this.grid.position.y = s.scene.bounds.min.z - 20;
    const cameraKey = [s.scene.map.name,mode,s.anchor?.key ?? (mode === 'follow' || mode === 'pov' ? s.selected : '')].join('|');
    const reset = this.lastCameraKey !== cameraKey;
    this.lastCameraKey = cameraKey;
    this.controls.enabled = mode !== 'pov';
    this.controls.enablePan = mode === 'overview' || mode === 'tactical';
    this.grid.visible = s.look.grid && mode !== 'pov';
    const fov = mode === 'pov' ? 74 : orbitFov;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if ((mode === 'overview' || mode === 'tactical') && reset) {
      const orbit = this.orbits.get(mode);
      if (orbit) {
        this.controls.target.copy(orbit.target);
        this.camera.position.copy(orbit.position);
        this.controls.update();
      } else this.fit(s.scene.bounds);
    }
    if (s.anchor) this.observe(s.anchor,reset);
    if (focus && mode === 'follow') this.follow(focus,reset);
    if (focus && mode === 'pov') this.pointOfView(focus);
    this.invalidate();
  }

  private fit(b: Bounds) {
    const center = new T.Vector3((b.min.x+b.max.x)/2,(b.min.z+b.max.z)/2,-(b.min.y+b.max.y)/2);
    // Solve the perspective frustum inequalities for all eight corners; the fit stays
    // anchored to match bounds even when individual players die, spawn or disappear.
    const direction = this.current?.mode === 'tactical' ? tacticalVector : orbitVector;
    const right = new T.Vector3().crossVectors(new T.Vector3(0,1,0),direction).normalize();
    const up = new T.Vector3().crossVectors(direction,right).normalize();
    const tan = Math.tan(radians(orbitFov)/2);
    let distance = 280;
    for (const x of [b.min.x,b.max.x]) for (const y of [b.min.y,b.max.y]) for (const z of [b.min.z,b.max.z+72]) {
      const v = new T.Vector3(x,z,-y).sub(center);
      distance = Math.max(distance,v.dot(direction) + Math.max(Math.abs(v.dot(right))/(tan*this.camera.aspect),Math.abs(v.dot(up))/tan));
    }
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(direction,distance*1.06);
    this.controls.update();
  }

  private observe(anchor:CameraAnchor, reset:boolean) {
    const p = anchor.position;
    const center = new T.Vector3(p.x,p.z+24,-p.y);
    if (reset) {
      const distance = anchor.span / (Math.tan(radians(orbitFov)/2)*Math.min(1,this.camera.aspect));
      this.controls.target.copy(center);
      this.camera.position.copy(center).addScaledVector(orbitVector,Math.max(320,distance*.6));
    } else {
      const delta = center.clone().sub(this.followAnchor);
      this.controls.target.add(delta); this.camera.position.add(delta);
    }
    this.followAnchor.copy(center); this.controls.update();
  }

  private follow(p: ScenePlayer, reset: boolean) {
    const next = world(p); next.y += 35;
    if (reset) {
      const yaw = radians(p.yaw ?? 0);
      this.controls.target.copy(next);
      this.camera.position.copy(next).add(new T.Vector3(-280*Math.cos(yaw)+90*Math.sin(yaw),180,280*Math.sin(yaw)+90*Math.cos(yaw)));
    } else {
      const delta = next.clone().sub(this.followAnchor);
      this.controls.target.add(delta); this.camera.position.add(delta);
    }
    this.followAnchor.copy(next); this.controls.update();
  }

  private avoidWall() {
    if (this.host.dataset.camera !== 'follow' || this.layer?.userData.mode !== 'collision') return;
    const target = this.controls.target;
    const desired = this.camera.position.clone().sub(target);
    const distance = desired.length();
    if (distance < 1) return;
    const surface = this.layer.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial> | undefined;
    if (!surface?.geometry.index) return;
    let index = this.walls.get(surface.geometry);
    if (!index) {index = new WallIndex(surface.geometry); this.walls.set(surface.geometry,index);}
    const cut = surface.material.uniforms?.cutHeight?.value ?? Infinity;
    const direction = desired.normalize();
    const free = (dir: T.Vector3, far: number) => index.clearance(target,dir,far,cut);
    let length = free(direction,distance);
    if (length >= distance) return;
    let chosen = direction;
    // Tight corners can put the nominal chase camera directly in a wall. Try
    // neighboring shoulders before accepting a very close, unusable view.
    if (length < 100) {
      const orbit = new T.Vector3(0,1,0);
      for (const angle of [.70,-.70,1.45,-1.45,Math.PI]) {
        const alternative = direction.clone().applyAxisAngle(orbit,angle);
        alternative.y = Math.max(.65,alternative.y); alternative.normalize();
        const room = free(alternative,Math.min(distance,220));
        if (room > length) {chosen = alternative; length = room;}
        if (room > 130) break;
      }
    }
    this.drawCamera.position.copy(target).addScaledVector(chosen,Math.max(2,length));
    this.drawCamera.lookAt(target);
  }

  private pointOfView(p: ScenePlayer) {
    this.camera.position.copy(world(p));
    this.camera.position.y += 64 - 18*T.MathUtils.clamp(p.duck ?? 0,0,1);
    const yaw = radians(p.yaw ?? 0), pitch = radians(T.MathUtils.clamp(p.pitch ?? 0,-89.9,89.9));
    const direction = new T.Vector3(Math.cos(yaw)*Math.cos(pitch),-Math.sin(pitch),-Math.sin(yaw)*Math.cos(pitch));
    this.camera.lookAt(this.camera.position.clone().add(direction));
  }

  reset() {
    if (!this.current) return;
    this.orbits.delete(this.current.mode);
    this.lastCameraKey = '';
    this.update(this.current);
  }
  zoom(closer: boolean) {
    if (!this.controls.enabled) return;
    const delta = this.camera.position.clone().sub(this.controls.target);
    delta.setLength(T.MathUtils.clamp(delta.length()*(closer ? .78 : 1/.78), this.controls.minDistance,this.controls.maxDistance));
    this.camera.position.copy(this.controls.target).add(delta); this.controls.update(); this.rememberOrbit();
  }
  private onKey = (e: KeyboardEvent) => {
    if (!this.controls.enabled || e.altKey || e.metaKey || e.ctrlKey) return;
    const step = .12;
    switch (e.key) {
      case 'ArrowLeft': this.controls.rotateLeft(step); break;
      case 'ArrowRight': this.controls.rotateLeft(-step); break;
      case 'ArrowUp': this.controls.rotateUp(step); break;
      case 'ArrowDown': this.controls.rotateUp(-step); break;
      case '+': case '=': this.zoom(true); break;
      case '-': this.zoom(false); break;
      case 'Home': this.reset(); break;
      default: return;
    }
    if (e.key.startsWith('Arrow')) {
      this.controls.update();
      this.rememberOrbit();
    }
    e.preventDefault(); e.stopPropagation();
  };
  private pick = (e: PointerEvent) => {
    if (!this.pointer || Math.hypot(e.clientX - this.pointer[0],e.clientY - this.pointer[1]) > 4 || !this.controls.enabled) return;
    this.pointer = null;
    const rect = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),this.drawCamera);
    const groups = Array.from(this.actors.values(),a => a.group);
    for (const hit of this.raycaster.intersectObjects(groups,true)) {
      let node: T.Object3D | null = hit.object;
      while (node && node.visible && !groups.includes(node as T.Group)) node = node.parent;
      if (!node || !node.visible) continue;
      const actor = Array.from(this.actors.values()).find(a => a.group === node);
      if (actor) {this.select(actor.player.id); return;}
    }
  };

  private positionLabels() {
    if (!this.current) return;
    const {selected,names} = this.current;
    const sorted = Array.from(this.actors.values()).sort((a,b) => Number(b.player.id === selected)-Number(a.player.id === selected));
    const placed: {x:number;y:number;w:number}[] = [];
    for (const {player,button} of sorted) {
      const chosen = player.id === selected;
      const v = this.projection.set(player.position.x,player.position.z+(player.alive === false ? 12 : 78),-player.position.y).project(this.drawCamera);
      const x = (v.x*.5+.5)*this.width, y = (-v.y*.5+.5)*this.height;
      const off = this.host.dataset.camera === 'pov' || Math.abs(v.z)>1 || x<6 || x>this.width-6 || y<18 || y>this.height-6;
      button.hidden = off;
      if (off) continue;
      // Keep detached overview markers centered on their player. Only text is
      // collapsed when two tags would collide; selecting a tag gives it priority.
      const direction = x < this.width*.5 ? 'right' : 'left';
      const w = Math.min(115,player.name.length*7+20);
      const labelX = x+(direction === 'right' ? w/2 : -w/2);
      const crowded = placed.some(p => Math.abs(p.y-y)<20 && Math.abs(p.x-labelX)<(p.w+w)/2);
      const withText = chosen || names && !crowded;
      button.dataset.text = String(withText); button.dataset.direction = direction;
      button.style.left = x.toFixed(1)+'px'; button.style.top = y.toFixed(1)+'px';
      if (withText) placed.push({x:labelX,y,w});
    }
  }

  dispose() {
    this.dead = true;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.observer.disconnect(); this.listeners.abort();
    this.controls.dispose(); this.layer?.removeFromParent(); this.kit.dispose(); this.effects.dispose();
    this.props.dispose();
    if(this.scene.background instanceof T.Texture)this.scene.background.dispose();
    this.grid.geometry.dispose(); this.grid.material.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.labels.remove(); this.canvas.remove(); this.actors.clear();
  }
}

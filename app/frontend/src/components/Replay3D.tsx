import type {KeyboardEvent, ReactNode} from 'react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Group} from 'three';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';
import Icon from '../ui/Icon';
import ReplayMapLayer from './replayMap/ReplayMapLayer';
import {cameraModes, directorCuts, observationAnchor, spatialEvents, spectatorTargets, type CameraMode, type ProjectileData, type Scene} from './replay3d/scene';
import {ReplayStage, type SceneQuality} from './replay3d/stage';
import {StudioPanel} from './replay3d/StudioPanel';
import {readLook,type Look} from './replay3d/look';
import './replay3d/stage.css';

export {replayScene} from './replay3d/scene';
type Props = {
  fileEditor:ReactNode; clipShelf:ReactNode; demoKey:string; playing:boolean; canCapture:boolean; startTake:()=>void; prepareTake:()=>number|null;
  range:{start:number;end?:number}|null; markIn:()=>void; markOut:()=>void; clearRange:()=>void;
  mode: CameraMode; onMode: (mode: CameraMode) => void; onIssue: (failed:boolean) => void;
  scene: Scene; selected: string; busy: boolean; lang: Lang;
  roundEvents?:Obj[]; events?: Obj[]; onSelect?: (id: string) => void; sampleEndTick?: number | null;
  projectiles?: ProjectileData | null; killFeed?: ReactNode;
};
const empty: never[] = [];
function storedQuality(): SceneQuality {
  try {
    const value = localStorage.getItem('demo-lab.replay-quality.v1');
    return value === 'low' || value === 'high' ? value : 'medium';
  } catch { return 'medium'; }
}
export default function Replay3D({fileEditor,clipShelf,demoKey,playing,canCapture,startTake,prepareTake,range,markIn,markOut,clearRange,mode, onMode, onIssue, scene, selected, busy, lang, onSelect, roundEvents=empty, events = empty, sampleEndTick, projectiles, killFeed}: Props) {
  const t = (zh: string, en: string) => L(zh,en,lang);
  const [quality,setQuality] = useState<SceneQuality>(storedQuality);
  const storageKey='demo-lab.director.v1.'+demoKey;
  const [look,setLook]=useState(()=>readLook(storageKey));
  const [studio,setStudio]=useState(false);
  const [persistError,setPersistError]=useState(false);
  const latestLook=useRef(look);
  function change(edit:Look|((current:Look)=>Look)){
    const next=typeof edit==='function'?edit(latestLook.current):edit;
    latestLook.current=next;
    setLook(next);
    try{localStorage.setItem(storageKey,JSON.stringify(next));setPersistError(false);}
    catch{setPersistError(true);}
  }
  const [names,setNames] = useState(true);
  const [trails,setTrails] = useState(true);
  const [issue,setIssue] = useState<'' | 'lost' | 'unavailable'>('');
  const [attempt,setAttempt] = useState(0);
  const host = useRef<HTMLDivElement>(null), engine = useRef<ReplayStage | null>(null);
  const [collision,setCollision]=useState(false);
  const map = useRef<Group | null>(null);
  const selectedCallback = useRef(onSelect); selectedCallback.current = onSelect;
  const attach = useCallback((layer: Group | null) => {map.current = layer; setCollision(layer?.userData.mode==='collision'); engine.current?.setMap(layer);},[]);
  useEffect(() => { onIssue(!!issue); return () => onIssue(false); },[issue,onIssue]);
  const shortcuts = t('用 [ 和 ] 切换存活玩家，选中玩家后按 V 切换第一人称与跟随。','Use [ and ] to cycle living players. With a player selected, press V to switch between first person and follow.');
  const label = t('三维场景。方向键旋转，加减键缩放，Home 复位。','3D scene. Arrow keys orbit, plus and minus zoom, Home resets the camera. ')+shortcuts;
  useEffect(() => {
    if (!host.current) return;
    let stage: ReplayStage;
    try {
      stage = new ReplayStage(host.current,id => selectedCallback.current?.(id),() => setIssue('lost'),label);
      engine.current = stage; stage.setMap(map.current); setIssue('');
    } catch {
      setIssue('unavailable'); return;
    }
    return () => {engine.current = null; stage.dispose();};
  },[attempt]);
  useEffect(() => {engine.current?.canvas.setAttribute('aria-label',label);},[label]);
  const marks = useMemo(() => spatialEvents(events,scene.tick),[events,scene.tick]);
  const focus = scene.players.find(p => p.id === selected);
  const targets = spectatorTargets(scene.players,selected,mode);
  const canUsePov = !!focus && focus.yaw !== null && focus.alive !== false;
  const previous = t('上一位存活玩家','Previous living player');
  const next = t('下一位存活玩家','Next living player');
  function onCameraKey(e: KeyboardEvent<HTMLDivElement>) {
    if (busy || issue || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.nativeEvent.isComposing) return;
    const target = e.key === '[' ? targets.previous : e.key === ']' ? targets.next : undefined;
    if (target && onSelect) onSelect(target.id);
    else if (e.key.toLowerCase() === 'v' && focus && (mode === 'pov' || canUsePov)) onMode(mode === 'pov' ? 'follow' : 'pov');
    else return;
    // First person hides all player tags, including the one that may own focus.
    engine.current?.canvas.focus({preventScroll:true});
    e.preventDefault();
  }
  const cuts=useMemo(()=>mode==='director'?directorCuts(roundEvents,scene.tickSeconds,selected):[],[mode,roundEvents,scene.tickSeconds,selected]);
  const cut=cuts.find(item=>item.anchor.tick<=scene.tick && scene.tick<item.end);
  const manualAnchor = useMemo(()=>observationAnchor(mode,events,projectiles?.tracks || empty,scene.tick,selected),
    [mode,events,projectiles,scene.tick,selected]);
  const anchor=mode==='director'?cut?.anchor || null:manualAnchor;
  const modeReady = mode==='director' || mode === 'overview' || mode === 'tactical' || !!anchor ||
    (mode === 'follow' && !!focus) || (mode === 'pov' && canUsePov);
  const visibleMode = mode==='director' ? cut?.mode ?? (focus?.alive===true?'follow':'overview') : modeReady ? mode : 'overview';
  useEffect(() => { engine.current?.setQuality(quality); },[quality,attempt]);
  useEffect(() => {
    engine.current?.update({scene, look, selected, mode:visibleMode, names, events:marks, anchor,
      tracks: trails && projectiles?.status === 'ready' ? projectiles.tracks : empty,
      windowTicks: scene.tickSeconds && scene.tickSeconds > 0 ? Math.round(.7 / scene.tickSeconds) : 1});
  },[scene,look,selected,visibleMode,names,marks,anchor,projectiles,trails,attempt]);
  const viewNames = {director:t('自动导播','Auto director'),overview:t('自由全景','Free orbit'),tactical:t('战术俯视','Tactical top-down'),
    follow:t('玩家跟随','Follow player'),pov:t('第一人称','First person'),engagement:t('交战双方','Engagement'),
    projectile:t('弹体跟踪','Track projectile'),event:t('关键事件','Key event')};
  const sample = sampleEndTick != null && sampleEndTick !== scene.sampleTick
    ? t('播放插值','Interpolated')+' '+scene.sampleTick+'–'+sampleEndTick
    : scene.sampleTick == null ? t('无位置样本','No position sample') :
      (scene.sampleTick === scene.tick ? t('实测 tick','Observed tick') : t('采样 tick','Sample tick'))+' '+scene.sampleTick;
  const waiting = busy ? t('正在加载回合…','Loading round…') :
    !scene.players.length ? t('此刻没有可用玩家坐标。','No player positions at this tick.') : '';
  const tAlive = scene.players.filter(p => p.team === 2 && p.alive === true).length;
  const ctAlive = scene.players.filter(p => p.team === 3 && p.alive === true).length;
  const unknownLife = scene.players.filter(p => p.alive === null).length;
  return <section className="replay3d" aria-label={t('三维录像场景','3D replay scene')}>
    <div className="replay3d-tools">
      <button className="studio-switch" type="button" aria-expanded={studio} onClick={()=>setStudio(!studio)}>{t('剪辑工作室','Clip studio')} <span aria-hidden="true">{studio?'−':'+'}</span></button>
      <div className="replay3d-modes" role="group" aria-label={t('观察镜头','Camera')}>
        <label>{t('观察镜头','Camera')}<select value={mode} title={shortcuts} onChange={e=>onMode(e.target.value as CameraMode)} disabled={!!issue}>
          {cameraModes.map(camera=><option key={camera} value={camera}
            disabled={(camera==='follow' || camera==='pov') && !focus}>{viewNames[camera]}</option>)}
        </select></label>
        {onSelect && <div className="replay3d-switcher" onKeyDown={onCameraKey}>
          <button type="button" disabled={busy || !!issue || !targets.previous} aria-label={previous} aria-keyshortcuts="["
            title={previous+' ( [ ) · '+(targets.previous?.name ?? '—')} onClick={()=>targets.previous && onSelect(targets.previous.id)}><Icon name="arrow-left" size={15}/></button>
          <span>{t('存活玩家','Living players')}</span><Icon name="users" size={16}/>
          <button type="button" disabled={busy || !!issue || !targets.next} aria-label={next} aria-keyshortcuts="]"
            title={next+' ( ] ) · '+(targets.next?.name ?? '—')} onClick={()=>targets.next && onSelect(targets.next.id)}><Icon name="arrow-right" size={15}/></button>
        </div>}
      </div>
      <div className="replay3d-display">
        <label>{t('画质','Quality')}<select aria-label={t('画质','Quality')} value={quality} onChange={e=>{
          const next=e.target.value as SceneQuality; setQuality(next);
          try {localStorage.setItem('demo-lab.replay-quality.v1',next);} catch {}
        }}>
          <option value="low">{t('低','Low')}</option><option value="medium">{t('中','Medium')}</option><option value="high">{t('高','High')}</option>
        </select></label>
        <label><input type="checkbox" checked={names} disabled={visibleMode === 'pov'} onChange={e => setNames(e.target.checked)}/>{t('玩家名','Names')}</label>
        <label><input type="checkbox" checked={trails} disabled={projectiles?.status !== 'ready'} onChange={e => setTrails(e.target.checked)}/>{t('弹体轨迹','Projectile trails')}</label>
      </div>
    </div>
    <div className="studio-layout" data-open={studio}>
    <div className="replay3d-frame" data-hud={look.hud} data-format={look.format}>
      <div ref={host} className="replay3d-view" inert={!!issue} onKeyDown={onCameraKey}/>
      {!issue && look.hud && killFeed}
      {!issue && <>
        <div className="replay3d-map-id"><strong>{scene.map.name || t('未知地图','Unknown map')}</strong>
          <span>{t('存活','Alive')}&nbsp; <b className="side-t">T {tAlive}</b> <i>/</i> <b className="side-ct">CT {ctAlive}</b>{unknownLife > 0 && ' · ? '+unknownLife}</span>
        </div>
        {focus && <div className="replay3d-focus" data-side={focus.team}>
          <div className="replay3d-focus-name"><span>{focus.team === 2 ? 'T' : 'CT'}</span><strong>{focus.name}</strong></div>
          <small>{focus.alive === false ? t('已阵亡','Eliminated') : focus.alive === null ? t('存活未知','Life unknown') : (focus.hp ?? '?')+' HP'}
            {' · '}{focus.weapon || t('武器未知','Unknown weapon')}</small>
        </div>}
        {!waiting && visibleMode === 'pov' && <div className="replay3d-reticle" aria-hidden="true"/>}
        {visibleMode !== 'pov' && <div className="replay3d-camera-tools">
          <button type="button" aria-label={t('拉近镜头','Zoom in')} title={t('拉近镜头','Zoom in')} onClick={() => engine.current?.zoom(true)}><Icon name="plus"/></button>
          <button type="button" aria-label={t('拉远镜头','Zoom out')} title={t('拉远镜头','Zoom out')} onClick={() => engine.current?.zoom(false)}><Icon name="minus"/></button>
          <button type="button" aria-label={t('复位镜头','Reset camera')} title={t('复位镜头','Reset camera')} onClick={() => engine.current?.reset()}><Icon name="refresh"/></button>
        </div>}
        {waiting && <div className="replay3d-notice" role="status">{waiting}</div>}
      </>}
      {issue && <div className="replay3d-fallback" role="status"><strong>{issue === 'lost' ? t('图形设备连接已中断','Graphics context lost') : t('此浏览器无法启动 WebGL 2','WebGL 2 is unavailable in this browser')}</strong>
        <p>{t('可切到 2D 地图继续播放，或重新连接三维画布。','Continue in the 2D map or reconnect the 3D canvas.')}</p>
        <button type="button" onClick={() => setAttempt(n => n+1)}>{t('重新连接','Reconnect')}</button></div>}
    </div>
    <StudioPanel fileEditor={fileEditor} lockOutput={edge=>engine.current?.lockOutput(edge)} collision={collision} clipShelf={clipShelf} demoKey={demoKey} prepareTake={prepareTake} ready={tick=>engine.current?.frameReady(tick) ?? false} open={studio} t={t} focus={focus} look={look} change={change} persistError={persistError}
      range={range} tick={scene.tick} canCapture={canCapture && !issue && !busy} markIn={markIn} markOut={markOut} clearRange={clearRange}
      canvas={()=>engine.current?.canvas || null} startTake={startTake} playing={playing}
      name={['CS2',scene.map.name,scene.roundId].join('-')}/></div>
    <div className="replay3d-status">
      <span>{sample}</span>
      <span>{mode==='director' ? viewNames.director+' · '+viewNames[visibleMode]+(cut?' · tick '+cut.anchor.tick:'') :
        mode==='pov' && focus?.alive===false ? t('关注玩家已阵亡，暂用全景','Selected player eliminated · showing overview') +
          (targets.next ? t(' · 按 [ 或 ] 切换存活玩家',' · Use [ or ] to switch players') : '') :
        !modeReady ? t('当前时间缺少所选目标的实测样本，暂用全景','No observed camera target at this time · showing overview') : anchor ?
        viewNames[mode]+' · tick '+anchor.tick :
        visibleMode === 'pov' ? (focus?.pitch === null ? t('俯仰未知，水平视线 · 估算眼高','Pitch unknown · horizontal view · estimated eye height') :
          t('录像视角 · 估算眼高','Recorded aim · estimated eye height')) : !focus ?
          t('点选玩家可跟随 · 拖动旋转，滚轮缩放','Select a player to follow · drag to orbit, scroll to zoom') :
          t('拖动旋转 · 滚轮缩放','Drag to orbit · scroll to zoom')}</span>
    </div>
    <ReplayMapLayer mapName={scene.map.name} patch={scene.map.patch} radarZ={scene.bounds.min.z-12} focusZ={focus?.position.z} cameraMode={visibleMode} lang={lang} onLayer={attach}/>
    <details className="replay3d-observations">
      <summary>{t('样本与场景说明','Samples and scene details')}</summary>
      <p>{t('人物脚点与朝向取自录像。姿态和武器为示意呈现，烟雾体积、客户端可见性和动画无法准确还原。全景及跟随镜头中的姓名标签可穿过地图。','Actor feet and aim come from the demo. Avatars and weapons are schematic. Smoke volume, visibility and client animations cannot be reconstructed precisely. Overview and follow labels can appear through the map.')}</p>
      <p>{t('事件环表示事件原点或该 tick 的相关玩家脚点。弹体取最近的已记录位置，尾迹连接之前约 0.7 秒的样本。','Event rings mark recorded event origins or same-tick actor feet. Projectiles use the latest recorded position. Trails join samples from the preceding 0.7 seconds.')}</p>
      <p>{t('弹体记录','Projectile tracks')} · {projectiles?.status === 'ready' ? projectiles.tracks.length : projectiles?.status === 'unavailable' ? t('不可用','Unavailable') : t('等待数据','Awaiting data')}
        {projectiles?.reason && ' · '+projectiles.reason}</p>
      {focus && <p className="replay3d-numbers">{focus.name} · XYZ {Object.values(focus.position).map(v => v.toFixed(1)).join(' / ')}
        {' · Yaw '}{focus.yaw?.toFixed(1) ?? '?'}° · Pitch {focus.pitch?.toFixed(1) ?? '?'}°</p>}
      <p>{t('画布快捷键：方向键旋转，+ / − 缩放，Home 复位，空格播放或暂停，逗号和句号逐 tick 移动。全景可右键平移。','Focus the canvas. Arrows orbit, + / − zoom, Home resets, Space plays or pauses, and comma or period steps a tick. Right-drag pans in overview. ')}{shortcuts}</p>
    </details>
  </section>;
}

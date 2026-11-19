import type {ReactNode} from 'react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Group} from 'three';
import type {Obj} from '../app/format';
import {L, type Lang} from '../i18n';
import Icon from '../ui/Icon';
import ReplayMapLayer from './replayMap/ReplayMapLayer';
import {spatialEvents, type CameraMode, type ProjectileData, type Scene} from './replay3d/scene';
import {ReplayStage} from './replay3d/stage';
import './replay3d/stage.css';

export {replayScene} from './replay3d/scene';
type Props = {
  scene: Scene; selected: string; busy: boolean; lang: Lang;
  events?: Obj[]; onSelect?: (id: string) => void; sampleEndTick?: number | null;
  projectiles?: ProjectileData | null; killFeed?: ReactNode;
};
const empty: never[] = [];
const views: CameraMode[] = ['overview','follow','pov'];
function queryCamera(): CameraMode {
  const value = new URLSearchParams(location.search).get('camera') as CameraMode;
  return views.includes(value) ? value : 'overview';
}

export default function Replay3D({scene, selected, busy, lang, onSelect, events = empty, sampleEndTick, projectiles, killFeed}: Props) {
  const t = (zh: string, en: string) => L(zh,en,lang);
  const [mode,setMode] = useState<CameraMode>(queryCamera);
  const [names,setNames] = useState(true);
  const [trails,setTrails] = useState(true);
  const [issue,setIssue] = useState<'' | 'lost' | 'unavailable'>('');
  const [attempt,setAttempt] = useState(0);
  const host = useRef<HTMLDivElement>(null), engine = useRef<ReplayStage | null>(null);
  const map = useRef<Group | null>(null);
  const selectedCallback = useRef(onSelect); selectedCallback.current = onSelect;
  const attach = useCallback((layer: Group | null) => {map.current = layer; engine.current?.setMap(layer);},[]);
  const changeCamera = (next: CameraMode) => {
    setMode(next);
    const url = new URL(location.href);
    url.searchParams.set('camera',next);
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  };
  useEffect(() => {
    const sync = () => setMode(queryCamera());
    window.addEventListener('popstate',sync); return () => window.removeEventListener('popstate',sync);
  },[]);
  const label = t('三维场景。方向键旋转，加减键缩放，Home 复位。','3D scene. Arrow keys orbit, plus and minus zoom, Home resets the camera.');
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
  const modeReady = mode === 'overview' || !!focus && (mode === 'follow' || focus.yaw !== null && focus.alive !== false);
  const visibleMode = modeReady ? mode : 'overview';
  useEffect(() => {
    engine.current?.update({scene, selected, mode:visibleMode, names, events:marks,
      tracks: trails && projectiles?.status === 'ready' ? projectiles.tracks : empty,
      windowTicks: scene.tickSeconds && scene.tickSeconds > 0 ? Math.round(.7 / scene.tickSeconds) : 1});
  },[scene,selected,visibleMode,names,marks,projectiles,trails,attempt]);
  const viewNames = {overview:t('全景','Overview'),follow:t('跟随','Follow'),pov:t('第一人称','First person')};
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
      <div className="replay3d-modes" role="group" aria-label={t('观察镜头','Camera')}>
        {views.map(camera => <button type="button" key={camera} data-camera-mode={camera}
          aria-pressed={mode === camera} disabled={!!issue || camera !== 'overview' && (!focus || camera === 'pov' && (focus.yaw === null || focus.alive === false))}
          onClick={() => changeCamera(camera)}><Icon name={camera === 'overview' ? 'map' : camera === 'follow' ? 'target' : 'eye'}/>{viewNames[camera]}</button>)}
      </div>
      <div className="replay3d-display">
        <label><input type="checkbox" checked={names} disabled={visibleMode === 'pov'} onChange={e => setNames(e.target.checked)}/>{t('玩家名','Names')}</label>
        <label><input type="checkbox" checked={trails} disabled={projectiles?.status !== 'ready'} onChange={e => setTrails(e.target.checked)}/>{t('弹体轨迹','Projectile trails')}</label>
      </div>
    </div>
    <div className="replay3d-frame">
      <div ref={host} className="replay3d-view" inert={!!issue}/>
      {!issue && killFeed}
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
    <div className="replay3d-status">
      <span>{sample}</span>
      <span>{!modeReady ? t('此刻缺少镜头所需的玩家状态，显示全景','Showing overview while this camera lacks player data') :
        visibleMode === 'pov' ? (focus?.pitch === null ? t('俯仰未知，水平视线 · 估算眼高','Pitch unknown · horizontal view · estimated eye height') :
          t('录像视角 · 估算眼高','Recorded aim · estimated eye height')) : !focus ?
          t('点选玩家可跟随 · 拖动旋转，滚轮缩放','Select a player to follow · drag to orbit, scroll to zoom') :
          t('拖动旋转 · 滚轮缩放','Drag to orbit · scroll to zoom')}</span>
    </div>
    <ReplayMapLayer mapName={scene.map.name} patch={scene.map.patch} radarZ={scene.bounds.min.z-12} focusZ={focus?.position.z} cameraMode={visibleMode} lang={lang} onLayer={attach}/>
    <details className="replay3d-observations">
      <summary>{t('样本与场景说明','Samples and scene details')}</summary>
      <p>{t('人物脚点与朝向取自录像。人物使用示意模型。全景及跟随镜头中的姓名标签可穿过地图。','Actor feet and aim come from the demo. Avatars are schematic. Overview and follow labels can appear through the map.')}</p>
      <p>{t('事件环表示事件原点或该 tick 的相关玩家脚点。弹体取最近的已记录位置，尾迹连接之前约 0.7 秒的样本。','Event rings mark recorded event origins or same-tick actor feet. Projectiles use the latest recorded position. Trails join samples from the preceding 0.7 seconds.')}</p>
      <p>{t('弹体记录','Projectile tracks')} · {projectiles?.status === 'ready' ? projectiles.tracks.length : projectiles?.status === 'unavailable' ? t('不可用','Unavailable') : t('等待数据','Awaiting data')}
        {projectiles?.reason && ' · '+projectiles.reason}</p>
      {focus && <p className="replay3d-numbers">{focus.name} · XYZ {Object.values(focus.position).map(v => v.toFixed(1)).join(' / ')}
        {' · Yaw '}{focus.yaw?.toFixed(1) ?? '?'}° · Pitch {focus.pitch?.toFixed(1) ?? '?'}°</p>}
      <p>{t('画布快捷键：方向键旋转，+ / − 缩放，Home 复位，空格播放或暂停，逗号和句号逐 tick 移动。全景可右键平移。','Focus the canvas. Arrows orbit, + / − zoom, Home resets, Space plays or pauses, and comma or period steps a tick. Right-drag pans in overview.')}</p>
    </details>
  </section>;
}

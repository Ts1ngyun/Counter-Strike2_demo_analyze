import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import type {CameraMode} from '../replay3d/scene';
import {L, type Lang} from '../../i18n';
import {checkMeshSize, collisionSurface, readCollision} from './mesh';
import {getRadar, radarSurface} from './radar';
import './map.css';

export {getRadarBounds} from './radar';

type Props = {mapName: string; patch: string | number | null; radarZ?: number; focusZ?: number | null;
  cameraMode?: CameraMode; lang: Lang; onLayer: (layer: THREE.Group | null) => void};
type Metadata = {state: string; patch_version?: string; client_version?: string};
type Source = {mesh: ReturnType<typeof collisionSurface>; triangles: number; localFile: boolean; metadata: Metadata};
type Mode = 'collision' | 'radar' | 'none';
type MapStatus = 'loading' | 'missing' | 'failed' | 'ready';

export default function ReplayMapLayer(props: Props) {
  return <MapLayer key={props.mapName} {...props}/>;
}

function MapLayer({mapName, patch, radarZ = 0, focusZ, cameraMode = 'overview', lang, onLayer}: Props) {
  const t = (zh: string, en: string) => L(zh, en, lang);
  const sendLayer = useRef(onLayer);
  sendLayer.current = onLayer;
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<'name' | 'size' | null>(null);
  const [status, setStatus] = useState<MapStatus>('loading');
  const [source, setSource] = useState<Source | null>(null);
  const [preferred, setPreferred] = useState<Mode>('collision');
  const [cut, setCut] = useState<'auto' | 'open'>('auto');
  const [floor, setFloor] = useState<'auto' | 'upper' | 'lower'>('auto');
  const [radar, setRadar] = useState<Awaited<ReturnType<typeof getRadar>>>(null);
  const [radarError, setRadarError] = useState(false);
  const [sheet, setSheet] = useState<Awaited<ReturnType<typeof radarSurface>> | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const split = radar?.verticalsections?.lower?.AltitudeMax;
  const lower = split != null && (floor === 'lower' || floor === 'auto' && focusZ != null && focusZ < Number(split));
  const mode: Mode = preferred === 'collision' && !source ? 'radar' : preferred;

  useEffect(() => {
    let active = true;
    getRadar(mapName).then(value => {if (active) setRadar(value);}).catch(() => {if (active) setRadarError(true);});
    return () => {active = false;};
  }, [mapName]);

  useEffect(() => {
    let active = true;
    let loaded: Awaited<ReturnType<typeof radarSurface>> | null = null;
    setSheet(null);
    if (!radar || mode !== 'radar') return;
    setRadarError(false);
    const dispose = (item: NonNullable<typeof loaded>) => {
      item.geometry.dispose(); item.material.map?.dispose(); item.material.dispose();
    };
    radarSurface(mapName, radar, lower).then(item => {
      if (!active) {dispose(item); return;}
      loaded = item; setSheet(item);
    }).catch(() => {if (active) setRadarError(true);});
    return () => {active = false; if (loaded) dispose(loaded);};
  }, [mapName, radar, lower, mode]);

  useEffect(() => {
    const abort = new AbortController();
    let loaded: Source['mesh'] | null = null;
    setStatus('loading'); setSource(null);
    async function load() {
      const base = '/api/replay-maps/' + encodeURIComponent(mapName);
      const query = patch != null ? '?patch=' + encodeURIComponent(String(patch)) : '';
      let metadata: Metadata = {state: 'ready'};
      let buffer: ArrayBuffer;
      if (file) {
        checkMeshSize(file.size);
        buffer = await file.arrayBuffer();
      } else {
        if (!mapName || !/^[a-zA-Z0-9_-]+$/.test(mapName)) {setStatus('missing'); return;}
        const response = await fetch(base + '/metadata' + query, {signal: abort.signal});
        if (!response.ok) throw new Error('metadata');
        metadata = await response.json();
        if (abort.signal.aborted) return;
        if (metadata.state !== 'ready') {setStatus(metadata.state === 'missing' ? 'missing' : 'failed'); return;}
        const asset = await fetch(base + '/geometry' + query, {signal: abort.signal});
        if (!asset.ok) throw new Error('fetch');
        const bytes = asset.headers.get('content-length');
        if (bytes) checkMeshSize(Number(bytes));
        buffer = await asset.arrayBuffer();
      }
      if (abort.signal.aborted) return;
      const {geometry, triangles} = readCollision(buffer);
      loaded = collisionSurface(geometry);
      setSource({mesh: loaded, triangles, localFile: !!file, metadata}); setStatus('ready');
    }
    load().catch(() => {if (!abort.signal.aborted) setStatus('failed');});
    return () => {abort.abort(); if (loaded) {loaded.geometry.dispose(); loaded.material.dispose();}};
  }, [mapName, patch, file]);

  useEffect(() => {
    const item = mode === 'collision' ? source?.mesh : mode === 'radar' ? sheet : null;
    if (!item) {sendLayer.current(null); return;}
    const group = new THREE.Group();
    group.name = mapName + '/' + mode;
    group.userData.mode = mode;
    group.add(item);
    groupRef.current = group;
    sendLayer.current(group);
    return () => {groupRef.current = null; sendLayer.current(null); group.remove(item);};
  }, [mapName, mode, source, sheet]);

  useEffect(() => {
    if (mode === 'radar' && sheet) sheet.position.y = Number.isFinite(radarZ) ? radarZ : 0;
    if (mode === 'collision' && source) {
      source.mesh.material.uniforms.cutHeight.value = cut === 'auto' && cameraMode !== 'pov' && focusZ != null && Number.isFinite(focusZ)
        ? focusZ + 112 : 1e10;
    }
    if (groupRef.current) sendLayer.current(groupRef.current);
  }, [source, sheet, mode, radarZ, cut, cameraMode, focusZ]);

  function choose(input: HTMLInputElement) {
    const next = input.files?.[0];
    input.value = '';
    if (!next) return;
    if (next.name.toLowerCase() !== mapName.toLowerCase() + '.mesh') {setError('name'); return;}
    try {checkMeshSize(next.size);} catch {setError('size'); return;}
    setError(null); setFile(next); setPreferred('collision');
  }
  const meshPatch = source?.metadata.patch_version;
  const comparable = meshPatch && patch != null && /^[.\d]+$/.test(String(patch));
  const samePatch = comparable && meshPatch.replaceAll('.', '') === String(patch).replaceAll('.', '');
  const statusText = status === 'loading' ? t('正在读取地图几何', 'Loading geometry')
    : status === 'failed' ? t('地图网格读取失败', 'Map mesh could not be read')
    : source ? t('碰撞网格就绪', 'Collision mesh ready') : t('本机未安装该地图网格', 'No local mesh for this map');
  const mapText = mode === 'collision' ? t('碰撞地图', 'Collision map')
    : mode === 'radar' && sheet ? t('雷达参考平面', 'Radar reference plane') : t('世界坐标', 'World coordinates');
  return <div className="replay-map-layer">
    <details>
      <summary><span>{mapText}</span><span className="replay-map-meta">{source && mode === 'collision'
        ? source.triangles.toLocaleString(lang === 'en' ? 'en' : 'zh-CN') + t(' 个三角面', ' triangles')
        : statusText}</span></summary>
      <div className="replay-map-options">
        <label>{t('地图图层', 'Map layer')}<select value={mode} onChange={e => setPreferred(e.target.value as Mode)}>
          <option value="collision" disabled={!source}>{t('三维碰撞网格', '3D collision mesh')}</option>
          <option value="radar" disabled={!radar}>{t('雷达参考平面', 'Radar reference plane')}</option>
          <option value="none">{t('仅世界坐标', 'World coordinates only')}</option>
        </select></label>
        {mode === 'collision' && <label>{t('建筑剖切', 'Building cutaway')}<select value={cut} onChange={e => setCut(e.target.value as typeof cut)}>
          <option value="auto">{t('关注玩家上方剖切', 'Cut above focused player')}</option>
          <option value="open">{t('完整高度', 'Full height')}</option>
        </select></label>}
        {mode === 'radar' && split != null && <label>{t('雷达楼层', 'Radar floor')}<select value={floor} onChange={e => setFloor(e.target.value as typeof floor)}>
          <option value="auto">{t('跟随关注玩家', 'Follow focused player')}</option><option value="upper">{t('上层','Upper')}</option><option value="lower">{t('下层','Lower')}</option>
        </select></label>}
        <label>{t('导入本地碰撞网格', 'Import local mesh')}<input type="file" accept=".mesh" onChange={e => choose(e.currentTarget)}/></label>
        {file && <button type="button" onClick={() => {setFile(null); setError(null);}}>{t('使用已安装地图', 'Use installed map')}</button>}
      </div>
      {error && <p role="alert">{error === 'name' ? t('所选文件须属于当前地图', 'Choose the file for this map') + ' · ' + mapName + '.mesh' : t('文件大小不支持，最大 96 MiB。','File size is unsupported. Maximum 96 MiB.')}</p>}
      {status === 'failed' && <p role="alert">{t('地图文件损坏、格式不支持或暂时无法读取。可重新导入 Awpy AWMH v1 文件。', 'The mesh could not be decoded or opened. Import an Awpy AWMH v1 file to retry.')}</p>}
      {mode === 'collision' && source && <p>{source.localFile ? file?.name : t('本机地图目录', 'Installed map directory')}
        {' · AWMH v1 · '}{t('地图补丁', 'Map patch')} {meshPatch || t('未知','unknown')} · {t('录像补丁','Demo patch')} {patch || t('未知','unknown')}
        {' · '}{samePatch ? t('补丁号相符，地图修订未核实。','Patch numbers match. Map revision is unverified.') : comparable
          ? t('补丁号不同，布局可能有差异。','Patch numbers differ. Layouts may vary.') : t('版本匹配未知。','Version match unknown.')}
        {' '}{t('显示经过简化的静态碰撞表面。第一人称保留完整高度。','Shows simplified static collision surfaces. First person keeps the full height.')}</p>}
      {mode === 'radar' && <p>{radarError || !radar ? t('该地图没有可用的雷达图。','No radar image is available for this map.')
        : t('Valve / Awpy-data 1.41.9.2。XY 按雷达标定，平面高度仅供参考。','Valve / Awpy-data 1.41.9.2. XY uses radar calibration. Plane height is for reference.')}</p>}
      {!source && status !== 'loading' && <p>{t('可选择当前地图的 Awpy 碰撞模型，文件仅在此浏览器读取。', 'Choose an Awpy collision mesh for this map. The file stays in this browser.')} {mapName}.mesh</p>}
    </details>
  </div>;
}

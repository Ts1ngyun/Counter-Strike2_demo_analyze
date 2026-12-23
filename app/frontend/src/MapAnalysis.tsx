import {localizeError} from './app/api';
import {useEffect, useMemo, useRef, useState} from 'react';
import Icon from './ui/Icon';
import {Callout, EmptyState, Field, Segmented, Spinner} from './ui/primitives';
import './MapAnalysis.css';
import {useI18n} from './i18n';
import {tr} from './i18n';
import {serverText} from './explain/serverText';
import {roundTag} from './components/analysis';

type Obj = Record<string, any>;
type Bounds = {xMin: number; xMax: number; yMin: number; yMax: number};
type Props = {jobId: string; result: any | null; onReplay: (focus: {tick: number; round_id?: string; player_id?: string}, jobId?: string) => void};

const LAYER_NAMES: Record<string, string> = {fire: '武器使用', death: '死亡', throw: '道具投掷', detonation: '爆开 / 起燃', utility: '投掷 + 爆开'};
const LAYER_COLORS: Record<string, string> = {fire: 'accent', death: 'ink', throw: 'accent2', detonation: 'warn'};

async function get(path: string, signal?: AbortSignal) {
  const r = await fetch(path, {signal});
  const d = await r.json();
  if (!r.ok) throw Error(typeof d.detail === 'string' ? localizeError(d.detail,r.status) : tr('地图数据请求失败', 'Map data request failed'));
  return d;
}
function prettyMap(name?: string | null) {
  return name ? name.replace(/^(de_|cs_)/, '').split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '';
}
function cssColor(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export default function MapAnalysis({jobId, result, onReplay}: Props) {
  const {lang} = useI18n();
  const T = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [profiles, setProfiles] = useState<Obj[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [profilesError, setProfilesError] = useState('');
  const [source, setSource] = useState('');
  const [player, setPlayer] = useState('');
  const [group, setGroup] = useState('');
  const [data, setData] = useState<Obj | null>(null);
  const [layer, setLayer] = useState('fire');
  const [side, setSide] = useState('');
  const [round, setRound] = useState('');
  const [normal, setNormal] = useState(false);
  const [mode, setMode] = useState('heat');
  const [maps, setMaps] = useState<Obj>({});
  const [mapMode, setMapMode] = useState('radar');
  const [floor, setFloor] = useState('all');
  const [zMin, setZMin] = useState('');
  const [zMax, setZMax] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [extraOpen, setExtraOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const pointsRef = useRef<{x: number; y: number; event: Obj}[]>([]);

  const resetSpatialFilters = () => { setRound(''); setOffset(0); setFloor('all'); setZMin(''); setZMax(''); };
  const loadProfiles = () => { setProfilesError(''); setProfilesLoaded(false); get('/api/profiles').then(setProfiles).catch(e => setProfilesError(e.message)).finally(() => setProfilesLoaded(true)); };

  useEffect(() => { loadProfiles(); fetch('/maps/map_data.json').then(r => r.ok ? r.json() : {}).then(setMaps).catch(() => {}); }, []);
  useEffect(() => { if (source) return; setPlayer(''); setGroup(''); setData(null); resetSpatialFilters(); }, [jobId]);

  const selectedGroup = data?.groups?.find((g: Obj) => g.group === group);
  const mapName = selectedGroup?.map_name || data?.map_name || (!source ? result?.demo?.header?.map_name : undefined);
  const radar = maps[mapName];
  const custom = useMemo(() => {
    try {
      const c = JSON.parse(localStorage.getItem('cs2-replay-map:' + mapName) || 'null');
      return c && typeof c.image === 'string' && c.image.startsWith('data:image/') && [c.xMin, c.xMax, c.yMin, c.yMax].every(Number.isFinite) && c.xMin < c.xMax && c.yMin < c.yMax ? c : null;
    } catch { return null; }
  }, [mapName]);
  const radarOK = !!radar && mapName !== 'rush_001';
  const effectiveMapMode = mapMode === 'radar' && !radarOK ? 'world' : mapMode;
  const fixedBounds: Bounds | undefined = effectiveMapMode === 'custom' && custom ? custom : effectiveMapMode === 'radar' && radarOK ? {xMin: radar.pos_x, xMax: radar.pos_x + 1024 * radar.scale, yMin: radar.pos_y - 1024 * radar.scale, yMax: radar.pos_y} : undefined;
  const split = effectiveMapMode === 'custom' ? custom?.splitZ : effectiveMapMode === 'radar' ? radar?.verticalsections?.lower?.AltitudeMax : undefined;
  const lower = Number.isFinite(Number(split)) && split !== undefined;
  const boundsKey = fixedBounds ? JSON.stringify(fixedBounds) : '';

  useEffect(() => { setOffset(0); }, [player, group, layer, side, round, normal, mapMode, floor, zMin, zMax]);
  useEffect(() => { setImageFailed(false); }, [mapName, mapMode, floor]);

  useEffect(() => {
    if (!source && !jobId) { setData(null); setBusy(false); setError(''); return; }
    const controller = new AbortController(); setBusy(true); setError('');
    const q = new URLSearchParams({layer, side, normalize: String(normal), offset: String(offset), limit: '150', bins: '96'});
    if (round && source) {
      const [numberOrJob, internal] = round.split(':');
      if (internal) { q.set('source_job', numberOrJob); q.set('round_id', internal); }
      else q.set('official_round', numberOrJob);
    } else if (round) q.set('round_id', round);
    if (player) q.set('player_id', player);
    if (source && group) q.set('group', group);
    if (fixedBounds) { q.set('x_min', String(fixedBounds.xMin)); q.set('x_max', String(fixedBounds.xMax)); q.set('y_min', String(fixedBounds.yMin)); q.set('y_max', String(fixedBounds.yMax)); }
    if (lower && floor !== 'all') q.set(floor === 'lower' ? 'z_max' : 'z_min', String(split));
    if (zMin !== '' && Number.isFinite(Number(zMin))) q.set('z_min', zMin);
    if (zMax !== '' && Number.isFinite(Number(zMax))) q.set('z_max', zMax);
    const base = source ? '/api/profiles/' + encodeURIComponent(source) + '/spatial' : '/api/jobs/' + encodeURIComponent(jobId) + '/spatial';
    get(base + '?' + q, controller.signal).then(d => setData(d)).catch(e => { if (e.name !== 'AbortError') setError(e.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [jobId, source, player, group, layer, side, round, normal, offset, boundsKey, floor, zMin, zMax, lower, split]);

  const image = effectiveMapMode === 'custom' && custom ? custom.image : effectiveMapMode === 'radar' && radarOK ? '/maps/' + mapName + (floor === 'lower' && lower ? '_lower' : '') + '.png' : null;
  const bounds: Bounds | undefined = fixedBounds || data?.bounds;
  const project = (x: number, y: number): [number, number] => bounds ? [(x - bounds.xMin) / (bounds.xMax - bounds.xMin), (bounds.yMax - y) / (bounds.yMax - bounds.yMin)] : [0, 0];
  const cells = data?.cells || [];
  const max = Math.max(...cells.map((c: Obj) => c.value || 0), 0);
  const players = data?.players || result?.players || [];
  const eventPage: Obj[] = data?.events || [];
  // Round numbers only exist per match, so cross-match views keep the shared id.
  const unknownRound = (id: string) => T('正式编号未知', 'Official round unknown') + ' · ' + id;
  const eventRound = (e: Obj) => source
    ? (Number.isInteger(e.official_round) ? 'R' + e.official_round : unknownRound(e.round_id))
    : roundTag(result?.rounds, e.round_id);
  const openReplay = (e: Obj) => onReplay({tick: e.tick, round_id: e.round_id, player_id: e.player_id}, e.job_id);
  const layerText = (key: string) => lang === 'en' ? ({fire:'Weapon use', death:'Deaths', throw:'Throws', detonation:'Detonation', utility:'Utility'}[key] || key) : (LAYER_NAMES[key] || key);
  const layerLabel = layerText(layer);
  const activeLayers = layer === 'utility' ? ['throw', 'detonation'] : [layer];

  useEffect(() => {
    if (!image) { imageRef.current = null; draw(); return; }
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) { imageRef.current = img; draw(); } };
    img.onerror = () => { if (!cancelled) { setImageFailed(true); imageRef.current = null; draw(); } };
    img.src = image;
    return () => { cancelled = true; };
  }, [image]);

  function draw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = Math.max(1, Math.round(canvas.clientWidth));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(width * dpr); }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const surface = '#0b0e0f';
    const accent = cssColor('--accent', '#0b6a72');
    const accent2 = cssColor('--accent-2', '#8c7444');
    const ink2 = cssColor('--text-2', '#3f474b');
    const warn = cssColor('--warn', '#74560f');
    const line = cssColor('--border', 'rgba(22,25,27,.13)');
    ctx.fillStyle = surface; ctx.fillRect(0, 0, size, size);

    if (imageRef.current && !imageFailed) {
      ctx.globalAlpha = 0.82;
      ctx.filter = 'grayscale(.35) contrast(1.05) brightness(1.08)';
      ctx.drawImage(imageRef.current, 0, 0, size, size);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = line; ctx.lineWidth = Math.max(1, size / 1000);
      for (let i = 1; i < 10; i++) { ctx.beginPath(); ctx.moveTo(size * i / 10, 0); ctx.lineTo(size * i / 10, size); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, size * i / 10); ctx.lineTo(size, size * i / 10); ctx.stroke(); }
    }

    if (mode === 'heat') {
      const bins = Number(data?.bins) || 96;
      const small = document.createElement('canvas'); small.width = bins; small.height = bins;
      const sctx = small.getContext('2d');
      if (sctx) {
        for (const c of cells) {
          if (typeof c.value !== 'number' || c.value <= 0) continue;
          const strength = Math.min(1, Math.sqrt(c.value / (max || 1)));
          sctx.globalAlpha = 0.12 + strength * 0.88;
          sctx.fillStyle = accent;
          sctx.fillRect(c.x, c.y, 1.5, 1.5);
        }
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = .9;
        ctx.filter = 'blur(' + Math.max(8, size / 70) + 'px)';
        ctx.drawImage(small, 0, 0, size, size);
        ctx.restore();
      }
    } else {
      const pts: {x: number; y: number; event: Obj}[] = [];
      const base = Math.max(3, size / 170);
      for (const e of eventPage) {
        const [u, v] = project(e.x, e.y);
        if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const cx = u * size, cy = v * size;
        const color = LAYER_COLORS[e.layer] === 'ink' ? ink2 : LAYER_COLORS[e.layer] === 'warn' ? warn : LAYER_COLORS[e.layer] === 'accent2' ? accent2 : accent;
        ctx.beginPath(); ctx.arc(cx, cy, e.layer === 'detonation' ? base * 1.4 : base, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.globalAlpha = e.layer === 'detonation' ? 0.55 : 0.9; ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = Math.max(1, size / 700); ctx.strokeStyle = surface; ctx.stroke();
        if (e.layer === 'detonation') { ctx.beginPath(); ctx.arc(cx, cy, base * 2.4, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(1.5, size / 500); ctx.stroke(); ctx.globalAlpha = 1; }
        pts.push({x: cx / dpr, y: cy / dpr, event: e});
      }
      pointsRef.current = pts;
      return;
    }
    pointsRef.current = [];
  }

  useEffect(() => {
    draw();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    const onZoom = () => draw();
    window.addEventListener('resize', onZoom);
    const themeObserver = new MutationObserver(() => draw());
    themeObserver.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'data-palette', 'data-style']});
    return () => { observer.disconnect(); window.removeEventListener('resize', onZoom); themeObserver.disconnect(); };
  }, [data, mode, layer, image, imageFailed, zoom, boundsKey, max, normal]);

  function handleCanvasClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (mode !== 'points') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let nearest: {x: number; y: number; event: Obj} | null = null;
    let best = 14 * 14;
    for (const p of pointsRef.current) {
      const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d < best) { best = d; nearest = p; }
    }
    if (nearest) openReplay(nearest.event);
  }

  const ready = data?.status === 'ready';
  const showEmpty = !source && !jobId;

  return (
    <section className="map-page">
      <header className="map-mast">
        <div className="map-mast-index"><span>04</span><small>SPATIAL WORKSPACE</small></div>
        <div className="map-mast-main">
          <span className="rule-code">{source ? 'ARCHIVE OVERLAY / SPATIAL' : 'MATCH SPATIAL / LOCAL'}</span>
          <h1>{prettyMap(mapName) || T('空间工作区','Spatial workspace')}<span>MAP STUDY</span></h1>
          <p>{source ? T('跨场空间叠加','Cross-match spatial overlay') : T('单场比赛空间复盘','Single-match spatial review')} · {T('真实坐标 · 不生成模拟轨迹','real coordinates · no simulated paths')}</p>
        </div>
        <div className="map-mast-facts">
          <div><span>{T('事件','Events')}</span><strong>{data?.total ?? '—'}</strong></div>
          <div><span>{T('完整回合','Complete rounds')}</span><strong>{data?.round_count ?? '—'}</strong></div>
          <div><span>{T('来源','Sources')}</span><strong>{data?.source_count ?? '—'}</strong></div>
        </div>
      </header>
      <div className="map-command">
        <div className="map-command-row">
          <label className="field"><span className="field-label">{T('数据来源','Source')}</span>
            <select value={source} onChange={e => { setSource(e.target.value); setPlayer(''); setGroup(''); setData(null); setError(''); resetSpatialFilters(); }}>
              <option value="" disabled={!jobId}>{jobId ? T('当前 Demo','Current demo') : T('选择个人档案','Choose archive')}</option>
              {profiles.map(p => <option key={p.id} value={p.id}>{T('档案','Archive')} · {p.name}</option>)}
            </select>
          </label>
          <label className="field"><span className="field-label">{T('玩家','Player')}</span>
            <select value={player} onChange={e => { setPlayer(e.target.value); setGroup(''); resetSpatialFilters(); }}>
              <option value="">{T('默认首位玩家','First player by default')}</option>
              {players.map((p: Obj) => <option key={p.player_id} value={p.player_id}>{p.name} · {p.player_id}</option>)}
            </select>
          </label>
          {source && <label className="field"><span className="field-label">{T('地图 / 版本分组','Map / version group')}</span>
            <select value={group} onChange={e => { setGroup(e.target.value); resetSpatialFilters(); }}>
              <option value="">{T('默认最近分组','Most recent group')}</option>
              {(data?.groups || []).map((g: Obj) => <option key={g.group} value={g.group}>{(g.map_name || tr('地图未知', 'Unknown map')) + ' · ' + (g.patch_version || tr('版本未知', 'unknown patch')) + ' · ' + g.group.slice(0, 6) + ' · ' + g.demos + tr(' 场', ' demos')}</option>)}
            </select>
          </label>}
          <label className="field"><span className="field-label">{T('记录图层','Recorded layer')}</span>
            <select value={layer} onChange={e => setLayer(e.target.value)}>{Object.keys(LAYER_NAMES).map(k => <option key={k} value={k}>{layerText(k)}</option>)}</select>
          </label>
        </div>
        <button type="button" className="map-extra-toggle" aria-expanded={extraOpen} onClick={() => setExtraOpen(v => !v)}>{extraOpen ? T('收起显示设置','Hide display settings') : T('更多显示设置','More display settings')}</button>
        <div className={'map-command-row map-command-secondary' + (extraOpen ? ' open' : '')}>
          <label className="field"><span className="field-label">{T('阵营','Side')}</span>
            <select value={side} onChange={e => setSide(e.target.value)}><option value="">{T('全部阵营','All sides')}</option><option value="2">T</option><option value="3">CT</option></select>
          </label>
          <label className="field"><span className="field-label">{T('回合','Round')}</span>
            <select value={round} onChange={e => setRound(e.target.value)}><option value="">{T('全部完整回合','All complete rounds')}</option>{source ? <>
              {(data?.numbered_rounds || []).map((r: Obj) => <option key={r.number} value={r.number}>R{r.number} · {r.sources} {T('场','matches')}</option>)}
              {(data?.unnumbered_rounds || []).map((r: Obj) => <option key={r.job_id + ':' + r.round_id} value={r.job_id + ':' + r.round_id}>{unknownRound(r.round_id)} · {(r.demo_hash || r.job_id).slice(0, 8)}</option>)}
            </> : (data?.rounds || []).map((id: string) => <option key={id} value={id}>{roundTag(result?.rounds, id)}</option>)}</select>
          </label>
          <Segmented label={T('显示方式','Display mode')} value={mode} onChange={setMode} options={[{value: 'heat', label: T('热力分布','Heat')}, {value: 'points', label: T(tr('事件落点', 'event points'),'Event points')}]} />
          <label className="field"><span className="field-label">{T('底图','Base map')}</span>
            <select value={mapMode} onChange={e => setMapMode(e.target.value)}><option value="radar" disabled={!radarOK}>{T('离线雷达','Offline radar')}</option><option value="world">{T('世界坐标','World coordinates')}</option><option value="custom" disabled={!custom}>{T('回放本地校准','Replay local calibration')}</option></select>
          </label>
          {lower && <label className="field"><span className="field-label">{T('楼层','Floor')}</span><select value={floor} onChange={e => setFloor(e.target.value)}><option value="all">{T('全部楼层','All floors')}</option><option value="upper">{T('上层','Upper')} Z ≥ {split}</option><option value="lower">{T('下层','Lower')} Z &lt; {split}</option></select></label>}
          <label className="field z-field"><span className="field-label">{T('Z 下限','Z min')}</span><input type="number" value={zMin} onChange={e => setZMin(e.target.value)} placeholder={T('不限','any')} /></label>
          <label className="field z-field"><span className="field-label">{T('Z 上限（不含）','Z max (exclusive)')}</span><input type="number" value={zMax} onChange={e => setZMax(e.target.value)} placeholder={T('不限','any')} /></label>
          <label className="map-normal"><input type="checkbox" checked={normal} onChange={e => setNormal(e.target.checked)} />{T('每百参战回合','Per 100 rounds')}</label>
          <span className="map-zoom" role="group" aria-label={T('地图缩放','Map zoom')}>
            <button type="button" onClick={() => setZoom(z => Math.max(1, z - .5))} disabled={zoom <= 1} aria-label={tr('缩小地图', 'Zoom out')}><Icon name="minus" size={13} /></button>
            <span>{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom(z => Math.min(2.5, z + .5))} disabled={zoom >= 2.5} aria-label={tr('放大地图', 'Zoom in')}><Icon name="plus" size={13} /></button>
          </span>
        </div>
      </div>

      {error && <p className="map-error" role="alert">{error}</p>}
      {profilesError && <p className="map-error" role="alert">{tr('个人档案列表加载失败：', 'Could not load archives: ')}{profilesError} <button onClick={loadProfiles}>{tr('重试', 'Retry')}</button></p>}
      {busy && <p className="map-status" role="status"><Spinner label={tr('正在汇总地图记录…', 'Aggregating map records…')} /></p>}
      {showEmpty && <EmptyState icon="map" title={tr('先选择一场比赛或一份档案', 'Choose a match or archive first')}><p>{!profilesLoaded ? tr('正在加载个人档案…', 'Loading archives…') : profilesError ? tr('个人档案列表暂不可用，请重试或先打开一个已完成的 Demo。', 'Archives are unavailable; retry or open a finished demo first.') : !profiles.length ? tr('尚无个人存档。先打开已完成的 Demo，再把所选玩家保存到个人存档。', 'No archives yet. Open a finished demo and save a player to an archive.') : tr('选择一份个人存档，或先打开一个已完成的 Demo。', 'Choose an archive or open a finished demo.')}</p></EmptyState>}
      {!busy && !error && (data?.status === 'needs_refresh' || data?.status === 'empty') && <Callout tone="warn" title={tr('这个来源还没有可用的空间快照', 'This source has no spatial snapshot yet')}>{serverText(data.reason)}{source && data.legacy_sources > 0 ? tr('。旧存档需重新保存以收录空间快照。', '. Older archives must be saved again to include spatial snapshots.') : ''}</Callout>}

      {ready && (
        <>
          <div className="map-workspace">
            <div className="map-board" style={{'--zoom': zoom} as any}>
              <div className="map-board-scroll">
                <div className="map-canvas-wrap">
                  <canvas ref={canvasRef} className="map-canvas" onClick={handleCanvasClick} role="img"
                    aria-label={(mapName || tr('未知地图', 'Unknown map')) + ' ' + layerLabel + ' ' + (mode === 'heat' ? tr('热力图', 'heatmap') : tr('事件落点', 'event points')) + (mode === 'points' ? tr('，点击点位打开回放', ', click a point to open replay') : '')} />
                  <div className="map-board-label">
                    <span className="map-board-map">{mapName || tr('地图未知', 'Unknown map')}</span>
                    <span>{layerLabel} · {mode === 'heat' ? T('密度分布','density') : T('当前页事件落点','event points on this page')} · {image && !imageFailed ? T('已校准俯视底图','calibrated top-down map') : T('世界坐标 · 无墙体信息','world coordinates · no wall data')}</span>
                  </div>
                  <div className="map-legend">
                    {activeLayers.map(l => <span key={l}><i className={'legend-dot legend-' + l} />{layerText(l)}{l === 'detonation' ? T(' · 双环',' · double ring') : ''}</span>)}
                    {mode === 'heat' && <span className="map-legend-scale">0 <i className="legend-ramp" /> {max.toFixed(normal ? 1 : 0)}</span>}
                  </div>
                </div>
              </div>
              <div className="map-board-foot">
                <span>{mode === 'points' ? T('点击点位打开 2D 回放。落点只显示下方当前页。','Click a point to open 2D replay. Points show only the current page.') : T('高斯密度汇总全部已定位记录，与事件列表分页无关。','Gaussian density summarizes all located records, independent of event paging.')}</span>
                <span>{zoom > 1 ? T('地图已放大；滚动查看，标记随底图一起缩放。','Map is zoomed; scroll to view, markers scale with the basemap.') : T('缩放或窗口变化时，标记与底图保持同一投影。','Markers keep the same projection as the basemap when zooming or resizing.')}</span>
              </div>
            </div>

            <aside className="map-side">
              <div className="map-side-head"><span className="eyebrow">Summary</span><h3>{layerLabel}</h3></div>
              <div className="map-total"><strong>{data.total.toLocaleString()}</strong><span>{T('条已定位事件','located events')}</span></div>
              <div className="map-stat-list">
                <div><span>{T('完整参战回合','Complete rounds')}</span><b>{data.round_count ?? '—'}</b></div>
                <div><span>{T('来源快照','Source snapshots')}</span><b>{data.source_count ?? 0}</b></div>
                <div><span>{T('当前单位','Unit')}</span><b>{data.unit && !['次','事件数'].includes(String(data.unit)) ? data.unit : T('次','count')}</b></div>
                <div><span>{T('底图外','Outside map')}</span><b>{data.clipped ?? 0}</b></div>
                <div><span>{T('缺失位置','Missing positions')}</span><b>{data.missing_positions_unfiltered ?? 0}</b></div>
                {!!data.legacy_sources && <div><span>{T('旧快照未收录','Legacy snapshots excluded')}</span><b>{data.legacy_sources}</b></div>}
                {!!data.unavailable_sources && <div><span>{T('不可用快照','Unavailable snapshots')}</span><b>{data.unavailable_sources}</b></div>}
              </div>
              {normal && !data.round_count && <p className="map-warn">{T('缺少参战回合分母，归一化数值不可用。','Missing a round denominator; normalized values are unavailable.')}</p>}
              {!!data.round_count && normal && <p className="map-note">{T('每百参战回合','Per 100 rounds')} = {T('计数','count')} × 100 / {data.round_count}. {T('楼层与 Z 筛选不改变分母。','Floor and Z filters do not change the denominator.')}</p>}
              <p className="map-note">{T('只合并同一 SteamID、同一地图与兼容版本；版本未知时逐场隔离。投掷点为实心点，爆开点为双环，不存在推算连线。','Only the same SteamID, map and compatible version are merged; unknown versions stay isolated. Throws are filled dots, detonations double rings, with no inferred lines.')}</p>
              {!data.total && <p className="map-warn">{T('此筛选没有可定位记录；不代表未采集的事件类型从未发生。','No located records for this filter; this does not prove an event type never occurred.')}</p>}
            </aside>
          </div>

          <details className="map-events-wrap">
            <summary>{T('事件明细','Event detail')} · {data.total} {T('条','rows')} ({T('展开显示当前页','expand to show this page')})</summary>
            <section className="map-events">
            <div className="section-head">
              <div><h3>{T('事件明细','Event detail')}</h3><p>{T('第','Rows')} {data.total ? offset + 1 : 0}–{Math.min(offset + 150, data.total)} / {data.total} · {T('第','page')} {Math.floor(offset / 150) + 1} / {Math.max(1, Math.ceil(data.total / 150))}. {T('汇总网格不受分页影响。','Aggregate grid is independent of paging.')}</p></div>
              <div className="evidence-pager"><button disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 150))}>{T('上一页','Previous')}</button><button disabled={!data.has_more} onClick={() => setOffset(offset + 150)}>{T('下一页','Next')}</button></div>
            </div>
            <div className="table-scroll">
              <table className="map-event-table">
                <thead><tr>{source && <th>{T('来源比赛','Source match')}</th>}<th>{T('事件','Event')}</th><th>{T('道具 / 武器','Utility / weapon')}</th><th>{T('回合','Round')}</th><th className="num">Tick</th><th className="num">{T('高度 Z','Z')}</th><th className="num">{T('坐标','Position')}</th><th /></tr></thead>
                <tbody>
                  {eventPage.map((e: Obj, i: number) => (
                    <tr key={(e.event_id || '') + i}>
                      {source && <td className="map-event-source">{e.teams?.join(' / ')} <small>{(e.demo_hash || e.job_id || '').slice(0, 8)}</small></td>}
                      <td>{layerText(e.layer)}</td>
                      <td>{e.weapon}</td>
                      <td>{eventRound(e)}</td>
                      <td className="num" data-label="Tick">{e.tick}</td>
                      <td className="num" data-label="Z">{Math.round(e.z)}</td>
                      <td className="num" data-label="X, Y">{Math.round(e.x)}, {Math.round(e.y)}</td>
                      <td className="map-event-action"><button type="button" onClick={() => openReplay(e)}>{T('打开回放','Open replay')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          </details>

          <details className="map-method">
            <summary>{T('数据口径与地图说明','Method & map notes')}</summary>
            {(data.limitations || []).map((x: string) => <p key={x}>{serverText(x)}</p>)}
            <p>{T('武器使用取自原生 weapon_fire 事件，包括枪械开火，也包括以该事件记录的道具使用。', 'Weapon use follows native weapon_fire events, including gunfire and utility uses recorded by the game.')}</p>
            <p>{T('只合并同一 SteamID、同一地图及兼容版本；版本未知时逐场隔离。R 编号取自每场录像的正式比分，同号可跨场筛选。缺少正式编号时可单独查该场的原始记录。投掷点为实心点，爆开点为双环；不存在推算连线。','Only the same SteamID, map and compatible version are merged; unknown versions stay isolated. R numbers follow each match’s official scoreboard. The same number can be filtered across matches. Unnumbered records remain selectable within their source match. Throws are filled dots and detonations double rings; no inferred lines.')}</p>
            <p>{tr('爆开数据覆盖：', 'Detonation coverage: ')}{(data.inventories || []).map((i: Obj, n: number) => (n + 1) + ': ' + ((i.returned || []).filter((s: string) => s.includes('detonate') || s === 'inferno_startburn').join(tr('、', ', ')) || tr('未记录爆开类型', 'no detonation types recorded'))).join(tr('；', '; '))}{tr('。零记录不代表已完整采集所有道具类型。', '. Zero records does not mean every utility type was captured.')}</p>
            <p>{T('离线雷达资源复用 Awpy-data / Valve 底图；世界坐标与本地校准沿用 X 向右、Y 向上规则。底图不提供视野、烟雾或弹体轨迹。','Offline radar reuses Awpy-data / Valve basemaps; world and local calibration use X right, Y up. Basemaps do not provide visibility, smoke or projectile paths.')}</p>
          </details>
        </>
      )}
    </section>
  );
}
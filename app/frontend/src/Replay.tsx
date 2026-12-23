import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './Replay.css';
import './replay/workbench.css';
import {TacticalLayers, useTacticalLayers} from './replay/TacticalLayers';
import TacticalOverlay from './replay/TacticalOverlay';
import ReplayInspector from './replay/ReplayInspector';
import RoundScore from './replay/RoundScore';
import {cameraModes, playbackSpeeds, readReplayResume, saveReplayResume, type ReplayResume} from './replay/replayResume';
import {unpackFrames} from './replay/frames';
import {DemoFileEditor} from './components/replay3d/DemoFileEditor';
import {ClipShelf} from './replay/ClipShelf';
import type {CameraMode} from './components/replay3d/scene';
import ReplayTimeline from './replay/ReplayTimeline';
import ReplayRecovery from './replay/ReplayRecovery';
import MapAnalysis from './MapAnalysis';
import MatchHighlights from './views/MatchHighlights';
import {replayScene, type ProjectileData} from './components/replay3d/scene';
import {blendPoses} from './replay/playbackPose';
import ReplayKillFeed from './replay/ReplayKillFeed';
import ReplayMoments from './replay/ReplayMoments';
import {useReplayTheater} from './replay/useReplayTheater';

const Replay3D = React.lazy(() => import('./components/Replay3D'));
import Icon from './ui/Icon';
import type {Obj, Result} from './app/format';
import {api as request} from './app/api';
import {roundCode, roundTag, roundWinner, SideSwitch, sideNum, type Side} from './components/analysis';
import {serverText} from './explain/serverText';
import {L, useI18n} from './i18n';

type Point = {x: number; y: number};
type Calibration = {image: string; xMin: number; xMax: number; yMin: number; yMax: number; splitZ?: number};
export type ReplayFocus = {tick: number; round_id?: string; player_id?: string; module?: string; evidence?: string; nonce?: number};
type Panel = '2d' | 'spatial' | '3d' | 'highlights';
type DetailFilters = {
  side: Side; roundId: string; onSide: (s: Side) => void; onRound: (r: string) => void;
  onAnalysis: (player: string) => void; onRerun: () => void;
};

const finite = (n: any): n is number => typeof n === 'number' && Number.isFinite(n);

function validCalibration(c: Calibration | null): c is Calibration {
  return !!c && [c.xMin,c.xMax,c.yMin,c.yMax].every(finite) && c.xMin < c.xMax && c.yMin < c.yMax;
}

function roundForFocus(rounds: Obj[], focus?: Partial<ReplayFocus>) {
  const tick = focus?.tick;
  return rounds.find(r => r.round_id === focus?.round_id)
    || (finite(tick) && rounds.find(r => tick >= r.start_tick && tick <= (r.next_tick != null ? r.next_tick - 1 : r.end_tick)))
    || rounds[0];
}

export function Replay({syncRoute=true, onInteract, obscured, jobId, focus, panel, onPanel, onSelectPlayer, result, onOpenJob, detailFilters}: {
  detailFilters: DetailFilters;
  syncRoute?: boolean; onInteract?: () => void; obscured?: boolean; jobId: string; focus?: Partial<ReplayFocus>; panel: string; onPanel: (panel: Panel) => void; onSelectPlayer?: (id: string) => void; result?: Result | null; onOpenJob?: (jobId: string, focus: ReplayFocus) => void;
}) {
  const {t, lang} = useI18n();
  const workspace = useRef<HTMLElement>(null);
  const [detailTab, setDetailTab] = useState(() => new URLSearchParams(location.search).get('detailTab') === 'highlights' ? 'highlights' : 'duels');
  const [wide, setWide] = useState(false);
  const [rosterPreference, setRosterPreference] = useState<{wide?:boolean; narrow?:boolean}>({});
  const space = wide ? 'wide' : 'narrow';
  const rosterVisible = rosterPreference[space] ?? wide;
  useEffect(() => {
    const el = workspace.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1100));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const theater = useReplayTheater();
  const is3d = panel === '3d';
  const loadedRound = useRef('');
  const lastRouteUpdate = useRef(0);
  const [grenades, setGrenades] = useState<{key:string; value:ProjectileData} | null>(null);
  const clip = useRef<{start:number; end:number} | null>(null);
  const [marked,setMarked] = useState<{round:string; start:number; end?:number}|null>(null);
  const [saving,setSaving] = useState(false);
  const savedDrawing = useRef<{round:string; lines:Point[][]}|null>(null);
  const [repeatMoment, setRepeatMoment] = useState(false);
  const [retry, setRetry] = useState(0);
  const [meta, setMeta] = useState<Obj | null>(null);
  const [data, setData] = useState<Obj | null>(null);
  const [round, setRound] = useState('');
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [graphicsLost,setGraphicsLost] = useState(false);
  const graphicsIssue = useCallback((failed:boolean)=>{
    setGraphicsLost(failed); if(failed) setPlaying(false);
  },[]);
  useEffect(() => { if (obscured) setPlaying(false); }, [obscured]);
  const [resume] = useState(() => readReplayResume(jobId));
  const [speed, setSpeed] = useState(resume?.speed ?? 1);
  const [camera, setCamera] = useState<CameraMode>(() => {
    const query = new URLSearchParams(location.search).get('camera') as CameraMode;
    return cameraModes.includes(query) ? query : resume?.camera ?? 'director';
  });
  const lastPosition = useRef<Omit<ReplayResume, 'updatedAt'> | null>(null);
  const lastSavedTime = useRef(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [bookmarks, setBookmarks] = useState<Obj[]>([]);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Point[][]>([]);
  const [drawing, setDrawing] = useState(false);
  const [drawActive, setDrawActive] = useState(false);
  const tactics = useTacticalLayers();
  const layers = tactics.layers;
  const [layerPreference,setLayerPreference] = useState<{wide?:boolean;narrow?:boolean}>({});
  const layersVisible = !is3d && (layerPreference[space] ?? wide);
  const [zoom,setZoom] = useState(1);
  const [notebookOpen,setNotebookOpen] = useState(false);
  const needTrajectories = is3d || layers.has('trajectory');
  const [eventFilters, setEventFilters] = useState({plan:'', scene:''});
  const filterView = is3d ? 'scene' : 'plan';
  const eventFilter = eventFilters[filterView];
  const [mapData, setMapData] = useState<Obj>({});
  const [mapMode, setMapMode] = useState('radar');
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [calibrationNotice, setCalibrationNotice] = useState<{error: boolean; text: string} | null>(null);
  const imageReader = useRef<FileReader | null>(null);
  const [floor, setFloor] = useState('all');
  const [message, setMessage] = useState('');
  const [exact, setExact] = useState<{tick: number; round: string; states: Obj[]} | null>(null);
  const [bookmarkError, setBookmarkError] = useState('');
  const [removing, setRemoving] = useState<string[]>([]);
  const [trash, setTrash] = useState<Obj[]>([]);
  const [modules, setModules] = useState<Obj[]>([]);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceModule, setEvidenceModule] = useState(focus?.module || 'player_ability');
  const [evidenceRows, setEvidenceRows] = useState<Obj[]>([]);
  const [evidenceTotal, setEvidenceTotal] = useState(0);
  const [evidencePage, setEvidencePage] = useState(0);
  const [evidencePlayer, setEvidencePlayer] = useState(focus?.player_id || '');
  const [evidenceRound, setEvidenceRound] = useState(focus?.round_id || '');
  const [evidenceJudge, setEvidenceJudge] = useState('');
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const detailRequest = useRef<AbortController | null>(null);
  const [evidenceError, setEvidenceError] = useState('');
  const [evidenceDetail, setEvidenceDetail] = useState<Obj | null>(null);
  const pendingTick = useRef<number | null>(null);
  const currentJob = useRef(jobId);
  currentJob.current = jobId;
  const base = '/jobs/' + encodeURIComponent(jobId) + '/replay';

  useEffect(() => {
    fetch('/maps/map_data.json').then(r => r.ok ? r.json() : {}).then(setMapData).catch(() => {});
    fetch('/api/modules').then(r => r.ok ? r.json() : []).then(setModules).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadedRound.current = ''; clip.current = null;
    setCalibrationNotice(null); setCalibration(null);
    setMeta(null); setData(null); setRound(''); setError(''); setPlaying(false); setLines([]); setMapMode('radar'); setFloor('all'); setTrash([]); setBookmarks([]); setBookmarkError(''); setSelected(focus?.player_id || '');
    const initial = focus ?? (resume && {round_id: resume.round, tick: resume.tick, player_id: resume.player});
    if (!focus && resume && !new URLSearchParams(location.search).has('panel') && panel === '2d') onPanel(resume.panel);
    setSelected(initial?.player_id || '');
    const evidenceOnly = !!focus?.evidence && !focus?.round_id;
    pendingTick.current = evidenceOnly ? null : (initial?.tick ?? null);
    Promise.all([request(base + '/meta'), request(base + '/bookmarks')]).then(([m, b]) => {
      if (cancelled) return;
      setMeta(m); setBookmarks(b.bookmarks || []); setTrash(b.trash || []);
      if (evidenceOnly) { setSelected(focus?.player_id || ''); return; }
      const target = roundForFocus(m.rounds, initial ?? undefined);
      setRound(target?.round_id || '');
      setTick(initial?.tick ?? target?.live_tick ?? target?.start_tick ?? 0);
      try {
        const c = JSON.parse(localStorage.getItem('cs2-replay-map:' + m.map_name) || 'null');
        if (c && c.image?.startsWith('data:image/') && validCalibration(c)) { setCalibration(c); setMapMode('custom'); } else setCalibration(null);
      } catch { setCalibration(null); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; imageReader.current?.abort(); imageReader.current = null; };
  }, [jobId, retry]);

  useEffect(() => {
    if (!meta || !focus) return;
    if (focus.evidence && !focus.round_id) { setEvidenceOpen(true); setSelected(focus.player_id || ''); return; }
    const target = roundForFocus(meta.rounds, focus);
    if (target) {
      const at = focus.tick ?? target.live_tick ?? target.start_tick;
      pendingTick.current = at;
      setPlaying(false); setRound(target.round_id); setTick(at); setSelected(focus.player_id || '');
    }
    if (focus.evidence) setEvidenceOpen(true);
  }, [focus, meta]);

  useEffect(() => {
    if (!meta || !syncRoute) return;
    const now = performance.now();
    if (playing && now - lastRouteUpdate.current < 1000) return;
    lastRouteUpdate.current = now;
    try {
      const u = new URLSearchParams(window.location.search);
      for (const key of ['section', 'scope', 'module', 'evidence']) u.delete(key);
      if (detailFilters.roundId) u.set('scope','round');
      if (detailFilters.roundId && detailFilters.roundId !== round) u.set('analysisRound', detailFilters.roundId); else u.delete('analysisRound');
      if (detailFilters.side === 'both') u.delete('side'); else u.set('side', detailFilters.side);
      if (detailTab === 'highlights') u.set('detailTab', detailTab); else u.delete('detailTab');
      if (focus?.module) u.set('module', focus.module);
      if (focus?.evidence) u.set('evidence', focus.evidence);
      u.set('view', 'replay'); u.set('job', jobId); u.set('tick', String(tick));
      if (round) u.set('round', round); else u.delete('round');
      if (selected) u.set('player', selected); else u.delete('player');
      if (panel === '3d') u.set('camera', camera); else u.delete('camera');
      if (panel && panel !== '2d') u.set('panel', panel); else u.delete('panel');
      window.history.replaceState(null, '', window.location.pathname + (u.toString() ? '?' + u.toString() : ''));
    } catch {}
  }, [meta, jobId, tick, round, playing, selected, panel, camera, focus, syncRoute, detailFilters.roundId, detailFilters.side, detailTab]);

  useEffect(() => {
    if (!round || !meta || meta.recovery) return;
    const controller = new AbortController();
    const key = jobId + '/' + round;
    const changingRound = loadedRound.current !== key;
    setBusy(true); setPlaying(false); setData(null); setExact(null); setError('');
    clip.current = null;
    if (changingRound) {
      setLines(savedDrawing.current?.round === round ? savedDrawing.current.lines : []);
      savedDrawing.current = null;
      setMarked(range=>range?.round===round ? range : null);
    }
    const query = new URLSearchParams({round_id: round, scene: '3d', compact: 'true'});
    request(base + '/frames?' + query, {signal:controller.signal}).then(d => {
      if (controller.signal.aborted) return;
      loadedRound.current = key;
      setData({...unpackFrames(d), round_id: round});
      if (changingRound) {
        const r = meta.rounds.find((x: Obj) => x.round_id === round);
        setTick(Math.max(d.start, Math.min(d.end, pendingTick.current ?? r?.live_tick ?? d.start)));
      }
      pendingTick.current = null;
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [jobId, round, meta]);

  const projectileKey = jobId + '/' + round;
  useEffect(() => {
    if (!needTrajectories || !round || !meta || meta.recovery || grenades?.key === projectileKey) return;
    const controller = new AbortController();
    request(base + '/projectiles?round_id=' + encodeURIComponent(round), {signal:controller.signal})
      .then(value => { if (!controller.signal.aborted) setGrenades({key:projectileKey, value}); })
      .catch(() => { if (!controller.signal.aborted) setGrenades({key:projectileKey, value:{status:'unavailable', reason:'fetch_failed', tracks:[]}}); });
    return () => controller.abort();
  }, [base, projectileKey, round, needTrajectories, meta, grenades?.key]);

  useEffect(() => {
    if (!playing || !data?.tick_seconds) return;
    let last = performance.now(), fraction = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      fraction += (now - last) / 1000 / data.tick_seconds * speed; last = now;
      const advance = Math.floor(fraction); fraction -= advance;
      const segment = clip.current;
      const stop = segment?.end ?? data.end;
      if (advance) setTick(current => {
        if (segment && repeatMoment && current + advance > stop) {
          return segment.start + (current - segment.start + advance) % (stop - segment.start + 1);
        }
        const next = Math.min(stop, current + advance);
        if (next === stop && !(repeatMoment && segment)) setPlaying(false);
        return next;
      });
    }, 40);
    return () => clearInterval(timer);
  }, [playing, speed, data, repeatMoment]);

  useEffect(() => {
    setExact(null);
    if (playing || !data || tick < data.start || tick > data.end) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const suffix = '&scene=3d&compact=true&states_only=true';
      request(base + `/frames?round_id=${encodeURIComponent(round)}&start=${tick}&end=${tick}&step=1` + suffix, {signal: controller.signal})
        .then(d => { if (!controller.signal.aborted) setExact({tick, round, states: unpackFrames(d).states}); }).catch(() => {});
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [tick, playing, data, round, jobId]);

  useEffect(() => {
    if (!syncRoute || obscured || !data || data.round_id !== round || busy || (panel !== '2d' && panel !== '3d')) return;
    lastPosition.current = {jobId, round, tick, player: selected, speed, panel, camera};
    const now = performance.now();
    if (!playing || now - lastSavedTime.current >= 1000) {
      saveReplayResume(lastPosition.current);
      lastSavedTime.current = now;
    }
  }, [jobId, syncRoute, obscured, data, round, busy, tick, selected, speed, panel, camera, playing]);
  useEffect(() => {
    const flush = () => { if (lastPosition.current) saveReplayResume(lastPosition.current); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const frames = useMemo(() => { const map = new Map<number, Obj[]>(); for (const s of data?.states || []) { if (!map.has(s.tick)) map.set(s.tick, []); map.get(s.tick)!.push(s); } return map; }, [data]);
  const ticks = useMemo(() => Array.from(frames.keys()).sort((a, b) => a - b), [frames]);
  const sampleTick = useMemo(() => { let lo = 0, hi = ticks.length - 1, best = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (ticks[mid] <= tick) { best = ticks[mid]; lo = mid + 1; } else hi = mid - 1; } return best; }, [ticks, tick]);
  const exactFrame = !playing && exact?.tick === tick && exact.round === round ? exact.states : null;
  const players = exactFrame ?? (sampleTick >= 0 && tick - sampleTick < (data?.step || 1) ? frames.get(sampleTick) || [] : []);
  const pose = useMemo(() => {
    if (!is3d || !playing || !data || sampleTick < 0) return {rows: players, endTick: undefined};
    // The last stored frame can be off-grid at the round boundary.
    const next = frames.get(Math.min(sampleTick + data.step, data.end)) || [];
    return blendPoses(players, next, tick, data.tick_seconds, data.step);
  }, [is3d, playing, data, sampleTick, players, frames, tick]);
  const radar = meta ? mapData[meta.map_name] : null;
  const radarAvailable = !!radar && meta?.map_name !== 'rush_001';
  const useCustom = mapMode === 'custom' && validCalibration(calibration);
  const useRadar = mapMode === 'radar' && radarAvailable;
  const b = meta?.bounds;
  const worldSize = b ? Math.max(b.x_max - b.x_min, b.y_max - b.y_min, 100) + 300 : 5000;
  const world = {xMin: b ? (b.x_min + b.x_max - worldSize) / 2 : -2500, xMax: b ? (b.x_min + b.x_max + worldSize) / 2 : 2500, yMin: b ? (b.y_min + b.y_max - worldSize) / 2 : -2500, yMax: b ? (b.y_min + b.y_max + worldSize) / 2 : 2500};
  const bounds = useCustom ? calibration! : useRadar ? {xMin: radar.pos_x, xMax: radar.pos_x + 1024 * radar.scale, yMin: radar.pos_y - 1024 * radar.scale, yMax: radar.pos_y} : world;
  const splitZ = useCustom ? calibration?.splitZ : useRadar && radar.verticalsections?.lower ? Number(radar.verticalsections.lower.AltitudeMax) : undefined;
  const imageUrl = useCustom ? calibration!.image : useRadar ? `/maps/${meta?.map_name}${floor === 'lower' && finite(splitZ) ? '_lower' : ''}.png` : null;
  const project = useCallback((x: number, y: number): Point => ({
    x: 32 + (x - bounds.xMin) / (bounds.xMax - bounds.xMin) * 960,
    y: 32 + (bounds.yMax - y) / (bounds.yMax - bounds.yMin) * 960,
  }), [bounds.xMin,bounds.xMax,bounds.yMin,bounds.yMax]);
  const onFloor = useCallback((z: unknown) => !finite(splitZ) || floor === 'all' ||
    (finite(z) && (floor === 'lower' ? z < splitZ : z >= splitZ)), [splitZ,floor]);
  const activePosition = players.find((s:Obj) => s.player_id === selected && finite(s.X) && finite(s.Y) && onFloor(s.Z));
  const center = activePosition ? project(activePosition.X,activePosition.Y) : {x:512,y:512};
  const sideSize = 1024 / zoom;
  const clampOrigin = (n:number) => Math.max(0, Math.min(1024-sideSize, n-sideSize/2));
  const viewBox = [clampOrigin(center.x),clampOrigin(center.y),sideSize,sideSize].join(' ');
  const jump = useCallback((n: number) => {
    if (!Number.isFinite(n)) return;
    clip.current = null; setPlaying(false);
    setTick(Math.max(data?.start ?? 0, Math.min(data?.end ?? n, Math.round(n))));
  }, [data?.start,data?.end]);
  const togglePlayback = () => {
    if (!data?.tick_seconds || is3d && graphicsLost) return;
    if (!playing) {
      const range = marked?.round===round && marked.end!==undefined ? {start:marked.start,end:marked.end} : clip.current;
      clip.current = range;
      if (range && (tick<range.start || tick>=range.end)) setTick(range.start);
      else if (!range && tick>=data.end) setTick(data.start);
    }
    setPlaying(!playing);
  };
  const selectPlayer = (id: string) => { setSelected(id); onSelectPlayer?.(id); };
  const watchMoment = (event: Obj) => {
    if (!data?.tick_seconds || is3d && graphicsLost) return;
    const seconds = data.tick_seconds;
    const actor = event.attacker_steamid || event.user_steamid;
    if (actor && actor !== '0' && meta?.players.some((person: Obj) => person.player_id === actor)) selectPlayer(actor);
    const start = Math.max(data.start, event.tick - Math.round(3 / seconds));
    clip.current = {start, end:Math.min(data.end,event.tick + Math.round(1.5 / seconds))};
    setTick(start);
    setPlaying(true);
  };
  const gotoBookmark = (bookmark: Obj) => {
    const strokes = bookmark.lines || [];
    clip.current = null;
    pendingTick.current = bookmark.tick;
    if (bookmark.round_id !== round) savedDrawing.current = {round:bookmark.round_id,lines:strokes};
    setRound(bookmark.round_id); setTick(bookmark.tick); selectPlayer(bookmark.player_id || '');
    setPlaying(false); setTitle(bookmark.title); setNote(bookmark.note); setLines(strokes);
    setMarked(finite(bookmark.end_tick) ? {round:bookmark.round_id,start:bookmark.tick,end:bookmark.end_tick} : null);
  };
  const saveBookmark = async () => {
    if (saving || !data || data.round_id!==round) return;
    const range = marked?.round===round ? marked : null;
    const entry = {round_id:round, tick:range?.start ?? tick, end_tick:range?.end,
      player_id:selected || null, title:title.trim() || round+' · tick '+(range?.start ?? tick), note, lines};
    setSaving(true); setBookmarkError('');
    try {
      const saved = await request(base+'/bookmarks', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entry)});
      if (currentJob.current===jobId) {
        setBookmarks(rows=>[...rows,saved]);
        setMessage(L('片段、备注和绘图已保存到本机。','Clip, note and drawing saved locally.',lang));
      }
    } catch (error:any) { if (currentJob.current===jobId) setBookmarkError(error.message); }
    finally { if (currentJob.current===jobId) setSaving(false); }
  };
  const removeBookmark = async (bookmark: Obj, row: HTMLElement | null) => {
    const id = bookmark.id;
    const targetJob = jobId;
    setBookmarkError('');
    setRemoving(ids => [...ids, id]);
    try {
      await request(base + '/bookmarks/' + id, {method: 'DELETE'});
      if (targetJob !== currentJob.current) return;
      if (row?.isConnected && document.documentElement.dataset.motion !== 'reduce') {
        await row.animate([
          {height: row.offsetHeight + 'px', opacity: 1},
          {height: '0px', opacity: 0, transform: 'translateX(12px)'},
        ], {duration: 150, easing: 'ease-out', fill: 'forwards'}).finished.catch(() => {});
      }
      if (targetJob !== currentJob.current) return;
      setTrash(items => [...items, bookmark]);
      setBookmarks(items => items.filter(item => item.id !== id));
      setMessage(L('已移入本地回收记录。', 'Moved to local trash.', lang));
    } catch (error: any) {
      if (targetJob === currentJob.current) setBookmarkError(error.message);
    } finally {
      setRemoving(ids => ids.filter(value => value !== id));
    }
  };
  const restoreBookmark = async (id: string) => { const targetJob = jobId; try { const b = await request(base + '/bookmarks/' + id + '/restore', {method: 'POST'}); if (currentJob.current !== targetJob) return; setBookmarks(v => [...v, b]); setTrash(v => v.filter(x => x.id !== id)); } catch (e: any) { setError(e.message); } };
  const drawPoint = (e: React.PointerEvent<SVGSVGElement>) => { const svg = e.currentTarget, p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const matrix = svg.getScreenCTM(); const q = matrix ? p.matrixTransform(matrix.inverse()) : p; return {x: bounds.xMin + (q.x - 32) / 960 * (bounds.xMax - bounds.xMin), y: bounds.yMax - (q.y - 32) / 960 * (bounds.yMax - bounds.yMin)}; };
  const importImage = (file: File) => {
    imageReader.current?.abort();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setCalibrationNotice({error:true, text:L('请选择 2 MiB 以内 PNG/JPEG/WebP 图片。','Choose a PNG/JPEG/WebP under 2 MiB.',lang)});
      return;
    }
    const reader = new FileReader();
    imageReader.current = reader;
    reader.onload = () => {
      setCalibration({...bounds, image:String(reader.result)});
      setMapMode('custom');
      setCalibrationNotice({error:false, text:L('已载入图片，请填写世界坐标边界后保存。','Image loaded. Enter the world bounds and save.',lang)});
    };
    reader.onerror = () => setCalibrationNotice({error:true, text:L('图片读取失败，请重新选择文件。','Could not read the image. Choose the file again.',lang)});
    reader.readAsDataURL(file);
  };
  const saveCalibration = () => {
    if (!validCalibration(calibration)) {
      setCalibrationNotice({error:true, text:L('校准边界必须是有效数值，最小值须小于最大值。','Calibration bounds must be finite and min < max.',lang)});
      return;
    }
    try {
      localStorage.setItem('cs2-replay-map:' + meta?.map_name, JSON.stringify(calibration));
      setCalibrationNotice({error:false, text:L('此地图的本地图片与校准已保存在当前浏览器。','Local image and calibration saved in this browser.',lang)});
    } catch {
      setCalibrationNotice({error:true, text:L('浏览器存储空间不足，当前导入仍可使用。','Browser storage is full. The current image is still available for this session.',lang)});
    }
  };
  const events = useMemo(() => (data?.events || []).filter((e: Obj) => !eventFilter || e.event_name === eventFilter), [data, eventFilter]);
  const deaths = useMemo(() => (data?.events || []).filter((event: Obj) => event.event_name === 'player_death'), [data]);
  const trackEvents = useMemo(() => !eventFilter ? events.filter((e: Obj) => e.event_name !== 'weapon_fire') : events, [events, is3d, eventFilter]);
  const currentEvents = (data?.events || []).filter((e: Obj) => e.tick <= tick && e.tick >= tick - (data?.tick_seconds ? 2 / data.tick_seconds : 0));
  const time = data?.tick_seconds ? ((tick - data.start) * data.tick_seconds).toFixed(2) + (lang === 'zh' ? ' 秒' : ' s') : L('时间尺度未知', 'time scale unknown', lang);
  const inventory = result?.demo?.event_inventory;
  const unextractedBombEvents = ['bomb_dropped','bomb_pickup'].some(name => inventory?.available?.includes(name) && !inventory?.requested?.includes(name));
  const eventLabel = (name: string) => ({player_death: L('击杀与死亡','Kills and deaths',lang), player_hurt: L('伤害','Damage',lang), player_blind: L('致盲','Blind',lang), flashbang_detonate: L('闪光爆开','Flash',lang), grenade_thrown: L('投掷','Throw',lang), bomb_planted: L('下包','Plant',lang), bomb_defused: L('拆包','Defuse',lang), bomb_exploded: L('爆炸','Explosion',lang), bomb_dropped: L('掉落 C4','C4 dropped',lang), bomb_pickup: L('拾取 C4','C4 picked up',lang), weapon_fire:L('开火','Weapon fire',lang), hegrenade_detonate:L('高爆弹爆开','HE detonation',lang), smokegrenade_detonate:L('烟雾弹起烟','Smoke detonation',lang), inferno_startburn:L('燃烧区域起火','Fire started',lang), decoy_detonate:L('诱饵弹爆开','Decoy detonation',lang)} as Obj)[name] || name;
  const roundIndex = meta?.rounds.findIndex((r: Obj) => r.round_id === round) ?? -1;
  const eventRound = meta?.rounds[roundIndex];
  const changeRound = (id:string) => {pendingTick.current=null;setPlaying(false);setRound(id);setFloor('all');};
  function describe(e: Obj) {
    const isDeath = e.event_name === 'player_death';
    const actorsKnown = !!e.attacker_steamid && e.attacker_steamid !== '0' && !!e.user_steamid && e.user_steamid !== '0';
    const self = isDeath && actorsKnown && e.attacker_steamid === e.user_steamid;
    const sidesKnown = [2,3].includes(e.attacker_team_num) && [2,3].includes(e.user_team_num);
    const teamKill = isDeath && !self && actorsKnown && sidesKnown && e.attacker_team_num === e.user_team_num;
    let label = eventLabel(e.event_name);
    if (isDeath) {
      if (self) label = L('自杀','Suicide',lang);
      else if (teamKill) label = L('队友击杀','Team kill',lang);
      else if (sidesKnown && actorsKnown && e.attacker_team_num !== e.user_team_num) label = L('对敌击杀','Enemy kill',lang);
      else label = L('死亡','Death',lang);
    }
    const actor = !self && e.attacker_name ? e.attacker_name + ' → ' : '';
    const parts = [label, actor + (e.user_name || ''), e.weapon];
    if (e.dmg_health != null) parts.push('−' + e.dmg_health + ' HP');
    const assister = e.assister_name || e.assister_steamid;
    if (isDeath && assister && assister !== '0') {
      parts.push(L('录像协助者 ', 'Recorded assister: ',lang) + assister
        + (self || teamKill ? L('（不计对敌助攻）',' (excluded from enemy-kill assists)',lang) : ''));
    }
    if (eventRound?.complete && finite(eventRound.end_tick) && e.tick > eventRound.end_tick) parts.push(L('回合结束后','After round end',lang));
    return parts.filter(Boolean).join(' · ');
  }

  useEffect(() => {
    if (!evidenceOpen) return;
    const controller = new AbortController();
    const q = new URLSearchParams({offset: String(evidencePage * 30), limit: '30'});
    if (evidencePlayer) q.set('player', evidencePlayer);
    if (evidenceRound) q.set('round_id', evidenceRound);
    if (evidenceJudge) q.set('judgement', evidenceJudge);
    setEvidenceError(''); setEvidenceRows([]); setEvidenceTotal(0); setEvidenceLoading(true);
    request(`/jobs/${encodeURIComponent(jobId)}/evidence/${encodeURIComponent(evidenceModule)}?${q}`, {signal: controller.signal})
      .then(d => { setEvidenceRows(d.rows || []); setEvidenceTotal(d.total || 0); })
      .catch(e => { if (e.name !== 'AbortError') { setEvidenceRows([]); setEvidenceTotal(0); setEvidenceError(e.message); } }).finally(() => { if (!controller.signal.aborted) setEvidenceLoading(false); });
    return () => controller.abort();
  }, [evidenceOpen, jobId, evidenceModule, evidencePage, evidencePlayer, evidenceRound, evidenceJudge]);

  useEffect(() => {
    if (!meta || !focus?.evidence || !focus.module) return;
    const controller = new AbortController();
    detailRequest.current = controller;
    setEvidenceOpen(true); setEvidenceModule(focus.module);
    request(`/jobs/${encodeURIComponent(jobId)}/evidence-item/${encodeURIComponent(focus.module)}/${encodeURIComponent(focus.evidence)}`, {signal: controller.signal})
      .then(d => {
        setEvidenceDetail(d);
        // A saved URL may keep an open evidence inspector while the viewer scrubs
        // elsewhere. Only an evidence-only link needs to resolve its playback position.
        if (focus.round_id && finite(focus.tick)) return;
        const target = d.context?.tick;
        if (d.context?.player_id) { setSelected(d.context.player_id); onSelectPlayer?.(d.context.player_id); }
        if (d.context?.round_id) { pendingTick.current = finite(target) ? target : null; setRound(d.context.round_id); }
        if (finite(target)) { setTick(target); setPlaying(false); }
      })
      .catch(e => { if (!controller.signal.aborted) setEvidenceError(e.message); });
    return () => controller.abort();
  }, [meta, focus?.evidence, focus?.module, jobId]);

  // Older results lack newer modules; offering them would open an empty panel.
  const evidenceModules = modules.filter((m: Obj) => m.enabled !== false && m.status === 'active' && (!result || result.modules?.[m.id]));
  useEffect(() => {
    if (evidenceModules.length && !evidenceModules.some((m: Obj) => m.id === evidenceModule)) setEvidenceModule(evidenceModules[0].id);
  }, [modules, result, evidenceModule]);

  const clearEvidenceSelection = () => {
    detailRequest.current?.abort();
    setEvidenceDetail(null);
    setEvidencePage(0);
  };
  function seekEvidence(row: Obj) {
    setPlaying(false);
    if (row.player_id) { setSelected(row.player_id); onSelectPlayer?.(row.player_id); }
    if (row.round_id) {
      pendingTick.current = finite(row.tick) ? row.tick : null;
      setRound(row.round_id);
      if (finite(row.tick)) setTick(row.tick);
    } else if (finite(row.tick)) jump(row.tick);
  }
  const roundEvidence = evidenceDetail?.evidence?.kind === 'round_stats' ? evidenceDetail.evidence : null;
  const damageEvidence = evidenceDetail?.evidence?.kind === 'damage' ? evidenceDetail.evidence : null;
  const damageValues = damageEvidence?.values;
  const targetHits = damageEvidence && damageEvidence.round_id === round ? (data?.events || []).filter((e: Obj) =>
    e.event_name === 'player_hurt' && e.round_id === damageEvidence.round_id && e.tick === damageEvidence.tick && e.user_steamid === damageEvidence.target_id).length : 0;
  const roundValues = roundEvidence?.values;
  const kastReasons = roundValues ? [
    roundValues.kills > 0 && L('对敌击杀','enemy kill',lang),
    roundValues.assists > 0 && L('对敌助攻','enemy-kill assist',lang),
    roundValues.survived > 0 && L('存活','survived',lang),
    roundValues.traded > 0 && L('队友补枪','traded by a teammate',lang),
  ].filter(Boolean) : [];
  const evidencePanel = <details className="replay-evidence" open={evidenceOpen} onToggle={e => setEvidenceOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary><span>{t('replay.evidence')}</span><small>{t('replay.evidenceHint')}</small></summary>
    <div className="evidence-toolbar">
      <label><span>{L('模块','Module',lang)}</span><select value={evidenceModule} onChange={e => { setEvidenceModule(e.target.value); clearEvidenceSelection(); }}>{(evidenceModules.length ? evidenceModules : [{id:'player_ability',title:'Ability'}]).map((m: Obj) => <option key={m.id} value={m.id}>{(lang === 'en' ? m.title_en : m.title) || m.id}</option>)}</select></label>
      <label><span>{t('common.player')}</span><select value={evidencePlayer} onChange={e => { setEvidencePlayer(e.target.value); clearEvidenceSelection(); }}><option value="">{t('common.all')}</option>{(meta?.players || []).map((p: Obj) => <option key={p.player_id} value={p.player_id}>{p.name}</option>)}</select></label>
      <label><span>{t('common.round')}</span><select value={evidenceRound} onChange={e => { setEvidenceRound(e.target.value); clearEvidenceSelection(); }}><option value="">{t('common.all')}</option>{(meta?.rounds || []).map((r: Obj) => <option key={r.round_id} value={r.round_id}>{roundCode(r)}</option>)}</select></label>
      <label><span>{L('判定','Judgement',lang)}</span><select value={evidenceJudge} onChange={e => { setEvidenceJudge(e.target.value); clearEvidenceSelection(); }}><option value="">{t('common.all')}</option>{['observed','descriptive','estimated','ready','moving','unknown','excluded'].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
      <span className="evidence-count">{evidenceLoading ? '…' : evidenceTotal} {L('条','rows',lang)}</span>
    </div>
    {evidenceError && <p className="alert error" role="alert">{evidenceError}</p>}
    <div className="evidence-list">{evidenceRows.map((row: Obj) => <div key={row.evidence_id} className={'evidence-row' + (evidenceDetail?.evidence?.evidence_id === row.evidence_id ? ' active' : '')}>
      <button type="button" className="evidence-main" onClick={() => { setEvidenceDetail({evidence: row, context: {round_id: row.round_id, tick: row.tick, player_id: row.player_id, team: row.team}}); seekEvidence(row); }}><code>{roundTag(meta?.rounds, row.round_id)} · {row.tick}</code><span>{row.player_name || row.player_id || '—'} · {row.kind || row.event_name || ''}</span><small>{serverText(row.reason) || row.judgement || ''}</small></button>
      <button type="button" className="link" onClick={() => { onPanel('2d'); seekEvidence(row); }}>{t('replay.openEvidence')}</button>
    </div>)}{evidenceLoading && <p role="status">{t('common.loading')}</p>}{!evidenceLoading && !evidenceRows.length && !evidenceError && <p className="muted">{t('replay.noEvidence')}</p>}</div>
    {evidenceTotal > 30 && <div className="evidence-pager"><button type="button" aria-label={L('上一页','Previous page',lang)} disabled={evidencePage === 0} onClick={() => setEvidencePage(v => Math.max(0, v - 1))}>←</button><span>{evidencePage + 1} / {Math.ceil(evidenceTotal / 30)}</span><button type="button" aria-label={L('下一页','Next page',lang)} disabled={(evidencePage + 1) * 30 >= evidenceTotal} onClick={() => setEvidencePage(v => v + 1)}>→</button></div>}
    {evidenceDetail?.evidence && <div className="evidence-detail"><div className="evidence-detail-head"><strong>{roundEvidence ? L('回合统计','Round statistics',lang) : damageEvidence ? L('伤害记录','Damage event',lang) : evidenceDetail.evidence.kind || evidenceDetail.evidence.event_name || evidenceDetail.module_id}</strong><button type="button" className="ghost" onClick={() => setEvidenceDetail(null)}>{t('common.close')}</button></div>
      {evidenceDetail.evidence.round_id && <p className="evidence-location">
        {L('证据位置','Evidence location',lang)} · {roundTag(meta?.rounds, evidenceDetail.evidence.round_id)}
        {finite(evidenceDetail.evidence.tick) && ' · tick ' + evidenceDetail.evidence.tick}
        {meta?.rounds?.find((r:Obj) => r.round_id === evidenceDetail.evidence.round_id)?.round_number_basis === 'recording_only'
          && L(' · 录像内编号，正式回合号未知',' · recording index, official round unknown',lang)}
      </p>}
      {roundValues && (roundValues.kast === 1 || roundValues.kast === 0) && <p className="kast-verdict"><strong>{roundValues.kast
        ? L('本回合计入 KAST','This round counted toward KAST',lang)
        : L('本回合未计入 KAST','This round did not count toward KAST',lang)}</strong>{kastReasons.length > 0 && ' · ' + kastReasons.join(lang === 'zh' ? '、' : ', ')}</p>}
      {damageValues && <div className="damage-proof">
        <p><strong>{finite(damageValues.effective_damage)
          ? L('已核实有效伤害 ', 'Verified health loss: ',lang) + damageValues.effective_damage + ' HP'
          : L('这次有效伤害未知','Health loss from this hit is unknown',lang)}</strong></p>
        <p>{L('原始伤害 ', 'Recorded damage: ',lang)}{damageValues.raw_damage ?? '—'} HP · {L('上一 tick 生命 ', 'Previous tick HP: ',lang)}{damageValues.previous_tick_health ?? '—'} · {L('伤后生命 ', 'HP after hit: ',lang)}{damageValues.event_payload_health_after ?? '—'}</p>
        {damageValues.effective_damage == null && targetHits > 1 && <p>{L(`该玩家在同一 tick 有 ${targetHits} 次受伤，无法将生命损失归到这一次命中。`,`The target took ${targetHits} hits at this tick. The health loss cannot be assigned to this hit.`,lang)}</p>}
      </div>}
      <p className="evidence-method">{serverText(evidenceDetail.evidence.reason)}</p>
      {evidenceDetail.evidence.kind === 'round_stats' && evidenceDetail.evidence.trade_clip && <div className="replay-controls">
        <span>{L('队友补枪用时 ', 'Time to trade: ',lang)}{Number(evidenceDetail.evidence.trade_clip.seconds.toFixed(3))}{L(' 秒',' s',lang)}</span>
        {(['death_tick','trade_tick'] as const).map(key => {
          const at = evidenceDetail.evidence.trade_clip[key];
          return <button key={key} onClick={() => seekEvidence({...evidenceDetail.evidence, tick:at})}>
            {key === 'death_tick' ? L('回看死亡','Watch death',lang) : L('回看补枪','Watch trade',lang)} · {at}
          </button>;
        })}
      </div>}
      <details><summary>{L('原始证据字段','Raw evidence fields',lang)}</summary><pre>{JSON.stringify(evidenceDetail.evidence, null, 2)}</pre></details></div>}
  </details>;

  const detailPlayer = selected || result?.players[0]?.player_id || '';
  return <section ref={workspace} className="replay-workspace" onPointerDownCapture={onInteract} onFocusCapture={onInteract}>
    <header className="replay-workbench-head"><h1>{L('回放中心','Replay center',lang)}</h1>
      <nav className="replay-tabs" aria-label={t('replay.panel')}>
        <button data-panel="2d" aria-pressed={panel==='2d'} onClick={()=>onPanel('2d')}><Icon name="map"/>{L('2D 战术回放','2D tactical replay',lang)}</button>
        <button data-panel="3d" aria-pressed={is3d} onClick={()=>{setDrawing(false);setDrawActive(false);onPanel('3d');}}><Icon name="stack"/>{L('3D 场景回放','3D scene replay',lang)}</button>
        <button data-panel="spatial" aria-pressed={panel==='spatial'} onClick={()=>{setPlaying(false);onPanel('spatial');}}>{t('replay.spatial')}</button>
        <button data-panel="highlights" aria-pressed={panel==='highlights'} onClick={()=>{setPlaying(false);onPanel('highlights');}}>{L('对局明细','Match details',lang)}</button>
      </nav>
    </header>
    {error && <div role="alert" className="alert error">{error} <button onClick={() => setRetry(v => v + 1)}>{t('common.retry')}</button></div>}
    {message && <div role="status" className="notice">{message}<button type="button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    {meta?.recovery && panel !== 'highlights' ? <ReplayRecovery key={jobId} jobId={jobId} digest={meta.demo_hash} config={result?.config} sourceAvailable={meta.recovery.source_available}
      onRecovered={id => {if (currentJob.current === jobId) onOpenJob?.(id, {tick, round_id:round, player_id:selected});}} /> : panel === 'highlights' && result ? <div className="replay-match-details">
      <div className="replay-controls">
        <label>{L('玩家','Player',lang)}<select value={detailPlayer} onChange={e => {setSelected(e.target.value); onSelectPlayer?.(e.target.value);}}>
          {result.players.map(person => <option key={person.player_id} value={person.player_id}>{person.name}</option>)}</select></label>
        <label>{L('统计范围','Statistics scope',lang)}<select value={detailFilters.roundId} onChange={e => detailFilters.onRound(e.target.value)}>
          <option value="">{L('整场比赛','Whole match',lang)}</option>
          {result.rounds.map(r => <option key={r.round_id} value={r.round_id}>{roundCode(r)}</option>)}</select></label>
        <SideSwitch side={detailFilters.side} onChange={detailFilters.onSide} lang={lang}/>
        <button type="button" onClick={() => detailFilters.onAnalysis(detailPlayer)}>{L('返回对局分析','Return to match analysis',lang)}</button>
      </div>
      <MatchHighlights result={result} player={detailPlayer} roundId={detailFilters.roundId}
        team={String(sideNum(detailFilters.side) ?? '')} tab={detailTab} onTab={setDetailTab}
        onReplay={f => onOpenJob?.(jobId, f)} onRerun={detailFilters.onRerun}/>
    </div> : panel === 'spatial' ? <div className="replay-spatial"><MapAnalysis jobId={jobId} result={result || null} onReplay={(f, j) => { if (j && onOpenJob) { onOpenJob(j, {tick: f.tick, round_id: f.round_id, player_id: f.player_id}); return; } onPanel('2d'); if (f.round_id) { if (f.round_id !== round) pendingTick.current = f.tick; setRound(f.round_id); } if (finite(f.tick)) { setTick(f.tick); setPlaying(false); } if (f.player_id) setSelected(f.player_id); }} /></div> : <>
      {!meta ? !error && <p className="muted"><Icon name="refresh" size={14} /> {L('正在读取回放信息…', 'Loading replay…', lang)}</p> : <>
        <div className="replay-theater workbench" ref={theater.host}
          onKeyDown={e => {
            if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('input,select,textarea,button,summary,[role="button"]'))) return;
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === ' ') { e.preventDefault(); if (!e.repeat) togglePlayback(); }
            if (e.key === ',' || e.key === '.') { e.preventDefault(); jump(tick + (e.key === '.' ? 1 : -1)); }
          }}>
        <RoundScore round={eventRound} map={meta.map_name} tick={tick} lang={lang}/>
        <div className="replay-controls bench-toolbar">
          <label>{L('回放回合','Round',lang)}<select value={round} onChange={e=>changeRound(e.target.value)}>{meta.rounds.map((r: Obj) => <option key={r.round_id} value={r.round_id}>{roundCode(r)} · {roundWinner(r, lang)}</option>)}</select></label>
          <div className="round-step">
            <button disabled={roundIndex<=0} aria-label={L('上一回合','Previous round',lang)} onClick={()=>changeRound(meta.rounds[roundIndex-1].round_id)}><Icon name="arrow-left" size={14}/></button>
            <button disabled={roundIndex<0 || roundIndex>=meta.rounds.length-1} aria-label={L('下一回合','Next round',lang)} onClick={()=>changeRound(meta.rounds[roundIndex+1].round_id)}><Icon name="arrow-right" size={14}/></button>
          </div><label>{L('关注玩家','Player',lang)}<select value={selected} onChange={e => { setSelected(e.target.value); onSelectPlayer?.(e.target.value); }}><option value="">{L('全部玩家','All players',lang)}</option>{meta.players.map((p: Obj) => <option key={p.player_id} value={p.player_id}>{p.name}</option>)}</select></label>
          {document.fullscreenEnabled && <button className="replay-theater-toggle" type="button" aria-pressed={theater.active} onClick={theater.toggle}><Icon name="monitor" size={16}/>{theater.active ? L('退出全屏','Exit fullscreen',lang) : L('全屏观看','Fullscreen',lang)}</button>}
          {theater.failed && <span role="status">{L('浏览器未能切换全屏。','The browser could not switch fullscreen.',lang)}</span>}
          {panel !== '3d' && <><label>{L('地图显示','Map',lang)}<select value={mapMode} onChange={e => { setMapMode(e.target.value); setFloor('all'); }}><option value="radar" disabled={!radarAvailable}>{L('离线雷达底图','Offline radar',lang)}</option><option value="world">{L('世界坐标','World coordinates',lang)}</option><option value="custom" disabled={!calibration}>{L('本地导入底图','Local image',lang)}</option></select></label>
          {finite(splitZ) && <label>{t('replay.floor')}<select value={floor} onChange={e => setFloor(e.target.value)}><option value="all">{L('全部','All',lang)}</option><option value="upper">{L('上层','Upper',lang)}</option><option value="lower">{L('下层','Lower',lang)}</option></select></label>}
          <label>{L('地图缩放','Map zoom',lang)}<select value={zoom} onChange={e=>setZoom(Number(e.target.value))}>{[1,1.5,2,3].map(n=><option key={n} value={n}>{n}×</option>)}</select></label>
          <button type="button" aria-controls="layer-panel" aria-expanded={layersVisible}
            onClick={()=>setLayerPreference(prev=>({...prev,[space]:!layersVisible}))}><Icon name="filter" size={14}/>{L('图层','Layers',lang)}</button></>}
          <button type="button" aria-controls="observer-panel" aria-expanded={rosterVisible}
            onClick={()=>setRosterPreference(prev=>({...prev,[space]:!rosterVisible}))}><Icon name="list" size={14}/>{L('观察面板','Inspector',lang)}</button>
        </div>
        {panel !== '3d' && <details className="replay-source-note"><summary>{L('地图来源与版本','Map source and version',lang)}</summary>{useRadar ? <p className="replay-source">{L('离线雷达：Awpy-data / Valve · 资源版本 1.41.9.2，demo patch ','Radar: Awpy-data / Valve · asset 1.41.9.2, demo patch ',lang)}{meta.patch_version || L('未知','unknown',lang)}。{L('版本匹配尚未验证，布局仅作参考；不用于遮挡判定。','Asset/demo versions are not verified; layout is reference only and cannot determine occlusion.',lang)}</p> : <p className="replay-source">{useCustom ? L('自定义本地校准底图','Local calibrated image',lang) : L('世界坐标图：真实 X / Y 位置，不含地图墙体和遮挡。','World coordinates: real X/Y, no walls or occlusion.',lang)} · {finite(splitZ) ? L('楼层按 Z 分界显示','floor split by Z',lang) : L('没有楼层校准，显示全部高度','no floor calibration; all heights',lang)}</p>}</details>}
        <div className="bench-grid" data-layers={layersVisible} data-inspector={rosterVisible}>
          {layersVisible && <div id="layer-panel"><TacticalLayers controls={tactics} lang={lang}/></div>}
          <div className="replay-stage">
            {is3d ? <React.Suspense fallback={<p className="replay-scene-loading" role="status">{L('正在打开三维场景…','Opening 3D scene…',lang)}</p>}>
              <Replay3D fileEditor={<DemoFileEditor key={jobId} jobId={jobId} players={meta.players} selected={selected} t={(zh,en)=>L(zh,en,lang)}/>} key={meta.demo_hash || jobId} demoKey={meta.demo_hash || jobId} playing={playing} canCapture={!!data?.tick_seconds && !obscured && !graphicsLost && !busy}
                clipShelf={<ClipShelf lang={lang} demo={meta.demo_hash} map={meta.map_name} tickSeconds={meta.tick_seconds}
                  entries={bookmarks} title={title} setTitle={setTitle} visit={gotoBookmark} save={saveBookmark} error={bookmarkError}
                  disabled={!data || busy || saving || !!marked && marked.end===undefined}/>}
                range={marked?.round===round ? marked:null}
                markIn={()=>{setPlaying(false);setMarked({round,start:tick});}}
                markOut={()=>{if(marked?.round===round && tick>marked.start)setMarked({...marked,end:tick});}}
                clearRange={()=>{clip.current=null;setMarked(null);}}
                startTake={()=>setPlaying(true)} prepareTake={()=>{
                  if(!data?.tick_seconds)return null;
                  const range=marked?.round===round && marked.end!==undefined ? {start:marked.start,end:marked.end}:null;
                  clip.current=range;setRepeatMoment(false);
                  const first=range?.start ?? (tick>=data.end ? data.start:tick);
                  setPlaying(false);setTick(first);return first;
                }} onIssue={graphicsIssue} mode={camera} onMode={setCamera} scene={replayScene(meta, round, tick, players[0]?.tick ?? null, pose.rows)} selected={selected} busy={busy} lang={lang}
                killFeed={<ReplayKillFeed deaths={deaths} tick={tick} tickSeconds={data?.tick_seconds} lang={lang}/>}
                roundEvents={data?.events} events={currentEvents} projectiles={grenades?.key === projectileKey ? grenades.value : undefined} sampleEndTick={pose.endTick} onSelect={selectPlayer}/>
            </React.Suspense> : <>
            <svg className={'replay-map' + (drawing ? ' drawing' : '')} viewBox={viewBox} tabIndex={0} aria-label={L('玩家位置与朝向回放地图','Player positions and facing replay map',lang)} role="group"
              onPointerDown={e => { if (!drawing) return; if (lines.length >= 40) { setError(L('最多保留 40 条画线。','Up to 40 drawings.',lang)); return; } e.currentTarget.setPointerCapture(e.pointerId); setDrawActive(true); setLines(v => [...v, [drawPoint(e)]]); }}
              onPointerMove={e => { if (!drawing || !drawActive) return; const p = drawPoint(e); setLines(v => v.reduce((n, a) => n + a.length, 0) >= 4000 ? v : [...v.slice(0, -1), [...v[v.length - 1], p]]); }}
              onPointerUp={() => setDrawActive(false)} onPointerCancel={() => setDrawActive(false)}>
              <rect width="1024" height="1024" fill="#101b27" />
              {imageUrl && <image href={imageUrl} x="32" y="32" width="960" height="960" preserveAspectRatio="none" />}
              {!imageUrl && Array.from({length: 9}, (_, i) => <g key={i} opacity=".2" stroke="#a6b6c7"><path d={`M ${32 + i * 120} 32 V 992 M 32 ${32 + i * 120} H 992`} /></g>)}
              <TacticalOverlay layers={layers} data={data} tick={tick} sampleTick={sampleTick} selected={selected} recent={currentEvents}
                frames={frames} project={project} onFloor={onFloor} tracks={grenades?.key===projectileKey ? grenades.value : undefined} describe={describe}/>
              {lines.map((l, i) => <polyline key={i} points={l.map(p => { const a = project(p.x, p.y); return `${a.x},${a.y}`; }).join(' ')} fill="none" stroke="#e9a8ff" strokeWidth="4" strokeLinecap="round" />)}
              {layers.has('positions') && players.filter((s: Obj) => finite(s.X) && finite(s.Y) && onFloor(s.Z) && (layers.has('eliminated') || s.is_alive!==false)).map((s: Obj) => { const p = project(s.X, s.Y); const dead = s.is_alive === false || (finite(s.health) && s.health <= 0); const color = s.team_num === 2 ? '#f6c477' : '#71c6ff'; const a = (s.yaw || 0) * Math.PI / 180; const select = () => { if (!drawing) { setSelected(s.player_id); onSelectPlayer?.(s.player_id); } };
                return <g key={s.player_id} role={drawing ? undefined : 'button'} tabIndex={drawing ? undefined : 0} aria-label={s.name} aria-pressed={s.player_id === selected} onKeyDown={e => { if (!drawing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(); } }} opacity={dead ? .4 : selected && selected !== s.player_id ? .55 : 1} onClick={select} style={{cursor: drawing ? 'crosshair' : 'pointer'}}><title>{s.name} · {s.health ?? '?'} HP · {s.active_weapon_name || L('武器未知','weapon unknown',lang)} · Z {s.Z?.toFixed(0)}</title>{layers.has('facing') && !dead && finite(s.yaw) && <line x1={p.x} y1={p.y} x2={p.x + Math.cos(a) * 29} y2={p.y - Math.sin(a) * 29} stroke={color} strokeWidth="4" />}<circle cx={p.x} cy={p.y} r={selected === s.player_id ? 12 : 9} fill={dead ? '#8995a3' : color} stroke={selected === s.player_id ? '#fff' : '#111'} strokeWidth="3" />{dead && <path d={`M ${p.x - 5} ${p.y - 5} l 10 10 m -10 0 l 10 -10`} stroke="#202530" strokeWidth="2" />}{(layers.has('names') || layers.has('weapon')) && <text x={p.x + 13} y={p.y - 12} fill={color} fontSize="24" stroke="#101b27" strokeWidth="4" paintOrder="stroke">{[layers.has('names') && s.name,layers.has('weapon') && s.active_weapon_name].filter(Boolean).join(' · ')}</text>}</g>; })}
            </svg>
            {busy && <div className="replay-loading">{L('正在加载此回合…','Loading round…',lang)}</div>}
            <div className="map-readout"><b>{exactFrame ? L('精确采样','Exact sample',lang) : L('采样位置','Sampled positions',lang)}</b>
              <span>tick {exactFrame ? tick : sampleTick < 0 ? '—' : sampleTick}</span>
              {layers.has('density') && <span>{L('全回合存活位置采样密度','Alive samples across the whole round',lang)}</span>}
              {layers.has('trajectory') && <span>{grenades?.key!==projectileKey ? L('读取弹体…','Loading tracks…',lang) : grenades.value.status==='ready' ? L('实测弹体','Recorded tracks',lang)+' · '+grenades.value.tracks.length : L('此回合无可用弹体轨迹','Projectile tracks unavailable',lang)}</span>}
            </div>
            </>}
          </div>
          {rosterVisible && <div id="observer-panel"><ReplayInspector lang={lang} jobId={jobId} round={eventRound} tick={tick}
            players={players} selected={selected} events={data?.events || []} layers={layers} describe={describe} seek={jump} onSelect={selectPlayer}/></div>}
        </div>
        <div className="replay-stage timeline-dock">
            <div className="replay-transport"><button type="button" disabled={!data?.tick_seconds || is3d && graphicsLost} onClick={togglePlayback} aria-label={playing ? t('replay.pause') : t('replay.play')}>{playing ? 'Ⅱ ' + t('replay.pause') : '▶ ' + t('replay.play')}</button><button type="button" disabled={!data} onClick={() => jump(tick - 1)}>−1</button><button type="button" disabled={!data} onClick={() => jump(tick + 1)}>+1</button><label>{t('replay.speed')}<select value={speed} onChange={e => setSpeed(Number(e.target.value))}>{playbackSpeeds.map(x => <option key={x} value={x}>{x}×</option>)}</select></label><label>{L('定位时间步','Tick',lang)}<input type="number" min={data?.start} max={data?.end} value={tick} onChange={e => jump(Number(e.target.value))} /></label><span>{time}</span></div>
            <ReplayTimeline key={jobId + round} label={L('回放时间轴','Replay timeline',lang)} disabled={!data} start={data?.start ?? tick} end={data?.end ?? tick} tick={tick} tickSeconds={data?.tick_seconds} onSeek={jump} />
            <div className="replay-event-track" aria-label={L('回合事件标记','Round event markers',lang)}>{trackEvents.map((e: Obj) => <button key={e.event_id} className={'event-mark ' + e.event_name} style={{left: `${data ? 100 * (e.tick - data.start) / Math.max(1, data.end - data.start) : 0}%`}} title={`${e.tick} · ${describe(e)}`} aria-label={`${e.tick} · ${describe(e)}`} onClick={() => jump(e.tick)} />)}</div>

        </div>
        {data && <ReplayMoments repeat={repeatMoment} onRepeat={setRepeatMoment} key={jobId + round} events={data.events} tick={tick} lang={lang} canPlay={!!data.tick_seconds && !(is3d && graphicsLost)} describe={describe} onJump={e => jump(e.tick)} onWatch={watchMoment}/>}
        </div>
        {evidencePanel}
        <details className="replay-notebook" open={notebookOpen} onToggle={e=>setNotebookOpen(e.currentTarget.open)}><summary>{L('回合事件与片段收藏', 'Round events and saved clips', lang)}</summary>
        {notebookOpen && <div className="replay-bottom">
          <section className="panel replay-events"><div className="row"><h3>{t('replay.events')}</h3><label>{L('事件类型','Event type',lang)}<select value={eventFilter} onChange={e => setEventFilters({...eventFilters, [filterView]:e.target.value})}><option value="">{L('全部事件','All events',lang)}</option>{(meta.scene_event_types || meta.event_types || []).map((x: string) => <option key={x} value={x}>{eventLabel(x)}</option>)}</select></label></div>{unextractedBombEvents && <p className="muted">{L('这份旧分析未提取录像中的 C4 交接事件。可在任务列表中按原配置重新分析。','This analysis predates C4 handover extraction. Rerun it with the original settings from Jobs.',lang)}</p>}<details className="replay-event-details"><summary>{L('展开事件明细','Expand event details',lang)}</summary><div className="replay-events-list">{events.map((e: Obj) => <button key={e.event_id} className={e.tick === tick ? 'selected' : ''} onClick={() => jump(e.tick)}><code>{e.tick}</code><span>{describe(e)}</span></button>)}{!events.length && <p className="muted">{L('此范围没有该类型事件。','No events in this range.',lang)}</p>}</div></details></section>
          <section className="panel replay-notes"><h3>{L('收藏当前片段','Save current clip',lang)}</h3><label>{L('片段标题','Clip title',lang)}<input maxLength={160} value={title} onChange={e => setTitle(e.target.value)} placeholder={L('例如：B 点补枪时机','e.g. B-site trade timing',lang)} /></label><label>{L('复盘备注','Note',lang)}<textarea maxLength={4000} value={note} onChange={e => setNote(e.target.value)} placeholder={L('发生了什么？下次想怎样调整？','What happened? What will you change?',lang)} /></label><div className="clip-range"><span>{marked ? 'tick '+marked.start+' – '+(marked.end ?? '…') : L('当前时间点','Current tick',lang)}</span>
          <button disabled={!data} onClick={()=>{setPlaying(false);setMarked({round,start:tick});}}>{L('标记起点','Mark in',lang)}</button>
          <button disabled={!data || !marked || tick<=marked.start} onClick={()=>marked && setMarked({...marked,end:tick})}>{L('标记终点','Mark out',lang)}</button>
          {marked && <button onClick={()=>{clip.current=null;setMarked(null);}}>{L('清除区间','Clear range',lang)}</button>}</div><div className="replay-note-actions">{!is3d && <><button type="button" aria-pressed={drawing} onClick={() => { setDrawing(v => !v); setPlaying(false); }}>{drawing ? L('结束画线','Stop drawing',lang) : L('在地图上画线','Draw on map',lang)}</button><button type="button" disabled={!lines.length} onClick={() => setLines(v => v.slice(0, -1))}>{L('撤销一条','Undo stroke',lang)}</button></>}<button type="button" disabled={!data || saving || !!marked && marked.end===undefined} onClick={saveBookmark}>{L('保存片段与备注','Save clip',lang)}</button></div><small>{L('保存当前 tick、玩家、回合和绘图；相同 demo 的重跑任务共享书签。','Saves tick, player, round and drawing; jobs from the same demo share bookmarks.',lang)}</small>{bookmarkError && <p role="alert" className="form-error">{bookmarkError}</p>}<div className="replay-bookmarks">{bookmarks.map((b: Obj) => <div key={b.id}><button type="button" onClick={() => gotoBookmark(b)}><strong>{b.title}</strong><small>{roundTag(meta?.rounds, b.round_id)} · tick {b.tick}{finite(b.end_tick) ? '–'+b.end_tick : ''} · {b.note || L('无备注','no note',lang)}</small></button><button type="button" disabled={removing.includes(b.id)} aria-busy={removing.includes(b.id)} onClick={e => removeBookmark(b, e.currentTarget.parentElement)} aria-label={L('移除书签','Remove bookmark',lang) + ' ' + b.title}>{L('移除','Remove',lang)}</button></div>)}</div>{trash.length > 0 && <details><summary>{L('已移除的书签','Removed bookmarks',lang)} ({trash.length})</summary>{trash.map(b => <div className="replay-trash" key={b.id}><span>{b.title}</span><button type="button" onClick={() => restoreBookmark(b.id)}>{L('恢复','Restore',lang)}</button></div>)}</details>}</section>
        </div>}
        </details>
        {!is3d && <details className="panel replay-calibration"><summary>{L('本地底图导入、校准与回放说明','Local map import, calibration and replay notes',lang)}</summary><p>{L('导入俯视雷达图，并填写图片四边对应的世界坐标。只支持无旋转、X 向右 / Y 向上的底图；图片留白也必须计入范围。校准只保存在此浏览器，书签保存在应用数据目录。','Import a top-down radar image and fill the world bounds of its four edges. No rotation; X right / Y up. Calibration stays in this browser; bookmarks stay in app data.',lang)}</p><label>{L('导入底图','Import image',lang)}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const f = e.target.files?.[0]; if (f) importImage(f); }} /></label>{calibration && <><div className="replay-controls">{(['xMin','xMax','yMin','yMax'] as const).map(k => <label key={k}>{({xMin:L('图片左边 X','Left edge X',lang),xMax:L('图片右边 X','Right edge X',lang),yMin:L('图片下边 Y','Bottom edge Y',lang),yMax:L('图片上边 Y','Top edge Y',lang)})[k]}<input type="number" value={finite(calibration[k]) ? calibration[k] : ''} onChange={e => {setCalibrationNotice(null); setCalibration({...calibration, [k]:e.currentTarget.valueAsNumber});}} /></label>)}<label>{L('上下层 Z 分界（可选）','Z split (optional)',lang)}<input type="number" value={calibration.splitZ ?? ''} onChange={e => {setCalibrationNotice(null); setCalibration({...calibration, splitZ: e.target.value === '' ? undefined : e.currentTarget.valueAsNumber});}} /></label></div><button type="button" onClick={saveCalibration}>{L('保存本地校准','Save calibration',lang)}</button></>}{calibrationNotice && <div role={calibrationNotice.error ? 'alert' : 'status'} className={calibrationNotice.error ? 'alert error' : 'notice'}>{calibrationNotice.text}</div>}{meta.limitations?.map((s: string) => <p className="muted" key={s}>{serverText(s)}</p>)}</details>}
      </>}
    </>}
  </section>;
}

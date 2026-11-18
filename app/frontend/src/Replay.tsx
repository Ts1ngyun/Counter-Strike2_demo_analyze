import React, {useEffect, useMemo, useRef, useState} from 'react';
import './Replay.css';
import MapAnalysis from './MapAnalysis';
import Replay3D, {replayScene} from './components/Replay3D';
import Icon from './ui/Icon';
import type {Obj, Result} from './app/format';
import {roundCode, roundTag} from './components/analysis';
import {serverText} from './explain/serverText';
import {L, useI18n} from './i18n';

type Point = {x: number; y: number};
type Calibration = {image: string; xMin: number; xMax: number; yMin: number; yMax: number; splitZ?: number};
export type ReplayFocus = {tick: number; round_id?: string; player_id?: string; module?: string; evidence?: string; nonce?: number};
type Panel = '2d' | 'spatial' | '3d';

async function request(path: string, options?: RequestInit) {
  const r = await fetch('/api' + path, options);
  const d = await r.json();
  if (!r.ok) throw Error(typeof d.detail === 'string' ? d.detail : 'Request failed');
  return d;
}
const finite = (n: any): n is number => typeof n === 'number' && Number.isFinite(n);

export function Replay({syncRoute=true, obscured, jobId, focus, panel, onPanel, onSelectPlayer, result, onOpenJob}: {
  syncRoute?: boolean; obscured?: boolean; jobId: string; focus?: ReplayFocus; panel: string; onPanel: (panel: Panel) => void; onSelectPlayer?: (id: string) => void; result?: Result | null; onOpenJob?: (jobId: string, focus: ReplayFocus) => void;
}) {
  const {t, lang} = useI18n();
  const [retry, setRetry] = useState(0);
  const [meta, setMeta] = useState<Obj | null>(null);
  const [data, setData] = useState<Obj | null>(null);
  const [round, setRound] = useState('');
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { if (obscured) setPlaying(false); }, [obscured]);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [bookmarks, setBookmarks] = useState<Obj[]>([]);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Point[][]>([]);
  const [drawing, setDrawing] = useState(false);
  const [drawActive, setDrawActive] = useState(false);
  const [showNames, setShowNames] = useState(true);
  const [eventFilter, setEventFilter] = useState('');
  const [mapData, setMapData] = useState<Obj>({});
  const [mapMode, setMapMode] = useState('radar');
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [floor, setFloor] = useState('all');
  const [message, setMessage] = useState('');
  const [exact, setExact] = useState<{tick: number; round: string; states: Obj[]} | null>(null);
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
    setMeta(null); setData(null); setRound(''); setError(''); setPlaying(false); setLines([]); setMapMode('radar'); setFloor('all'); setTrash([]); setBookmarks([]); setSelected(focus?.player_id || '');
    const evidenceOnly = !!focus?.evidence && !focus?.round_id;
    pendingTick.current = evidenceOnly ? null : (focus?.tick ?? null);
    Promise.all([request(base + '/meta'), request(base + '/bookmarks')]).then(([m, b]) => {
      if (cancelled) return;
      setMeta(m); setBookmarks(b.bookmarks || []); setTrash(b.trash || []);
      if (evidenceOnly) { setSelected(focus?.player_id || ''); return; }
      const target = m.rounds.find((r: Obj) => r.round_id === focus?.round_id) || m.rounds.find((r: Obj) => focus && focus.tick >= r.start_tick && focus.tick <= r.end_tick) || m.rounds[0];
      setRound(target?.round_id || '');
      setTick(focus?.tick ?? target?.live_tick ?? target?.start_tick ?? 0);
      try {
        const c = JSON.parse(localStorage.getItem('cs2-replay-map:' + m.map_name) || 'null');
        if (c && c.image?.startsWith('data:image/') && [c.xMin, c.xMax, c.yMin, c.yMax].every(finite) && c.xMin < c.xMax && c.yMin < c.yMax) { setCalibration(c); setMapMode('custom'); } else setCalibration(null);
      } catch { setCalibration(null); }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [jobId, retry]);

  useEffect(() => {
    if (!meta || !focus) return;
    if (focus.evidence && !focus.round_id) { setEvidenceOpen(true); setSelected(focus.player_id || ''); return; }
    const r = meta.rounds.find((x: Obj) => x.round_id === focus.round_id) || meta.rounds.find((x: Obj) => focus.tick >= x.start_tick && focus.tick <= x.end_tick);
    if (r) { pendingTick.current = focus.tick; setPlaying(false); setRound(r.round_id); setTick(focus.tick); setSelected(focus.player_id || ''); }
    if (focus.evidence) setEvidenceOpen(true);
  }, [focus, meta]);

  useEffect(() => {
    if (!meta || !syncRoute) return;
    try {
      const u = new URLSearchParams(window.location.search);
      for (const key of ['section', 'scope', 'module', 'evidence']) u.delete(key);
      if (focus?.module) u.set('module', focus.module);
      if (focus?.evidence) u.set('evidence', focus.evidence);
      u.set('view', 'replay'); u.set('job', jobId); u.set('tick', String(tick));
      if (round) u.set('round', round); else u.delete('round');
      if (selected) u.set('player', selected); else u.delete('player');
      if (panel && panel !== '2d') u.set('panel', panel); else u.delete('panel');
      window.history.replaceState(null, '', window.location.pathname + (u.toString() ? '?' + u.toString() : ''));
    } catch {}
  }, [meta, jobId, tick, round, selected, panel, focus, syncRoute]);

  useEffect(() => {
    if (!round) return;
    let cancelled = false;
    setBusy(true); setPlaying(false); setData(null); setExact(null); setError(''); setLines([]);
    request(base + '/frames?round_id=' + encodeURIComponent(round)).then(d => {
      if (cancelled) return;
      setData(d);
      const r = meta?.rounds.find((x: Obj) => x.round_id === round);
      setTick(Math.max(d.start, Math.min(d.end, pendingTick.current ?? r?.live_tick ?? d.start)));
      pendingTick.current = null;
    }).catch(e => { if (!cancelled) setError(e.message); }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [jobId, round]);

  useEffect(() => {
    if (!playing || !data?.tick_seconds) return;
    let last = performance.now(), fraction = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      fraction += (now - last) / 1000 / data.tick_seconds * speed; last = now;
      const advance = Math.floor(fraction); fraction -= advance;
      if (advance) setTick(current => { const next = Math.min(data.end, current + advance); if (next === data.end) setPlaying(false); return next; });
    }, 40);
    return () => clearInterval(timer);
  }, [playing, speed, data]);

  useEffect(() => {
    setExact(null);
    if (playing || !data || tick < data.start || tick > data.end) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request(base + `/frames?round_id=${encodeURIComponent(round)}&start=${tick}&end=${tick}&step=1`, {signal: controller.signal})
        .then(d => { if (!controller.signal.aborted) setExact({tick, round, states: d.states}); }).catch(() => {});
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [tick, playing, data, round, jobId]);

  const frames = useMemo(() => { const map = new Map<number, Obj[]>(); for (const s of data?.states || []) { if (!map.has(s.tick)) map.set(s.tick, []); map.get(s.tick)!.push(s); } return map; }, [data]);
  const ticks = useMemo(() => Array.from(frames.keys()).sort((a, b) => a - b), [frames]);
  const sampleTick = useMemo(() => { let lo = 0, hi = ticks.length - 1, best = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (ticks[mid] <= tick) { best = ticks[mid]; lo = mid + 1; } else hi = mid - 1; } return best; }, [ticks, tick]);
  const exactFrame = !playing && exact?.tick === tick && exact.round === round ? exact.states : null;
  const players = exactFrame ?? (sampleTick >= 0 && tick - sampleTick < (data?.step || 1) ? frames.get(sampleTick) || [] : []);
  const radar = meta ? mapData[meta.map_name] : null;
  const radarAvailable = !!radar && meta?.map_name !== 'rush_001';
  const useCustom = mapMode === 'custom' && !!calibration;
  const useRadar = mapMode === 'radar' && radarAvailable;
  const b = meta?.bounds;
  const worldSize = b ? Math.max(b.x_max - b.x_min, b.y_max - b.y_min, 100) + 300 : 5000;
  const world = {xMin: b ? (b.x_min + b.x_max - worldSize) / 2 : -2500, xMax: b ? (b.x_min + b.x_max + worldSize) / 2 : 2500, yMin: b ? (b.y_min + b.y_max - worldSize) / 2 : -2500, yMax: b ? (b.y_min + b.y_max + worldSize) / 2 : 2500};
  const bounds = useCustom ? calibration! : useRadar ? {xMin: radar.pos_x, xMax: radar.pos_x + 1024 * radar.scale, yMin: radar.pos_y - 1024 * radar.scale, yMax: radar.pos_y} : world;
  const splitZ = useCustom ? calibration?.splitZ : useRadar && radar.verticalsections?.lower ? Number(radar.verticalsections.lower.AltitudeMax) : undefined;
  const imageUrl = useCustom ? calibration!.image : useRadar ? `/maps/${meta?.map_name}.png` : null;
  const project = (x: number, y: number): Point => ({x: 32 + (x - bounds.xMin) / (bounds.xMax - bounds.xMin) * 960, y: 32 + (bounds.yMax - y) / (bounds.yMax - bounds.yMin) * 960});
  const visible = (s: Obj) => !finite(splitZ) || floor === 'all' || (floor === 'lower' ? s.Z < splitZ : s.Z >= splitZ);
  const jump = (n: number) => { setPlaying(false); setTick(Math.max(data?.start ?? 0, Math.min(data?.end ?? n, n))); };
  const gotoBookmark = (b: Obj) => { pendingTick.current = b.tick; setRound(b.round_id); setTick(b.tick); setSelected(b.player_id || ''); setPlaying(false); setTitle(b.title); setNote(b.note); setTimeout(() => setLines(b.lines || []), 0); };
  const saveBookmark = async () => { const targetJob = jobId; try { const b = await request(base + '/bookmarks', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({round_id: round, tick, player_id: selected || null, title: title.trim() || `${round} · tick ${tick}`, note, lines})}); if (currentJob.current !== targetJob) return; setBookmarks(v => [...v, b]); setMessage(L('片段、备注和绘图已保存到本机。', 'Clip, note and drawing saved locally.', lang)); } catch (e: any) { setError(e.message); } };
  const removeBookmark = async (id: string) => { const targetJob = jobId; try { await request(base + '/bookmarks/' + id, {method: 'DELETE'}); if (currentJob.current !== targetJob) return; const removed = bookmarks.find(x => x.id === id); if (removed) setTrash(v => [...v, removed]); setBookmarks(v => v.filter(x => x.id !== id)); setMessage(L('已移入本地回收记录。', 'Moved to local trash.', lang)); } catch (e: any) { setError(e.message); } };
  const restoreBookmark = async (id: string) => { const targetJob = jobId; try { const b = await request(base + '/bookmarks/' + id + '/restore', {method: 'POST'}); if (currentJob.current !== targetJob) return; setBookmarks(v => [...v, b]); setTrash(v => v.filter(x => x.id !== id)); } catch (e: any) { setError(e.message); } };
  const drawPoint = (e: React.PointerEvent<SVGSVGElement>) => { const svg = e.currentTarget, p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const matrix = svg.getScreenCTM(); const q = matrix ? p.matrixTransform(matrix.inverse()) : p; return {x: bounds.xMin + (q.x - 32) / 960 * (bounds.xMax - bounds.xMin), y: bounds.yMax - (q.y - 32) / 960 * (bounds.yMax - bounds.yMin)}; };
  const importImage = (file: File) => { if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { setError(L('请选择 2 MiB 以内 PNG/JPEG/WebP 图片。', 'Choose a PNG/JPEG/WebP under 2 MiB.', lang)); return; } const reader = new FileReader(); reader.onload = () => { setCalibration({image: String(reader.result), ...bounds}); setMapMode('custom'); setMessage(L('已载入图片；请填写世界坐标边界后保存校准。', 'Image loaded. Fill world bounds and save calibration.', lang)); }; reader.readAsDataURL(file); };
  const saveCalibration = () => { if (!calibration || ![calibration.xMin, calibration.xMax, calibration.yMin, calibration.yMax].every(finite) || calibration.xMin >= calibration.xMax || calibration.yMin >= calibration.yMax) { setError(L('校准边界必须是有效数值，最小值须小于最大值。', 'Calibration bounds must be finite and min < max.', lang)); return; } try { localStorage.setItem('cs2-replay-map:' + meta?.map_name, JSON.stringify(calibration)); setMessage(L('此地图的本地图片与校准已保存在当前浏览器。', 'Local image and calibration saved in this browser.', lang)); } catch { setError(L('浏览器存储空间不足，当前导入仍可使用。', 'Browser storage is full; the current import still works.', lang)); } };
  const events = (data?.events || []).filter((e: Obj) => !eventFilter || e.event_name === eventFilter);
  const currentEvents = (data?.events || []).filter((e: Obj) => e.tick <= tick && e.tick >= tick - (data?.tick_seconds ? 2 / data.tick_seconds : 128)).slice(-10);
  const time = data?.tick_seconds ? ((tick - data.start) * data.tick_seconds).toFixed(2) + (lang === 'zh' ? ' 秒' : ' s') : L('时间尺度未知', 'time scale unknown', lang);
  const eventName = (e: Obj) => ({player_death: L('击杀','Kill',lang), player_hurt: L('伤害','Damage',lang), player_blind: L('致盲','Blind',lang), flashbang_detonate: L('闪光爆开','Flash',lang), grenade_thrown: L('投掷','Throw',lang), bomb_planted: L('下包','Plant',lang), bomb_defused: L('拆包','Defuse',lang), bomb_exploded: L('爆炸','Explosion',lang)} as Obj)[e.event_name] || e.event_name;
  const describe = (e: Obj) => `${eventName(e)} · ${e.attacker_name ? e.attacker_name + ' → ' : ''}${e.user_name || ''}${e.weapon ? ' · ' + e.weapon : ''}${e.dmg_health != null ? ' −' + e.dmg_health + ' HP' : ''}`;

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
    if (!focus?.evidence || !focus.module) return;
    const controller = new AbortController();
    detailRequest.current = controller;
    setEvidenceOpen(true); setEvidenceModule(focus.module);
    request(`/jobs/${encodeURIComponent(jobId)}/evidence-item/${encodeURIComponent(focus.module)}/${encodeURIComponent(focus.evidence)}`, {signal: controller.signal})
      .then(d => { setEvidenceDetail(d); if (d.context?.round_id) { pendingTick.current = Number.isFinite(d.context.tick) ? d.context.tick : null; setRound(d.context.round_id); } if (Number.isFinite(d.context?.tick)) { setTick(d.context.tick); setPlaying(false); } })
      .catch(e => { if (!controller.signal.aborted) setEvidenceError(e.message); });
    return () => controller.abort();
  }, [focus?.evidence, focus?.module, jobId]);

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
      <button type="button" className="evidence-main" onClick={() => { setEvidenceDetail({evidence: row, context: {round_id: row.round_id, tick: row.tick, player_id: row.player_id, team: row.team}}); if (row.round_id) { pendingTick.current = Number.isFinite(row.tick) ? row.tick : null; setRound(row.round_id); if (Number.isFinite(row.tick)) setTick(row.tick); } else if (Number.isFinite(row.tick)) jump(row.tick); }}><code>{roundTag(meta?.rounds, row.round_id)} · {row.tick}</code><span>{row.player_name || row.player_id || '—'} · {row.kind || row.event_name || ''}</span><small>{serverText(row.reason) || row.judgement || ''}</small></button>
      <button type="button" className="link" onClick={() => { onPanel('2d'); if (row.round_id) { pendingTick.current = Number.isFinite(row.tick) ? row.tick : null; setRound(row.round_id); if (Number.isFinite(row.tick)) setTick(row.tick); } else jump(row.tick); }}>{t('replay.openEvidence')}</button>
    </div>)}{evidenceLoading && <p role="status">{t('common.loading')}</p>}{!evidenceLoading && !evidenceRows.length && !evidenceError && <p className="muted">{t('replay.noEvidence')}</p>}</div>
    {evidenceTotal > 30 && <div className="evidence-pager"><button type="button" disabled={evidencePage === 0} onClick={() => setEvidencePage(v => Math.max(0, v - 1))}>←</button><span>{evidencePage + 1} / {Math.ceil(evidenceTotal / 30)}</span><button type="button" disabled={(evidencePage + 1) * 30 >= evidenceTotal} onClick={() => setEvidencePage(v => v + 1)}>→</button></div>}
    {evidenceDetail?.evidence && <div className="evidence-detail"><div className="evidence-detail-head"><strong>{evidenceDetail.evidence.kind || evidenceDetail.evidence.event_name || evidenceDetail.module_id}</strong><button type="button" className="ghost" onClick={() => setEvidenceDetail(null)}>{t('common.close')}</button></div><p>{serverText(evidenceDetail.evidence.reason)}</p><pre>{JSON.stringify(evidenceDetail.evidence, null, 2)}</pre></div>}
  </details>;

  return <section className="replay-workspace">
    <header className="page-head replay-head"><div className="page-head-row"><div className="page-title-block"><span className="eyebrow"><span className="head-index">04</span>{t('replay.eyebrow')}</span><h1 className="page-title">{t('replay.title')}<span className="page-title-en">ROUND REPLAY</span></h1><p className="page-lede">{L('按回合查看位置、事件与地图；播放、定位和玩家状态都在这里。', 'Review positions, events and the map by round; playback, seeking and player state stay together.', lang)}</p></div><div className="head-facts"><div className="head-fact"><b>{meta?.map_name || '—'}</b><span>{t('common.map')}</span></div><div className="head-fact"><b>{meta?.rounds?.length ?? '—'}</b><span>{t('common.rounds')}</span></div><div className="head-fact"><b>{meta?.players?.length ?? '—'}</b><span>{t('common.players')}</span></div></div></div></header>
    <nav className="replay-tabs" aria-label={t('replay.panel')}>
      <button type="button" aria-pressed={panel === '2d'} className={panel === '2d' ? 'active' : ''} onClick={() => onPanel('2d')}>{t('replay.2d')}</button>
      <button type="button" aria-pressed={panel === 'spatial'} className={panel === 'spatial' ? 'active' : ''} onClick={() => { setPlaying(false); onPanel('spatial'); }}>{t('replay.spatial')}</button>
      <button type="button" aria-pressed={panel === '3d'} className={panel === '3d' ? 'active' : ''} onClick={() => { setDrawActive(false); setDrawing(false); onPanel('3d'); }}>{t('replay.3d')}<small className="replay-na">{L('实验', 'Experimental', lang)}</small></button>
      <span className="replay-tab-note">{panel === '3d' ? L('坐标预览', 'Coordinate preview', lang) : L('证据按需展开', 'Evidence on demand', lang)}</span>
    </nav>
    {error && <div role="alert" className="alert error">{error} <button onClick={() => setRetry(v => v + 1)}>{t('common.retry')}</button></div>}
    {message && <div role="status" className="notice">{message}<button type="button" onClick={() => setMessage('')}>{t('common.close')}</button></div>}
    {panel === 'spatial' ? <div className="replay-spatial"><MapAnalysis jobId={jobId} result={result || null} onReplay={(f, j) => { if (j && j !== jobId && onOpenJob) { onOpenJob(j, {tick: f.tick, round_id: f.round_id, player_id: f.player_id}); return; } onPanel('2d'); if (f.round_id) setRound(f.round_id); if (finite(f.tick)) { setTick(f.tick); setPlaying(false); } if (f.player_id) setSelected(f.player_id); }} /></div> : <>
      {!meta ? !error && <p className="muted"><Icon name="refresh" size={14} /> {L('正在读取回放信息…', 'Loading replay…', lang)}</p> : <>
        <div className="replay-controls">
          <label>{L('回放回合','Round',lang)}<select value={round} onChange={e => { pendingTick.current = null; setRound(e.target.value); setFloor('all'); }}>{meta.rounds.map((r: Obj) => <option key={r.round_id} value={r.round_id}>{roundCode(r)} · {r.winner_clan || L('胜队未知','winner unknown',lang)}{r.winner_side ? ' · ' + r.winner_side : ''}</option>)}</select></label>
          <label>{L('关注玩家','Player',lang)}<select value={selected} onChange={e => { setSelected(e.target.value); onSelectPlayer?.(e.target.value); }}><option value="">{L('全部玩家','All players',lang)}</option>{meta.players.map((p: Obj) => <option key={p.player_id} value={p.player_id}>{p.name}</option>)}</select></label>
          {panel !== '3d' && <><label>{L('地图显示','Map',lang)}<select value={mapMode} onChange={e => { setMapMode(e.target.value); setFloor('all'); }}><option value="radar" disabled={!radarAvailable}>{L('离线雷达底图','Offline radar',lang)}</option><option value="world">{L('世界坐标','World coordinates',lang)}</option><option value="custom" disabled={!calibration}>{L('本地导入底图','Local image',lang)}</option></select></label>
          {finite(splitZ) && <label>{t('replay.floor')}<select value={floor} onChange={e => setFloor(e.target.value)}><option value="all">{L('全部','All',lang)}</option><option value="upper">{L('上层','Upper',lang)}</option><option value="lower">{L('下层','Lower',lang)}</option></select></label>}
          <label className="replay-check"><input type="checkbox" checked={showNames} onChange={e => setShowNames(e.target.checked)} />{L('玩家名称','Names',lang)}</label></>}
        </div>
        {panel !== '3d' && <details className="replay-source-note"><summary>{L('地图来源与版本','Map source and version',lang)}</summary>{useRadar ? <p className="replay-source">{L('离线雷达：Awpy-data / Valve · 资源版本 1.41.9.2，demo patch ','Radar: Awpy-data / Valve · asset 1.41.9.2, demo patch ',lang)}{meta.patch_version || L('未知','unknown',lang)}。{L('版本匹配尚未验证，布局仅作参考；不用于遮挡判定。','Asset/demo versions are not verified; layout is reference only and cannot determine occlusion.',lang)}</p> : <p className="replay-source">{useCustom ? L('自定义本地校准底图','Local calibrated image',lang) : L('世界坐标图：真实 X / Y 位置，不含地图墙体和遮挡。','World coordinates: real X/Y, no walls or occlusion.',lang)} · {finite(splitZ) ? L('楼层按 Z 分界显示','floor split by Z',lang) : L('没有楼层校准，显示全部高度','no floor calibration; all heights',lang)}</p>}</details>}
        <div className={panel === '3d' ? 'replay-layout replay-layout-3d' : 'replay-layout'}>
          <div className="replay-stage">
            <div className="replay-transport"><button type="button" disabled={!data} onClick={() => setPlaying(v => !v)} aria-label={playing ? t('replay.pause') : t('replay.play')}>{playing ? 'Ⅱ ' + t('replay.pause') : '▶ ' + t('replay.play')}</button><button type="button" disabled={!data} onClick={() => jump(tick - 1)}>−1</button><button type="button" disabled={!data} onClick={() => jump(tick + 1)}>+1</button><label>{t('replay.speed')}<select value={speed} onChange={e => setSpeed(Number(e.target.value))}>{[.25,.5,1,2,4].map(x => <option key={x} value={x}>{x}×</option>)}</select></label><label>{L('定位时间步','Tick',lang)}<input type="number" min={data?.start} max={data?.end} value={tick} onChange={e => jump(Number(e.target.value))} /></label><span>{time}</span></div>
            <input className="replay-slider" aria-label={L('回放时间轴','Replay timeline',lang)} type="range" disabled={!data} min={data?.start || 0} max={data?.end || 1} step="1" value={tick} onChange={e => jump(Number(e.target.value))} />
            <div className="replay-event-track" aria-label={L('回合事件标记','Round event markers',lang)}>{events.map((e: Obj) => <button key={e.event_id} className={'event-mark ' + e.event_name} style={{left: `${data ? 100 * (e.tick - data.start) / Math.max(1, data.end - data.start) : 0}%`}} title={`${e.tick} · ${describe(e)}`} aria-label={`${e.tick} · ${describe(e)}`} onClick={() => jump(e.tick)} />)}</div>

            {panel === '3d' ? <Replay3D scene={replayScene(meta, round, tick, players[0]?.tick ?? null, players)} selected={selected} busy={busy} lang={lang} /> : <>
            <svg className={'replay-map' + (drawing ? ' drawing' : '')} viewBox="0 0 1024 1024" aria-label={L('玩家位置与朝向回放地图','Player positions and facing replay map',lang)} role="img"
              onPointerDown={e => { if (!drawing) return; if (lines.length >= 40) { setError(L('最多保留 40 条画线。','Up to 40 drawings.',lang)); return; } e.currentTarget.setPointerCapture(e.pointerId); setDrawActive(true); setLines(v => [...v, [drawPoint(e)]]); }}
              onPointerMove={e => { if (!drawing || !drawActive) return; const p = drawPoint(e); setLines(v => v.reduce((n, a) => n + a.length, 0) >= 4000 ? v : [...v.slice(0, -1), [...v[v.length - 1], p]]); }}
              onPointerUp={() => setDrawActive(false)} onPointerCancel={() => setDrawActive(false)}>
              <rect width="1024" height="1024" fill="#101b27" />
              {imageUrl && <image href={imageUrl} x="32" y="32" width="960" height="960" preserveAspectRatio="none" />}
              {!imageUrl && Array.from({length: 9}, (_, i) => <g key={i} opacity=".2" stroke="#a6b6c7"><path d={`M ${32 + i * 120} 32 V 992 M 32 ${32 + i * 120} H 992`} /></g>)}
              {lines.map((l, i) => <polyline key={i} points={l.map(p => { const a = project(p.x, p.y); return `${a.x},${a.y}`; }).join(' ')} fill="none" stroke="#e9a8ff" strokeWidth="4" strokeLinecap="round" />)}
              {players.filter((s: Obj) => finite(s.X) && finite(s.Y) && visible(s)).map((s: Obj) => { const p = project(s.X, s.Y); const dead = s.is_alive === false || (finite(s.health) && s.health <= 0); const color = s.team_num === 2 ? '#f6c477' : '#71c6ff'; const a = (s.yaw || 0) * Math.PI / 180; return <g key={s.player_id} opacity={dead ? .4 : selected && selected !== s.player_id ? .55 : 1} onClick={() => { if (!drawing) { setSelected(s.player_id); onSelectPlayer?.(s.player_id); } }} style={{cursor: drawing ? 'crosshair' : 'pointer'}}><title>{s.name} · {s.health ?? '?'} HP · {s.active_weapon_name || L('武器未知','weapon unknown',lang)} · Z {s.Z?.toFixed(0)}</title>{!dead && finite(s.yaw) && <line x1={p.x} y1={p.y} x2={p.x + Math.cos(a) * 29} y2={p.y - Math.sin(a) * 29} stroke={color} strokeWidth="4" />}<circle cx={p.x} cy={p.y} r={selected === s.player_id ? 12 : 9} fill={dead ? '#8995a3' : color} stroke={selected === s.player_id ? '#fff' : '#111'} strokeWidth="3" />{dead && <path d={`M ${p.x - 5} ${p.y - 5} l 10 10 m -10 0 l 10 -10`} stroke="#202530" strokeWidth="2" />}{showNames && <text x={p.x + 13} y={p.y - 12} fill={color} fontSize="17" stroke="#101b27" strokeWidth="4" paintOrder="stroke">{s.name}</text>}</g>; })}
              {currentEvents.filter((e: Obj) => finite(e.x) && finite(e.y)).map((e: Obj) => { const p = project(e.x, e.y); return <g key={e.event_id}><circle cx={p.x} cy={p.y} r="20" stroke="#fff2a1" fill="none" strokeWidth="3" /><text x={p.x + 25} y={p.y} fill="#fff2a1" fontSize="17">{eventName(e)}</text></g>; })}
              <text x="38" y="1015" fill="#a6b6c7" fontSize="15">X → · Y ↑ · {L('黄色 T / 蓝色 CT','yellow T / blue CT',lang)} · {L('时间步','tick',lang)} {tick}{exactFrame ? L('（精确采样）',' (exact)',lang) : L('（显示采样）',' (sample)',lang)}</text>
            </svg>
            {busy && <div className="replay-loading">{L('正在加载此回合…','Loading round…',lang)}</div>}
            <div className="replay-legend"><span>{L('红：击杀','Red: kill',lang)}</span><span>{L('蓝：伤害','Blue: damage',lang)}</span><span>{L('黄：闪光','Yellow: flash',lang)}</span><span>{L('绿：炸弹 / 投掷','Green: bomb / throw',lang)}</span><span>{L('预览间隔','preview step',lang)} {data?.step ?? '—'} · {L('暂停时读取精确时间步','exact tick while paused',lang)}</span></div>
            <div className="replay-current-events">{currentEvents.map((e: Obj) => <button key={e.event_id} onClick={() => jump(e.tick)}>{describe(e)}</button>)}</div>
            </>}
          </div>
          {panel !== '3d' && <div className="replay-roster"><h3>{L('此刻玩家状态','Players now',lang)}</h3>{players.map((p: Obj) => <button key={p.player_id} type="button" className={(selected === p.player_id ? 'selected ' : '') + (p.is_alive === false ? 'dead' : '')} onClick={() => { setSelected(p.player_id); onSelectPlayer?.(p.player_id); }}><span><i className={p.team_num === 2 ? 't' : 'ct'} />{p.name}<b>{p.health ?? '—'} HP</b></span><small>{p.active_weapon_name || L('武器未知','weapon unknown',lang)} · Z {finite(p.Z) ? p.Z.toFixed(0) : L('未知','unknown',lang)}</small></button>)}{!players.length && <p>{L('当前 tick 无可用玩家状态。','No player states at this tick.',lang)}</p>}</div>}
        </div>
        {panel !== '3d' && <>
        {evidencePanel}
        <details className="replay-notebook"><summary>{L('回合事件与片段收藏', 'Round events and saved clips', lang)}</summary>
        <div className="replay-bottom">
          <section className="panel replay-events"><div className="row"><h3>{t('replay.events')}</h3><label>{L('事件类型','Event type',lang)}<select value={eventFilter} onChange={e => setEventFilter(e.target.value)}><option value="">{L('全部事件','All events',lang)}</option>{(meta.event_types || []).map((x: string) => <option key={x} value={x}>{x}</option>)}</select></label></div><details className="replay-event-details"><summary>{L('展开事件明细','Expand event details',lang)}</summary><div className="replay-events-list">{events.map((e: Obj) => <button key={e.event_id} className={e.tick === tick ? 'selected' : ''} onClick={() => jump(e.tick)}><code>{e.tick}</code><span>{describe(e)}</span></button>)}{!events.length && <p className="muted">{L('此范围没有该类型事件。','No events in this range.',lang)}</p>}</div></details></section>
          <section className="panel replay-notes"><h3>{L('收藏当前片段','Save current clip',lang)}</h3><label>{L('片段标题','Clip title',lang)}<input maxLength={160} value={title} onChange={e => setTitle(e.target.value)} placeholder={L('例如：B 点补枪时机','e.g. B-site trade timing',lang)} /></label><label>{L('复盘备注','Note',lang)}<textarea maxLength={4000} value={note} onChange={e => setNote(e.target.value)} placeholder={L('发生了什么？下次想怎样调整？','What happened? What will you change?',lang)} /></label><div className="replay-note-actions"><button type="button" aria-pressed={drawing} onClick={() => { setDrawing(v => !v); setPlaying(false); }}>{drawing ? L('结束画线','Stop drawing',lang) : L('在地图上画线','Draw on map',lang)}</button><button type="button" disabled={!lines.length} onClick={() => setLines(v => v.slice(0, -1))}>{L('撤销一条','Undo stroke',lang)}</button><button type="button" disabled={!data} onClick={saveBookmark}>{L('保存片段与备注','Save clip',lang)}</button></div><small>{L('保存当前 tick、玩家、回合和绘图；相同 demo 的重跑任务共享书签。','Saves tick, player, round and drawing; jobs from the same demo share bookmarks.',lang)}</small><div className="replay-bookmarks">{bookmarks.map((b: Obj) => <div key={b.id}><button type="button" onClick={() => gotoBookmark(b)}><strong>{b.title}</strong><small>{roundTag(meta?.rounds, b.round_id)} · tick {b.tick} · {b.note || L('无备注','no note',lang)}</small></button><button type="button" onClick={() => removeBookmark(b.id)} aria-label={L('移除书签','Remove bookmark',lang) + ' ' + b.title}>{L('移除','Remove',lang)}</button></div>)}</div>{trash.length > 0 && <details><summary>{L('已移除的书签','Removed bookmarks',lang)} ({trash.length})</summary>{trash.map(b => <div className="replay-trash" key={b.id}><span>{b.title}</span><button type="button" onClick={() => restoreBookmark(b.id)}>{L('恢复','Restore',lang)}</button></div>)}</details>}</section>
        </div>
        </details>
        <details className="panel replay-calibration"><summary>{L('本地底图导入、校准与回放说明','Local map import, calibration and replay notes',lang)}</summary><p>{L('导入俯视雷达图，并填写图片四边对应的世界坐标。只支持无旋转、X 向右 / Y 向上的底图；图片留白也必须计入范围。校准只保存在此浏览器，书签保存在应用数据目录。','Import a top-down radar image and fill the world bounds of its four edges. No rotation; X right / Y up. Calibration stays in this browser; bookmarks stay in app data.',lang)}</p><label>{L('导入底图','Import image',lang)}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const f = e.target.files?.[0]; if (f) importImage(f); }} /></label>{calibration && <><div className="replay-controls">{(['xMin','xMax','yMin','yMax'] as const).map(k => <label key={k}>{({xMin:'图片左边 X',xMax:'图片右边 X',yMin:'图片下边 Y',yMax:'图片上边 Y'} as Obj)[k]}<input type="number" value={calibration[k]} onChange={e => setCalibration({...calibration, [k]: Number(e.target.value)})} /></label>)}<label>{L('上下层 Z 分界（可选）','Z split (optional)',lang)}<input type="number" value={calibration.splitZ ?? ''} onChange={e => setCalibration({...calibration, splitZ: e.target.value === '' ? undefined : Number(e.target.value)})} /></label></div><button type="button" onClick={saveCalibration}>{L('保存本地校准','Save calibration',lang)}</button></>}{meta.limitations?.map((s: string) => <p className="muted" key={s}>{serverText(s)}</p>)}</details>
        </>}
      </>}
    </>}
  </section>;
}

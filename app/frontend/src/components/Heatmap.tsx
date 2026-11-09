import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {Lang} from '../i18n';
import {serverText} from '../explain/serverText';
import {L} from '../i18n';

type Side = 'both' | 'T' | 'CT';

function project(x: number, y: number, bounds: any) {
  return {x: (x - bounds.xMin) / (bounds.xMax - bounds.xMin), y: (bounds.yMax - y) / (bounds.yMax - bounds.yMin)};
}

function density(cells: any[], bins: number) {
  const grid = new Float32Array(bins * bins);
  // Radial Gaussian with a continuous zero at the support edge. A truncated
  // separable box kernel leaves visible square/rectangular seams at low alpha.
  const radius = 9;
  const sigma = 2.6;
  const edge = Math.exp(-(radius * radius) / (2 * sigma * sigma));
  const kernel: [number, number, number][] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const r2 = dx * dx + dy * dy;
      if (r2 > radius * radius) continue;
      kernel.push([dx, dy, Math.max(0, Math.exp(-r2 / (2 * sigma * sigma)) - edge)] as [number, number, number]);
    }
  }
  for (const c of cells) {
    const cx = Number(c.x), cy = Number(c.y);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
    const value = Number(c.value ?? c.count) || 0;
    if (value <= 0) continue;
    for (const [dx, dy, weight] of kernel) {
      const x = Math.round(cx) + dx, y = Math.round(cy) + dy;
      if (x >= 0 && x < bins && y >= 0 && y < bins) grid[y * bins + x] += value * weight;
    }
  }
  return grid;
}

function color(t: number): [number, number, number] {
  const stops = [
    [0, [26, 70, 180]], [0.25, [0, 180, 220]], [0.5, [250, 225, 20]], [0.75, [242, 110, 24]], [1, [210, 24, 24]],
  ] as const;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [a, ca] = stops[i - 1]; const [b, cb] = stops[i];
      const k = (t - a) / (b - a);
      return [0, 1, 2].map(channel => Math.round(ca[channel] + (cb[channel] - ca[channel]) * k)) as [number, number, number];
    }
  }
  return [210, 24, 24];
}

export default function Heatmap({jobId, playerId, side, lang, mapName, round, rounds, onRound}: {jobId: string; playerId: string; side: Side; lang: Lang; mapName?: string; round: string; rounds: {id: string; label: string}[]; onRound: (id: string) => void}) {
  const [layer, setLayer] = useState('fire');
  const [floor, setFloor] = useState('all');
  const [normalize, setNormalize] = useState(false);
  const [data, setData] = useState<any>(null);
  const [mapData, setMapData] = useState<any>({});
  const [error, setError] = useState('');
  const [inView, setInView] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => { fetch('/maps/map_data.json').then(r => r.ok ? r.json() : {}).then(setMapData).catch(() => {}); }, []);
  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    if (!('IntersectionObserver' in window)) { setInView(true); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setInView(true); }, {rootMargin: '120px'});
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const radar = mapName ? mapData[mapName] : null;
  const splitZ = radar?.verticalsections?.lower?.AltitudeMax;
  const hasFloors = typeof splitZ === 'number' && Number.isFinite(splitZ);
  const bounds = useMemo(() => radar ? {xMin: radar.pos_x, xMax: radar.pos_x + 1024 * radar.scale, yMin: radar.pos_y - 1024 * radar.scale, yMax: radar.pos_y} : null, [radar]);
  const z = hasFloors && floor === 'lower' ? {z_min: undefined, z_max: splitZ} : hasFloors && floor === 'upper' ? {z_min: splitZ, z_max: undefined} : {};

  useEffect(() => {
    if (!hasFloors && floor !== 'all') setFloor('all');
  }, [hasFloors, floor]);

  useEffect(() => {
    if (!inView || !playerId) return;
    const controller = new AbortController();
    const q = new URLSearchParams({player_id: playerId, layer, bins: '192', normalize: String(normalize)});
    if (side !== 'both') q.set('side', side === 'T' ? '2' : '3');
    if (round) q.set('round_id', round);
    if (z.z_min !== undefined) q.set('z_min', String(z.z_min));
    if (z.z_max !== undefined) q.set('z_max', String(z.z_max));
    if (bounds) {
      q.set('x_min', String(bounds.xMin)); q.set('x_max', String(bounds.xMax));
      q.set('y_min', String(bounds.yMin)); q.set('y_max', String(bounds.yMax));
    }
    setData(null);
    setError('');
    fetch('/api/jobs/' + encodeURIComponent(jobId) + '/spatial?' + q.toString(), {signal: controller.signal})
      .then(async r => { const d = await r.json(); if (!r.ok) throw Error(d.detail || (lang === 'zh' ? '空间数据读取失败' : 'Spatial data failed')); return d; })
      .then(d => { if (!controller.signal.aborted) setData(d); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [inView, jobId, playerId, side, layer, round, floor, normalize, bounds, lang, hasFloors, z.z_min, z.z_max]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 760;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr; canvas.height = size * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!data || data.status !== 'ready') return;
    const bins = Number(data?.bins) || 192;
    const grid = density(data.cells || [], bins);
    const positive = Array.from(grid).filter(v => v > 0).sort((a, b) => a - b);
    const p90 = positive.length ? positive[Math.min(positive.length - 1, Math.floor(positive.length * .90))] : 1;
    const scaleMax = Math.max(p90, .000001);
    const w = canvas.width, h = canvas.height;
    const out = ctx.createImageData(w, h);
    for (let py = 0; py < h; py++) {
      const gy = Math.min(bins - 1, Math.max(0, (py + .5) / h * bins - .5));
      const y0 = Math.floor(gy), y1 = Math.min(bins - 1, y0 + 1), fy = gy - y0;
      for (let px = 0; px < w; px++) {
        const gx = Math.min(bins - 1, Math.max(0, (px + .5) / w * bins - .5));
        const x0 = Math.floor(gx), x1 = Math.min(bins - 1, x0 + 1), fx = gx - x0;
        const v = (grid[y0*bins+x0] * (1-fx) + grid[y0*bins+x1] * fx) * (1-fy)
                + (grid[y1*bins+x0] * (1-fx) + grid[y1*bins+x1] * fx) * fy;
        const u = Math.min(1, Math.max(0, v / scaleMax));
        const [r,g,b] = color(Math.pow(u, .55));
        const a = Math.round(255 * Math.pow(u, .95));
        const o = (py*w + px) * 4;
        out.data[o] = r; out.data[o+1] = g; out.data[o+2] = b; out.data[o+3] = a;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, [data]);

  const total = data?.total ?? null;
  const roundCount = data?.round_count ?? null;
  return <div className="heatmap-block" ref={hostRef}>
    <div className="heatmap-toolbar">
      <label><span>{L('图层', 'Layer', lang)}</span><select value={layer} onChange={e => setLayer(e.target.value)}>
        <option value="fire">{L('射击', 'Shots', lang)}</option><option value="death">{L('死亡', 'Deaths', lang)}</option>
        <option value="utility">{L('投掷/爆开', 'Utility', lang)}</option><option value="throw">{L('投掷点', 'Throws', lang)}</option>
      </select></label>
      <label><span>{L('回合', 'Round', lang)}</span><select value={round} onChange={e => onRound(e.target.value)}><option value="">{L('全部', 'All', lang)}</option>{rounds.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
      <label><span>{L('楼层', 'Floor', lang)}{!hasFloors && <small className="heatmap-floor-unknown"> · {L('未知', 'unknown', lang)}</small>}</span><select value={floor} onChange={e => setFloor(e.target.value)}><option value="all">{L('全部', 'All', lang)}</option><option value="upper" disabled={!hasFloors}>{L('上层', 'Upper', lang)}</option><option value="lower" disabled={!hasFloors}>{L('下层', 'Lower', lang)}</option></select></label>
      <label className="heatmap-check"><input type="checkbox" checked={normalize} onChange={e => setNormalize(e.target.checked)} />{L('按百回合归一化', 'Per 100 rounds', lang)}</label>
      <span className="heatmap-count">{total === null ? L('读取中…', 'Loading…', lang) : `${total} ${L('个事件', 'events', lang)} · ${roundCount ?? '—'} ${L('回合', 'rounds', lang)}`}</span>
    </div>
    <div className="heatmap-canvas-wrap" style={mapName ? {backgroundImage: `url(/maps/${mapName}.png)`} : undefined}>
      <canvas ref={canvasRef} className="heatmap-canvas" aria-label={L('事件位置连续密度热力图', 'Continuous event-density heatmap', lang)} />
      {!inView && <div className="heatmap-placeholder">{L('滚动到此处后加载热力图…', 'Scroll here to load the heatmap…', lang)}</div>}
      {inView && !data && !error && <div className="heatmap-placeholder">{L('正在读取空间事件…', 'Loading spatial events…', lang)}</div>}
      {error && <div className="heatmap-placeholder error">{error}</div>}
      {data && data.status !== 'ready' && <div className="heatmap-placeholder">{serverText(data.reason) || L('没有可用空间快照', 'No spatial snapshot', lang)}</div>}
    </div>
    <div className="heatmap-foot">
      <span className="heatmap-legend"><i />{L('低密度', 'low', lang)}<b />{L('高密度', 'high', lang)}</span>
      <span>{L('高斯平滑把单个事件扩散到附近。颜色表示当前筛选内的相对密度，各筛选的颜色不可直接比较。底图版本可能与录像不同。', 'Gaussian smoothing spreads each event over nearby cells. Colours show relative density within the current selection. The radar version may differ from the demo.', lang)}</span>
      {data?.clipped ? <span>{L('超出底图范围', 'clipped', lang)}: {data.clipped}</span> : null}
    </div>
  </div>;
}

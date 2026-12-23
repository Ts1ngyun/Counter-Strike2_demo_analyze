import React, {useState} from 'react';

type Props = {
  start: number; end: number; tick: number; tickSeconds?: number;
  disabled: boolean; label: string; onSeek: (tick: number) => void;
};

export default function ReplayTimeline({start, end, tick, tickSeconds, disabled, label, onSeek}: Props) {
  const [fraction, setFraction] = useState<number | null>(null);
  const toTick = (position: number) => Math.round(start + position * (end - start));
  const progress = end > start ? (tick - start) / (end - start) : 0;
  const preview = fraction === null ? null : toTick(fraction);
  function trackPointer(e: React.PointerEvent<HTMLInputElement>) {
    if (disabled || !e.isPrimary) return;
    const {left, width, top, bottom} = e.currentTarget.getBoundingClientRect();
    // The native thumb travels between its two inscribed endpoint positions.
    const position = Math.max(0, Math.min(1, (e.clientX - left - 8) / Math.max(1, width - 16)));
    const inside = e.clientX >= left && e.clientX <= left + width && e.clientY >= top && e.clientY <= bottom;
    setFraction(inside && e.pointerType !== 'touch' ? position : null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(toTick(position));
  }
  return <div className="timeline-field" style={{'--played': progress * 100 + '%'} as React.CSSProperties}>
    <input className="replay-slider" type="range" min={start} max={end} step="1" value={tick}
      aria-label={label} disabled={disabled} onChange={e => onSeek(e.currentTarget.valueAsNumber)}
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        e.currentTarget.focus({preventScroll:true});
        e.currentTarget.setPointerCapture(e.pointerId);
        trackPointer(e);
      }}
      onPointerUp={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        trackPointer(e);
        e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerEnter={trackPointer} onPointerMove={trackPointer} onPointerLeave={() => setFraction(null)}
      onPointerCancel={() => setFraction(null)} onBlur={() => setFraction(null)} />
    {!disabled && preview !== null && fraction !== null && <div className="timeline-preview" aria-hidden="true"
      style={{'--position': 'calc(' + fraction * 100 + '% + ' + (8 - fraction * 16) + 'px)'} as React.CSSProperties}>
      <i/><span>Tick {preview}{!!tickSeconds && ' · ' + ((preview - start) * tickSeconds).toFixed(2) + ' s'}</span>
    </div>}
  </div>;
}

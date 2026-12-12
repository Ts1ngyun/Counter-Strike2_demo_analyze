import {useEffect, useRef, useState} from 'react';

// Turn the bundled radar into a stippled relief. This is a cover illustration,
// not a source of gameplay heights, collisions or player positions.
function plot(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const source = document.createElement('canvas');
  const size = 360;
  source.width = source.height = size;
  const sample = source.getContext('2d');
  const ctx = canvas.getContext('2d');
  if (!sample || !ctx) return false;
  sample.drawImage(image, 0, 0, size, size);
  const pixels = sample.getImageData(0, 0, size, size).data;
  const height = new Uint8Array(size * size);
  for (let i = 0; i < height.length; i++) {
    const light = pixels[i * 4 + 1];
    if (pixels[i * 4 + 3] > 130 && light > 35) height[i] = Math.min(80, Math.max(4, light - 58));
  }
  // A stable seed keeps the point distribution fixed as the workspace updates.
  let seed = 71;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighter';
  let drawn = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      const z = height[i];
      if (!z) continue;
      const edge = !height[i-1] || !height[i+1] || !height[i-size] || !height[i+size];
      const ridge = Math.abs(height[i+1] - z) > 12 || Math.abs(height[i+size] - z) > 12;
      const u = (x - 180) * 3.55 - (y - 180) * 1.85 + 781;
      const v = (x - 180) * .96 + (y - 180) * 2.07 + 470;
      const gold = pixels[i*4] > pixels[i*4+1] + 22 || pixels[i*4+1] > pixels[i*4+2] + 20;
      ctx.fillStyle = gold ? '#ffe747' : '#d0e1ff';
      const drop = edge ? 16 : ridge ? 5 : 0;
      for (let layer = 0; layer <= drop; layer++) {
        const alpha = layer === 0 ? (edge || ridge ? .8 : .16 + z/215) : .23;
        ctx.globalAlpha = alpha * (.45 + random() * .85);
        const diameter = (layer ? 1 : 1.6) + random() * 1.45;
        ctx.fillRect(u + random()*2, v - z*1.4 + layer*4 + random()*2, diameter, diameter);
      }
      drawn++;
    }
  }
  return drawn > 200;
}

export default function MapScan({map}: {map?:string | null}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const [ready,setReady] = useState(false);
  useEffect(()=>{
    setReady(false);
    const img = new Image();
    img.onload = () => {
      if (surface.current) setReady(plot(surface.current,img));
    };
    img.src = '/maps/'+encodeURIComponent(map || 'de_mirage')+'.png';
    return () => {img.onload = null;};
  },[map]);
  return <div className="map-scan" aria-hidden="true" data-ready={ready}>
    <div className="scan-dial"/>
    <canvas ref={surface} width={1560} height={920}/>
  </div>;
}

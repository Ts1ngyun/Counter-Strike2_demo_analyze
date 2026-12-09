import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
type Words = (zh: string, en: string) => string;
type Props = {
  demoKey: string;
  canvas: () => HTMLCanvasElement | null;
  lockOutput: (edge: number) => (() => void) | undefined;
  ready: (tick: number) => boolean;
  prepare: () => number | null;
  play: () => void;
  playing: boolean;
  disabled: boolean;
  name: string;
  t: Words;
};
type Take = { demoKey: string; url: string; file: string; bytes: number };
let latest: Take | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => latest;
function keep(demoKey: string, blob: Blob, file: string) {
  if (latest) URL.revokeObjectURL(latest.url);
  latest = { demoKey, url: URL.createObjectURL(blob), file, bytes: blob.size };
  listeners.forEach((fn) => fn());
}
export function Recording({
  demoKey,
  canvas,
  lockOutput,
  ready,
  prepare,
  play,
  playing,
  disabled,
  name,
  t,
}: Props) {
  const [edge, setEdge] = useState(0);
  const release = useRef<(() => void) | undefined>(undefined);
  function releaseSize() {
    release.current?.();
    release.current = undefined;
  }
  const active = useRef<MediaRecorder | null>(null);
  const [phase, setPhase] = useState<'idle' | 'seeking' | 'recording'>('idle');
  const [error, setError] = useState(false);
  const take = useSyncExternalStore(subscribe, snapshot);
  const wasPlaying = useRef(false),
    pending = useRef(0),
    mounted = useRef(false);
  const supported =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  const latestPlay = useRef(play);
  latestPlay.current = play;
  function stop() {
    pending.current++;
    const r = active.current;
    if (r?.state === 'recording') r.stop();
    else if (!r) {
      releaseSize();
      if (mounted.current) setPhase('idle');
    }
  }
  useEffect(() => {
    mounted.current = true;
    const visibility = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useEffect(() => {
    if (disabled || (active.current && wasPlaying.current && !playing)) stop();
    wasPlaying.current = playing;
  }, [playing, disabled]);
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = window.setTimeout(stop, 90000);
    return () => clearTimeout(timer);
  }, [phase]);

  async function start() {
    const surface = canvas();
    if (!surface || phase !== 'idle' || active.current) return;
    const first = prepare();
    if (first === null) return;
    const request = ++pending.current;
    setError(false);
    setPhase('seeking');
    let stream: MediaStream | undefined;
    try {
      release.current = lockOutput(edge);
      const deadline = performance.now() + 4000;
      // The previous preview can still be on the out-point after seeking.
      // Arm capture only after the stage has drawn the requested in-point.
      do {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (request !== pending.current || !mounted.current) return;
        if (performance.now() > deadline) throw Error('frame unavailable');
      } while (!ready(first));
      stream = surface.captureStream(30);
      const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4'].find((v) =>
        MediaRecorder.isTypeSupported(v),
      );
      const recorder = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        videoBitsPerSecond: 8000000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (mounted.current) setError(true);
        stop();
      };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        active.current = null;
        releaseSize();
        if (mounted.current) setPhase('idle');
        if (!chunks.length) {
          if (mounted.current) setError(true);
          return;
        }
        const type = recorder.mimeType || chunks[0].type;
        keep(
          demoKey,
          new Blob(chunks, { type }),
          name + '-' + first + (type.includes('mp4') ? '.mp4' : '.webm'),
        );
      };
      recorder.start(500);
      active.current = recorder;
      setPhase('recording');
      latestPlay.current();
    } catch {
      releaseSize();
      stream?.getTracks().forEach((track) => track.stop());
      if (mounted.current) {
        setError(true);
        setPhase('idle');
      }
    }
  }
  return (
    <section className="studio-section">
      <h3>{t('集锦录制', 'Clip capture')}</h3>
      <label>
        {t('录制分辨率', 'Capture resolution')}
        <select
          value={edge}
          disabled={phase !== 'idle'}
          onChange={(e) => setEdge(Number(e.target.value))}
        >
          <option value="0">{t('当前画布', 'Current canvas')}</option>
          <option value="720">{t('短边 720', '720 short edge')}</option>
          <option value="1080">{t('短边 1080', '1080 short edge')}</option>
        </select>
      </label>
      <p>
        {t(
          '以当前画幅和播放速度录制三维画布。仅录场景，无音轨和网页 HUD。最长 90 秒，暂停时结束。',
          'Records the 3D canvas at the chosen aspect and playback speed. Scene only, without audio or HTML overlays. Up to 90 seconds. Pausing ends the take.',
        )}
      </p>
      <button
        type="button"
        disabled={phase === 'idle' && (disabled || !supported)}
        onClick={phase === 'idle' ? start : stop}
      >
        {phase === 'seeking'
          ? t('取消定位', 'Cancel seek')
          : phase === 'recording'
            ? t('停止录制', 'Stop recording')
            : t('录制并播放', 'Record and play')}
      </button>
      {take?.demoKey === demoKey && (
        <>
          <a download={take.file} href={take.url}>
            {t('下载视频', 'Download take')}
          </a>
          <small>
            {take.file} · {(take.bytes / 1048576).toFixed(2)} MB
          </small>
        </>
      )}
      <small>
        {t(
          '本页保留最近一次录制，请在下次录制或刷新前下载。',
          'Download the latest take before capturing another or refreshing the page.',
        )}
      </small>
      {!supported && (
        <p>{t('浏览器不支持画布录制。', 'Canvas recording is unavailable in this browser.')}</p>
      )}
      {error && (
        <p role="alert">
          {t('录制异常，请重试或使用系统录屏。', 'Capture failed. Retry or use system recording.')}
        </p>
      )}
    </section>
  );
}

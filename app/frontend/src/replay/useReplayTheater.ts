import {useEffect, useRef, useState} from 'react';

export function useReplayTheater() {
  const host = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const changed = () => setActive(document.fullscreenElement === host.current && !!host.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  async function toggle() {
    if (!host.current) return;
    try {
      setFailed(false);
      if (document.fullscreenElement === host.current) await document.exitFullscreen();
      else await host.current.requestFullscreen();
    } catch { setFailed(true); }
  }
  return {host, active, failed, toggle};
}

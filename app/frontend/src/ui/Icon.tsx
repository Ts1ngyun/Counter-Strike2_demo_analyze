import React from 'react';

export type IconName =
  | 'spark' | 'grid' | 'pulse' | 'play' | 'archive' | 'stack' | 'sliders'
  | 'sun' | 'moon' | 'monitor' | 'check' | 'x' | 'upload' | 'chevron'
  | 'target' | 'clock' | 'eye' | 'download' | 'refresh' | 'trash' | 'search'
  | 'arrow-right' | 'arrow-left' | 'info' | 'warning' | 'users' | 'map' | 'glass'
  | 'list' | 'filter' | 'plus' | 'minus' | 'file' | 'external' | 'stamp' | 'settings';

const paths: Record<IconName, React.ReactNode> = {
  settings: <><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3.2"/></>,
  stamp: <><path d="M5 19.5h14"/><path d="M7 15.5h10v-1.2c0-1.4-.8-2.6-2-3.2l-.7-.4.4-3.1a2.7 2.7 0 0 0-2.7-3 2.7 2.7 0 0 0-2.7 3l.4 3.1-.7.4a3.6 3.6 0 0 0-2 3.2z"/><path d="M8.4 9.6h7.2"/></>,
  spark: <><path d="M12 3v3.2M12 17.8V21M3 12h3.2M17.8 12H21"/><path d="M6.2 6.2l2.2 2.2M15.6 15.6l2.2 2.2M17.8 6.2l-2.2 2.2M8.4 15.6l-2.2 2.2"/><circle cx="12" cy="12" r="2.6"/></>,
  grid: <><rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/></>,
  pulse: <><path d="M2.5 12h4.2l2.1-5.6 4 11.2 2.2-5.6h6.5"/></>,
  play: <><circle cx="12" cy="12" r="8.4"/><path d="M10.2 8.4l5.4 3.6-5.4 3.6z"/></>,
  archive: <><path d="M3.5 7.5h17v12h-17z"/><path d="M3.5 7.5V5A1.5 1.5 0 0 1 5 3.5h9.5L18.5 7.5"/><path d="M9.5 12h5"/></>,
  stack: <><path d="M3.5 8.2L12 4l8.5 4.2L12 12.4z"/><path d="M3.5 12.2L12 16.4l8.5-4.2M3.5 16.2L12 20.4l8.5-4.2"/></>,
  sliders: <><path d="M3.5 7h8.2M16.4 7h4.1M3.5 17h4.1M12.4 17h8.1"/><circle cx="14.2" cy="7" r="2.2"/><circle cx="9.8" cy="17" r="2.2"/></>,
  sun: <><circle cx="12" cy="12" r="3.8"/><path d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5"/></>,
  moon: <><path d="M19.6 14.8A8.1 8.1 0 0 1 9.2 4.4a8.4 8.4 0 1 0 10.4 10.4z"/></>,
  monitor: <><rect x="2.8" y="4.2" width="18.4" height="12.2"/><path d="M8.5 20.2h7M12 16.4v3.8"/></>,
  check: <path d="M4.2 12.6l4.9 4.8L19.8 6.6"/>,
  x: <path d="M5.8 5.8l12.4 12.4M18.2 5.8L5.8 18.2"/>,
  upload: <><path d="M12 16.2V3.8M7.2 8.6L12 3.8l4.8 4.8"/><path d="M3.8 15.2v3.4A1.6 1.6 0 0 0 5.4 20.2h13.2a1.6 1.6 0 0 0 1.6-1.6v-3.4"/></>,
  chevron: <path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>,
  target: <><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.9"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4"/></>,
  clock: <><circle cx="12" cy="12" r="8.4"/><path d="M12 7.3V12l3.1 2"/></>,
  eye: <><path d="M2.6 12S6 6.4 12 6.4 21.4 12 21.4 12 18 17.6 12 17.6 2.6 12 2.6 12z"/><circle cx="12" cy="12" r="2.7"/></>,
  download: <><path d="M12 3.8v12.4M7.2 11.4L12 16.2l4.8-4.8"/><path d="M3.8 17.2v1.4A1.6 1.6 0 0 0 5.4 20.2h13.2a1.6 1.6 0 0 0 1.6-1.6v-1.4"/></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4.2v4.3h-4.3"/></>,
  trash: <><path d="M3.8 7h16.4M9.4 7V4.4h5.2V7M6.4 7l.9 12.4h9.4L17.6 7"/><path d="M10.3 10.5v5.2M13.7 10.5v5.2"/></>,
  search: <><circle cx="10.7" cy="10.7" r="6.4"/><path d="M15.4 15.4L20.5 20.5"/></>,
  'arrow-right': <path d="M3.5 12h16M13.6 5.9L19.7 12l-6.1 6.1"/>,
  'arrow-left': <path d="M20.5 12h-16M10.4 5.9L4.3 12l6.1 6.1"/>,
  info: <><circle cx="12" cy="12" r="8.5"/><path d="M12 10.6v6.1M12 7.4v.2"/></>,
  warning: <><path d="M12 3.4L21 19.6H3z"/><path d="M12 8.8v4.7M12 16.3v.2"/></>,
  users: <><circle cx="9" cy="8.2" r="3.4"/><path d="M2.8 20c.5-3.4 3-5.5 6.2-5.5s5.7 2.1 6.2 5.5"/><path d="M16.3 5.2a3 3 0 0 1 0 5.8M17.8 14.1c2.2.6 3.6 2.4 4 5.1"/></>,
  map: <><path d="M3 6.1l6-2.3 6 2.3 6-2.3v11.9l-6 2.3-6-2.3-6 2.3z"/><path d="M9 3.8v11.9M15 6.1v11.9"/></>,
  glass: <><path d="M7 3.4h10l-1 7.1a4 4 0 0 1-8 0z"/><path d="M12 14.5v6M8.4 20.5h7.2"/></>,
  list: <><path d="M3.8 6.5h16.4M3.8 12h16.4M3.8 17.5h16.4"/></>,
  filter: <><path d="M3.5 5.2h17L14 12.3v6.1l-4 2.2v-8.3z"/></>,
  plus: <path d="M12 4v16M4 12h16"/>,
  minus: <path d="M4 12h16"/>,
  file: <><path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14.2 3.7V8h4.4M9 12.4h6M9 16h4.4"/></>,
  external: <><path d="M13.5 4.5H20v6.5M20 4.5l-8.4 8.4"/><path d="M17 14.2v4.6a1.6 1.6 0 0 1-1.6 1.6H5.1a1.6 1.6 0 0 1-1.6-1.6V8.5a1.6 1.6 0 0 1 1.6-1.6h4.6"/></>,
};

export default function Icon({name, size = 18, className}: {name: IconName; size?: number; className?: string}) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false">
      {paths[name] || paths.info}
    </svg>
  );
}

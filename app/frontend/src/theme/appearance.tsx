import {useEffect, useLayoutEffect, useMemo, useState} from 'react';

export type ThemeStyle = 'signal' | 'daylight' | 'midnight' | 'sepia' | 'frost';
export type Density = 'comfortable' | 'compact';
export type MotionMode = 'system' | 'reduce';

export type Preferences = {
  layout: 'continuous' | 'modular';
  themeStyle: ThemeStyle;
  motion: MotionMode;
  density: Density;
  fullCoverage: boolean;
  sampleDetails: boolean;
  methodNotes: boolean;
  qualityLabels: boolean;
  technicalDetails: boolean;
  moduleStatus: boolean;
};

export const THEMES: {id: ThemeStyle; nameKey: string; hintKey: string; light: string; dark: string}[] = [
  {id: 'signal', nameKey: 'settings.theme.signal', hintKey: 'settings.theme.signalHint', light: '#ffffff', dark: '#111111'},
  {id: 'daylight', nameKey: 'settings.theme.daylight', hintKey: 'settings.theme.daylightHint', light: '#f5f5f7', dark: '#0066cc'},
  {id: 'midnight', nameKey: 'settings.theme.midnight', hintKey: 'settings.theme.midnightHint', light: '#f4f5f1', dark: '#08090a'},
  {id: 'sepia', nameKey: 'settings.theme.sepia', hintKey: 'settings.theme.sepiaHint', light: '#e7e3d8', dark: '#171610'},
  {id: 'frost', nameKey: 'settings.theme.frost', hintKey: 'settings.theme.frostHint', light: '#f5f9ff', dark: '#07111e'},
];

export const defaults: Preferences = {
  layout: 'continuous',
  themeStyle: 'signal',
  motion: 'system',
  density: 'comfortable',
  fullCoverage: false,
  sampleDetails: false,
  methodNotes: false,
  qualityLabels: false,
  technicalDetails: false,
  moduleStatus: false,
};

const storageKey = 'demo-lab.appearance.v3';
const legacyV2 = 'demo-lab.appearance.v2';
const legacyV1 = 'demo-lab.appearance.v1';

function cleanPreferences(source: any, fallbackTheme: ThemeStyle): Preferences {
  const clean: Preferences = {...defaults, themeStyle: fallbackTheme};
  for (const key of ['fullCoverage', 'sampleDetails', 'methodNotes', 'qualityLabels', 'technicalDetails', 'moduleStatus'] as const) {
    if (typeof source?.[key] === 'boolean') clean[key] = source[key];
  }
  if (source?.layout === 'modular') clean.layout = 'modular';
  if (['comfortable', 'compact'].includes(source?.density)) clean.density = source.density;
  if (['system', 'reduce'].includes(source?.motion)) clean.motion = source.motion;
  if (['signal', 'daylight', 'midnight', 'sepia', 'frost'].includes(source?.themeStyle)) clean.themeStyle = source.themeStyle;
  return clean;
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

function migrateV2(source: any): ThemeStyle {
  if (!source) return 'signal';
  if (source.theme === 'dark') return 'midnight';
  if (source.palette === 'blue') return 'frost';
  // Old dark/system-dark preferences must stay dark. Old light/paper preferences
  // stay warm paper; only a brand-new install gets signal.
  if (source.theme === 'system' && systemDark()) return 'midnight';
  return 'sepia';
}

export function initialPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved) {
      const clean = cleanPreferences(saved, 'signal');
      const query = new URLSearchParams(window.location.search);
      const forced = query.get('theme');
      if (forced === 'daylight' || forced === 'signal' || forced === 'midnight' || forced === 'sepia' || forced === 'frost') clean.themeStyle = forced;
      if (query.get('motion') === 'reduce') clean.motion = 'reduce';
      if (query.get('density') === 'compact') clean.density = 'compact';
      return clean;
    }
    const v2 = JSON.parse(localStorage.getItem(legacyV2) || 'null');
    if (v2) return cleanPreferences(v2, migrateV2(v2));
    const v1 = JSON.parse(localStorage.getItem(legacyV1) || 'null');
    if (v1) {
      const oldDark = v1.theme === 'dark' || (v1.theme === 'system' && systemDark());
      return cleanPreferences(v1, oldDark ? 'midnight' : 'sepia');
    }
  } catch {
    /* Browser storage can be disabled. */
  }
  return {...defaults};
}

export type AppearanceState = {
  prefs: Preferences;
  setPrefs: (next: Preferences) => void;
  preview: Preferences | null;
  setPreview: (next: Preferences | null) => void;
  resolvedTheme: 'light' | 'dark';
  reducedMotion: boolean;
};

export function useAppearance(): AppearanceState {
  const [prefs, setPrefs] = useState<Preferences>(initialPreferences);
  const [preview, setPreview] = useState<Preferences | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [reducedMotion, setReducedMotion] = useState(false);
  const applied = preview || prefs;

  useLayoutEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      const motion = applied.motion === 'reduce' || reduce.matches;
      const html = document.documentElement;
      html.dataset.theme = applied.themeStyle;
      html.dataset.themeStyle = applied.themeStyle;
      html.dataset.density = applied.density;
      html.dataset.motion = motion ? 'reduce' : 'full';
      setResolvedTheme(applied.themeStyle === 'midnight' ? 'dark' : 'light');
      setReducedMotion(motion);
    };
    apply();
    reduce.addEventListener('change', apply);
    return () => reduce.removeEventListener('change', apply);
  }, [applied]);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch {}
  }, [prefs]);

  const setPrefsStable = useMemo(() => (next: Preferences) => setPrefs(next), []);
  return {prefs, setPrefs: setPrefsStable, preview, setPreview, resolvedTheme, reducedMotion};
}

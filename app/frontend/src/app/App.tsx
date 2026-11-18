import {StoryChapter, StoryNav, correspondingModule, scrollToStory, useOnScreen} from '../story/StoryLayout';
import {StoryOpening, RoundLedger, MethodIndex, RecordLabel, ReviewNotes, StoryEnd} from '../story/StoryContent';
import {useBackgroundLayer} from '../theme/Background';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ParamsDialog, SettingsDialog, WorkspaceNav, TopBar, type Tab} from './chrome';
import {useAppearance} from '../theme/appearance';
import {api, ApiError} from './api';
import {Badge, Callout, EmptyState, Spinner} from '../ui/primitives';
import Icon from '../ui/Icon';
import Overview from '../views/Overview';
import BatchImport from './BatchImport';
import type {Launch} from '../entrance/Entrance';
import {useI18n} from '../i18n';
import type {Job, Obj, Result} from './format';
import {tr} from '../i18n';
import '../styles/app.css';

type ScopeMode = 'match' | 'round';
type ReplayFocus = {tick: number; round_id?: string; player_id?: string; module?: string; evidence?: string; nonce: number; jobId: string};

const MemoAnalysis = React.memo(React.lazy(() => import('../views/Analysis')));
const MemoProfiles = React.memo(React.lazy(() => import('../Profiles')));
const Jobs = React.lazy(() => import('../views/Jobs'));
const Replay = React.lazy(() => import('../Replay').then(m => ({default:m.Replay})));

function query(name: string): string {
  try { return new URLSearchParams(window.location.search).get(name) || ''; } catch { return ''; }
}
function mapSection(value: string): string {
  const map: Record<string, string> = {basic_stats: 'overview', combat_review: 'overview', head_line: 'aim', stop_shooting: 'stop', recoil_control: 'spray', utility_analysis: 'flash', fun_stats: 'overview', player_ability: 'abilities'};
  return map[value] || value || 'overview';
}
function mapInitialTab(value: string): Tab {
  if (value === 'maps') return 'replay';
  if (value === 'match') return 'analysis';
  if (value === 'profile') return 'profiles';
  if (value === '2d' || value === 'replay') return 'replay';
  if (value === 'analysis' || value === 'profiles' || value === 'jobs' || value === 'overview') return value;
  return 'overview';
}

export default function App({onShowEntrance, launch, onLaunchHandled, homeOpen}:{onShowEntrance:()=>void; launch?:Launch; onLaunchHandled:()=>void; homeOpen:boolean}) {
  useBackgroundLayer();
  const appearance = useAppearance();
  const {prefs} = appearance;
  const continuous = prefs.layout === 'continuous';
  const replayVisible = useOnScreen('story-replay', continuous);
  const {t, lang} = useI18n();
  const [tab, setTabState] = useState<Tab>(() => mapInitialTab(query('view')));
  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    if (continuous) scrollToStory(next);
    if (next === 'replay') {
      try {
        const u = new URLSearchParams(window.location.search);
        if (u.get('view') === 'maps') u.set('panel', u.get('panel') || 'spatial');
      } catch {}
    }
  }, [continuous]);
  const [modules, setModules] = useState<Obj[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [matches, setMatches] = useState<Job[]>([]);
  const [jobsLoaded, setJobsLoaded] = useState(false);
  const [autoPicked, setAutoPicked] = useState(false);
  const [active, setActive] = useState(() => query('job'));
  const [loadedResult, setResult] = useState<Result | null>(null);
  const result = loadedResult?.job_id === active ? loadedResult : null;
  const [resultLoading, setResultLoading] = useState(false);
  const [section, setSection] = useState(() => mapSection(query('section') || query('module') || 'overview'));
  const [panel, setPanel] = useState(() => query('panel') || (query('view') === 'maps' ? 'spatial' : ''));
  const [player, setPlayer] = useState(() => query('player'));
  const [round, setRound] = useState(() => query('round'));
  const [scopeMode, setScopeMode] = useState<ScopeMode>(() => query('scope') === 'round' ? 'round' : 'match');
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [params, setParams] = useState<Obj>({});
  const [steamIds, setSteamIds] = useState('');
  const [showParams, setShowParams] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [replayFocus, setReplayFocus] = useState<ReplayFocus | undefined>(() => {
    const rawTick = query('tick');
    if (!rawTick) return undefined;
    const value = Number(rawTick);
    if (!Number.isFinite(value)) return undefined;
    return {tick: value, round_id: query('round') || undefined, player_id: query('player') || undefined, module: query('module') || undefined, evidence: query('evidence') || undefined, nonce: 0, jobId: query('job')};
  });
  const replayNonce = useRef(0);
  const [mapFilter, setMapFilter] = useState('');
  const [chosenJobs, setChosenJobs] = useState<string[]>([]);
  const [aggregate, setAggregate] = useState<Obj | null>(null);

  const [importFiles, setImportFiles] = useState<File[]>();
  useEffect(() => {
    if (!launch) return;
    setTab(launch.view);
    if (launch.job) {
      const resume = new URLSearchParams(launch.resumeQuery);
      const player = resume.get('player') || '';
      const round = resume.get('round') || '';
      setMapFilter(''); setActive(launch.job); setPlayer(player); setRound(round);
      setSection(mapSection(resume.get('section') || 'overview'));
      setScopeMode(resume.get('scope') === 'round' ? 'round' : 'match');
      setPanel(['spatial','3d'].includes(resume.get('panel') || '') ? resume.get('panel')! : '2d');
      const tick = Number(resume.get('tick'));
      setReplayFocus(launch.view === 'replay' && resume.has('tick') && Number.isFinite(tick)
        ? {tick, round_id:round || undefined, player_id:player || undefined, jobId:launch.job, nonce:++replayNonce.current}
        : undefined);
    }
    if (launch.files) setImportFiles(launch.files);
    onLaunchHandled();
    document.getElementById('main')?.focus({preventScroll:true});
  }, [launch, onLaunchHandled, setTab]);

  const [libraryVisit, setLibraryVisit] = useState(0);
  useEffect(() => {
    if (launch?.view === 'overview') setLibraryVisit(v=>v+1);
  }, [launch]);
  const rememberReview = useCallback(() => {
    if (!result || (tab !== 'analysis' && tab !== 'replay')) return;
    const route = new URLSearchParams(location.search);
    const query = route.get('view') === tab && route.get('job') === active ? route.toString() : '';
    try { localStorage.setItem('demo-lab.last-review', JSON.stringify({hash:result.demo.demo_hash, job:active, view:tab, query})); } catch {}
  }, [result,active,tab]);
  useEffect(() => {
    rememberReview();
    window.addEventListener('pagehide', rememberReview);
    return () => { window.removeEventListener('pagehide', rememberReview); rememberReview(); };
  }, [rememberReview]);
  const showHome = () => { rememberReview(); onShowEntrance(); };
  const refreshInventory = useRef<() => void>(() => {});
  const homeRef = useRef(homeOpen);
  homeRef.current = homeOpen;
  const jobRef = useRef<Job | undefined>(undefined);
  const job = useMemo(() => {
    const next = jobs.find(item => item.id === active);
    const previous = jobRef.current;
    if (previous && next && previous.id === next.id && previous.status === next.status && previous.stage === next.stage && previous.updated === next.updated && previous.error === next.error && previous.detail === next.detail && previous.map_name === next.map_name) return previous;
    jobRef.current = next;
    return next;
  }, [jobs, active]);
  const terminal = Boolean(job && ['partial', 'succeeded'].includes(job.status));
  const running = Boolean(job && ['queued', 'running'].includes(job.status));
  const mapNames = Array.from(new Set<string>(jobs.map(item => item.map_name).filter((name): name is string => Boolean(name))));
  const libraryJobs = mapFilter ? matches.filter(item => item.map_name === mapFilter) : matches;
  const visibleJobs = tab === 'jobs' ? (mapFilter ? jobs.filter(item => item.map_name === mapFilter) : jobs) : libraryJobs;

  useEffect(() => {
    const closeMenus = (event: PointerEvent) => {
      document.querySelectorAll<HTMLDetailsElement>('details.match-menu[open], details.metric-detail[open]').forEach(menu => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const closeOnViewportChange = () => {
      document.querySelectorAll<HTMLDetailsElement>('details.match-menu[open], details.metric-detail[open]').forEach(menu => { menu.open = false; });
    };
    document.addEventListener('pointerdown', closeMenus);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('orientationchange', closeOnViewportChange);
    window.addEventListener('scroll', closeOnViewportChange, {passive: true});
    return () => {
      document.removeEventListener('pointerdown', closeMenus);
      window.removeEventListener('resize', closeOnViewportChange);
      window.removeEventListener('orientationchange', closeOnViewportChange);
      window.removeEventListener('scroll', closeOnViewportChange);
    };
  }, []);

  useEffect(() => {
    const titles: Record<Tab, string> = {overview: t('nav.matches'), analysis: t('nav.analysis'), profiles: t('nav.profiles'), replay: t('nav.replay'), jobs: t('nav.jobs')};
    document.title = 'CS2 Demo Lab · ' + titles[tab];
  }, [tab, t]);

  useEffect(() => {
    if (!continuous) window.scrollTo({top: 0, left: 0, behavior: 'instant'});
  }, [tab, continuous]);
  const initialDestination = useRef(query('view') ? mapInitialTab(query('view')) : '');
  useEffect(() => {
    if (continuous && initialDestination.current) {
      const detail = initialDestination.current === 'analysis' && section !== 'overview' ? 'section-'+section : undefined;
      scrollToStory(initialDestination.current, detail);
    }
    initialDestination.current = '';
  }, [continuous]);

  function catchError(input: any) {
    if (input instanceof ApiError) setError(input.message);
    else setError(input?.message || String(input));
  }

  useEffect(() => {
    let cancelled = false;
    api('/modules').then(list => {
      if (cancelled) return;
      setModules(list);
      setSelectedModules(previous => previous.length ? previous : list.filter((item: Obj) => item.enabled).map((item: Obj) => item.id));
      setParams(previous => Object.keys(previous).length ? previous : Object.fromEntries(list.map((item: Obj) => [item.id, item.defaults])));
    }).catch(catchError);

    const signature = (list: Job[]) => list.map(item => [item.id, item.status, item.stage, item.updated, item.error, item.map_name].join('|')).join('~');
    let lastSignature = '';
    let lastMatchSignature = '';
    let polling = false;
    let requested = false;
    let interval = 3000;
    let timer: number;
    const controller = new AbortController();
    const load = () => {
      clearTimeout(timer);
      if (document.hidden || homeRef.current) return;
      if (polling) { requested = true; return; }
      polling = true;
      Promise.all([api('/jobs',{signal:controller.signal}), api('/matches',{signal:controller.signal})]).then(([list, matchList]) => {
        if (cancelled) return;
        const nextMatchSignature = signature(matchList) + matchList.map((item: Job) => item.analysis_count).join(',');
        if (nextMatchSignature !== lastMatchSignature) { lastMatchSignature = nextMatchSignature; setMatches(matchList); }
        const nextSignature = signature(list);
        if (nextSignature !== lastSignature) { lastSignature = nextSignature; setJobs(list); }
        interval = list.some((j:Job) => j.status === 'queued' || j.status === 'running') ? 3000 : 15000;
        setJobsLoaded(true);
      }).catch(input => { if (!cancelled) catchError(input); }).finally(() => {
        polling = false;
        if (!cancelled && !document.hidden && !homeRef.current) timer = window.setTimeout(load, requested ? 0 : interval);
        requested = false;
      });
    };
    refreshInventory.current = load;
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true; controller.abort(); clearTimeout(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  useEffect(() => { if (!homeOpen) refreshInventory.current(); }, [homeOpen]);

  useEffect(() => {
    if (autoPicked || !jobsLoaded) return;
    if (active) { setAutoPicked(true); return; }
    const candidate = jobs.find(item => ['partial', 'succeeded'].includes(item.status));
    if (candidate) { setAutoPicked(true); setActive(candidate.id); }
  }, [autoPicked, jobsLoaded, jobs, active]);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setResultLoading(false);
    if (!active || !terminal) return;
    setResultLoading(true);
    const controller = new AbortController();
    api('/jobs/' + active + '/result', {signal: controller.signal}).then(data => {
      if (cancelled) return;
      setResult(data);
      setParams(previous => ({...previous, ...(data.config?.parameters || {})}));
      const configured = data.config?.modules || [];
      const missing = modules.filter(item => item.enabled && !data.modules?.[item.id]).map(item => item.id);
      setSelectedModules(Array.from(new Set<string>([...configured, ...missing])));
      setResultLoading(false);
    }).catch(input => {
      if (cancelled || input?.name === 'AbortError') return;
      setResultLoading(false);
      catchError(input);
    });
    return () => { cancelled = true; controller.abort(); };
  }, [active, terminal, modules]);

  useEffect(() => {
    if (!result) return;
    if (player && !result.players.some(person => person.player_id === player)) setPlayer('');
    if (round && !result.rounds.some(item => item.round_id === round)) setRound('');
  }, [result, player, round]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 6500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    // The mounted replay owns its live round, player and tick in the URL.
    if (tab === 'replay' && result?.job_id === active) return;
    const parameters = new URLSearchParams(window.location.search);
    for (const key of ['job', 'view', 'module', 'section', 'panel', 'player', 'round', 'scope', 'tick', 'evidence']) parameters.delete(key);
    if (active) parameters.set('job', active);
    if (tab !== 'overview') parameters.set('view', tab);
    if (tab === 'analysis') {
      if (section && section !== 'overview') parameters.set('section', section);
      if (player) parameters.set('player', player);
      if (round) parameters.set('round', round);
      if (scopeMode === 'round') parameters.set('scope', 'round');
    }
    if (tab === 'replay') {
      if (panel && panel !== '2d') parameters.set('panel', panel);
      if (replayFocus?.jobId === active) {
        parameters.set('tick', String(replayFocus.tick));
        if (replayFocus.round_id) parameters.set('round', replayFocus.round_id);
        if (replayFocus.player_id) parameters.set('player', replayFocus.player_id);
        if (replayFocus.module) parameters.set('module', replayFocus.module);
        if (replayFocus.evidence) parameters.set('evidence', replayFocus.evidence);
      }
    }
    const search = parameters.toString();
    window.history.replaceState(null, '', window.location.pathname + (search ? '?' + search : ''));
  }, [active, tab, section, panel, player, round, scopeMode, replayFocus, result?.job_id]);

  function config() {
    return {
      modules: selectedModules,
      parameters: params,
      players: steamIds.split(/[\s,，]+/).filter(Boolean),
    };
  }

  function changeMap(value: string) {
    setMapFilter(value);
    const candidates = value ? jobs.filter(item => item.map_name === value) : jobs;
    if (active && !candidates.some(item => item.id === active)) {
      const next = candidates.find(item => ['partial', 'succeeded'].includes(item.status));
      setActive(next?.id || '');
    }
  }

  const cancelJob = useCallback(async (id = active) => {
    try {
      await api('/jobs/' + id + '/cancel', {method: 'POST'});
      setNotice(tr('已请求取消任务。已完成的模块结果可能仍会保留。', 'Cancel requested. Results from finished modules may remain.'));
      refreshInventory.current();
    } catch (input) { catchError(input); }
  }, [active]);

  const retryJob = useCallback(async (id = active, changed = false) => {
    try {
      const created = await api('/jobs/' + id + '/retry', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: changed ? JSON.stringify(config()) : 'null',
      });
      setActive(created.id);
      setShowParams(false);
      setScopeMode('match');
      setNotice(tr('已创建重算任务；满足版本与字段条件的事实与模块缓存会复用。', 'Re-analysis created; matching fact and module caches will be reused.'));
      refreshInventory.current();
      setTab('analysis');
    } catch (input) { catchError(input); }
  }, [active, selectedModules, params, steamIds, setTab]);

  function toggleModule(id: string, enabled: boolean) {
    setSelectedModules(previous => enabled ? Array.from(new Set([...previous, id])) : previous.filter(item => item !== id));
  }

  const openAnalysis = useCallback((options?: {player?: string; round?: string; scope?: ScopeMode; section?: string; module?: string}) => {
    if (options?.section) setSection(options.section);
    else if (options?.module) setSection(mapSection(options.module));
    else if (options?.round) setSection('overview');
    if (options?.player) setPlayer(options.player);
    if (options?.round) {
      setRound(options.round);
      setScopeMode(options.scope || 'round');
    } else if (options?.scope) {
      setScopeMode(options.scope);
    }
    setTab('analysis');
    if (continuous && (options?.section || options?.module)) scrollToStory('analysis','section-'+mapSection(options.section || options.module || 'overview'));
    if (!continuous) window.scrollTo({top: 0, behavior: 'auto'});
  }, [setTab, continuous]);

  const selectSection = useCallback((id: string) => {
    setSection(id);
  }, []);

  const openReplay = useCallback((focus: {tick: number; round_id?: string; player_id?: string; module?: string; evidence?: string}, jobId = active) => {
    if (jobId !== active) setActive(jobId);
    setReplayFocus({...focus, jobId, nonce: ++replayNonce.current});
    if (focus.player_id) setPlayer(focus.player_id);
    setPanel('2d');
    setTab('replay');
  }, [active, setTab]);

  const openConfig = useCallback(() => setShowParams(true), []);

  const onRerun = useCallback(() => { void retryJob(active, true); }, [retryJob, active]);
  const onCreated = useCallback((id: string) => { setMapFilter(''); setActive(id); refreshInventory.current(); }, []);
  const openJobFromProfile = useCallback((id: string, playerId: string) => { setMapFilter(''); setActive(id); if (playerId) setPlayer(playerId); setTab('analysis'); }, [setTab]);
  const openReplayFromProfile = useCallback((jobId: string, focus: {tick: number; round_id?: string; player_id?: string}) => openReplay(focus, jobId), [openReplay]);

  const topbarActions = (
    <>
      {mapNames.length > 1 && (
        <label className="field map-control">
          <span className="field-label">{t('common.map')}</span>
          <select value={mapFilter} onChange={event => changeMap(event.target.value)} aria-label={t('common.map')}>
            <option value="">{t('common.all')}</option>
            {mapNames.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
      <details className="match-menu" onKeyDown={event => {
        const root = event.currentTarget as HTMLDetailsElement;
        const items = Array.from(root.querySelectorAll<HTMLButtonElement>('.match-menu-list button'));
        if (event.key === 'Escape') { root.open = false; root.querySelector<HTMLElement>('summary')?.focus(); event.preventDefault(); return; }
        if (!root.open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { root.open = true; requestAnimationFrame(() => items[0]?.focus()); event.preventDefault(); return; }
        if (!root.open || !items.length) return;
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'ArrowDown') { event.preventDefault(); items[Math.min(items.length - 1, index < 0 ? 0 : index + 1)].focus(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); items[Math.max(0, index < 0 ? 0 : index - 1)].focus(); }
        else if (event.key === 'Home') { event.preventDefault(); items[0].focus(); }
        else if (event.key === 'End') { event.preventDefault(); items[items.length - 1].focus(); }
      }}>
        <summary aria-label={lang === 'zh' ? '选择比赛任务' : 'Choose match'} aria-haspopup="menu" title={job?.filename || undefined}>{job?.filename || (lang === 'zh' ? '选择比赛' : 'Choose match')}</summary>
        <div className="match-menu-list" role="menu">
          <button type="button" role="menuitem" className={!active ? 'active' : ''} onClick={event => { setActive(''); const root = event.currentTarget.closest('details') as HTMLDetailsElement; root.open = false; root.querySelector<HTMLElement>('summary')?.focus(); }}>{lang === 'zh' ? '选择比赛' : 'Choose match'}</button>
          {[...(job && !visibleJobs.some(item => item.id === job.id) ? [job] : []), ...visibleJobs].sort((a, b) => (b.created || 0) - (a.created || 0)).map(item => (
            <button type="button" role="menuitem" key={item.id} className={item.id === active ? 'active' : ''} onClick={event => { setActive(item.id); const root = event.currentTarget.closest('details') as HTMLDetailsElement; root.open = false; root.querySelector<HTMLElement>('summary')?.focus(); }}>
              <b>{item.filename}</b><small>{item.map_name || (lang === 'zh' ? '地图未知' : 'map unknown')} · {t('status.' + item.status)}</small>
            </button>
          ))}
        </div>
      </details>
      {job && <Badge status={job.status} />}
      <button type="button" onClick={() => setShowParams(true)}><Icon name="sliders" size={14} /><span className="btn-label">{lang === 'zh' ? '分析配置' : 'Run config'}</span></button>
      {active && (
        <select className="export-select" aria-label={t('common.export')} defaultValue="" onChange={event => {
          if (event.target.value) window.open('/api/jobs/' + active + '/export/' + event.target.value, '_blank');
          event.target.value = '';
        }}>
          <option value="">{t('common.export')}</option>
          <option value="json">{t('common.export')} JSON + {t('common.evidence')}</option>
          <option value="csv">CSV</option>
          <option value="html">HTML</option>
        </select>
      )}
    </>
  );

  return (
    <div className={"app-shell" + (continuous ? " story-shell" : "")} data-workspace={tab}>
      <a className="skip-link" href="#main">{lang === 'zh' ? '跳到主要内容' : 'Skip to main content'}</a>
      {continuous ? <StoryNav onSettings={() => setShowSettings(true)} onJump={setTab}/>
        : <WorkspaceNav onHome={showHome} tab={tab} onSelect={setTab} onSettings={() => setShowSettings(true)} />}
      <div className="app-body">
        <TopBar title={t(tab === 'overview' ? 'nav.matches' : 'nav.' + tab)}>{topbarActions}</TopBar>
        <main tabIndex={-1} id="main" className="page">
          {continuous && <StoryOpening jobs={matches} loaded={jobsLoaded} result={result} active={active}
            onSelect={setActive} onAnalysis={openAnalysis} onLibrary={()=>setTab('overview')}/>}
          {(error || notice) && <div className="page-alerts">
          {error && <Callout tone="danger" title={lang === 'zh' ? '操作没有完成' : 'The action did not complete'} action={<><button type="button" onClick={() => setError('')}>{t('common.close')}</button><button type="button" className="primary" onClick={() => window.location.reload()}>{t('common.retry')}</button></>}>{error}</Callout>}
          {notice && <Callout tone="ok" action={<button type="button" onClick={() => setNotice('')}>{t('common.close')}</button>}>{notice}</Callout>}
          </div>}

          {tab !== 'overview' && !result && running && (
            <section className="panel running-panel">
              <div className="running-head">
                <Spinner />
                <div><h2>{job?.status === 'queued' ? (lang === 'zh' ? '任务排队中' : 'Queued') : (lang === 'zh' ? '正在从录像构建事实' : 'Building facts from the demo')}</h2><p>{job?.stage || (lang === 'zh' ? '等待工作进程' : 'Waiting for a worker')}</p></div>
                <button type="button" onClick={() => cancelJob()}>{t('common.cancel')}</button>
              </div>
              {job?.detail && <pre className="running-detail">{String(job.detail)}</pre>}
              <p className="muted">{lang === 'zh' ? '分析在本机后台进行，可以切换页面；完成后结果会自动出现。原始文件解析可能需要几分钟。' : 'Analysis runs locally in the background. You can change pages; the result appears when ready.'}</p>
            </section>
          )}

          {tab !== 'overview' && !result && job && ['failed', 'cancelled'].includes(job.status) && (
            <section className="panel failed-panel">
              <div className="section-head"><div><h2>{job.status === 'failed' ? (lang === 'zh' ? '这个文件分析失败' : 'Analysis failed') : t('status.cancelled')}</h2><p>{job.error || (lang === 'zh' ? '任务没有产生结果。' : 'No result was produced.')}</p></div><button type="button" onClick={() => retryJob()}>{t('common.retry')}</button></div>
              {job.detail && <details><summary>{lang === 'zh' ? '诊断细节' : 'Diagnostics'}</summary><pre>{job.detail}</pre></details>}
            </section>
          )}

          {resultLoading && tab !== 'overview' && <div className="page-loading" role="status" aria-live="polite"><Spinner label={t('common.loading')} /></div>}

          {(
            <StoryChapter id="overview" continuous={continuous} hidden={!continuous && tab !== 'overview'} eager>
            <Overview
              continuous={continuous} reportLoading={resultLoading} libraryVisit={libraryVisit} result={result} jobs={libraryJobs} jobsLoaded={jobsLoaded} active={active} modules={modules}
              onSelectJob={setActive}
              onOpenAnalysis={openAnalysis}
              onOpenReplay={() => { setPanel('2d'); setTab('replay'); }}
              onOpenJobs={() => setTab('jobs')}
              onCancel={() => cancelJob()} onRetry={() => retryJob()}
              onOpenConfig={openConfig}
              technicalDetails={prefs.technicalDetails}
              mapNames={mapNames} mapFilter={mapFilter} onMapFilter={changeMap}
              importPanel={<BatchImport hidden={!continuous && tab !== 'overview'} config={config()} jobs={jobs} onCancelJob={cancelJob} onRetryJob={id => retryJob(id)} onConfig={() => setShowParams(true)} onCreated={onCreated} importFiles={importFiles} onFilesHandled={() => setImportFiles(undefined)} />}
            />
            </StoryChapter>
          )}
          {continuous && <RoundLedger result={result} onRound={rid=>openAnalysis({round:rid})}/>}
          {continuous && <MethodIndex modules={modules} result={result}/>}
          <React.Suspense fallback={<Spinner label={t('common.loading')} />}>
          {(continuous || tab === 'analysis') && <StoryChapter id="analysis" continuous={continuous}>
            {result && !resultLoading && modules.length ? (
              <MemoAnalysis
                key={active}
                result={result} job={job} active={active} modules={modules}
                section={section} onSection={selectSection}
                player={player} onPlayer={setPlayer}
                round={round} onRound={setRound}
                scopeMode={scopeMode} onScope={setScopeMode}
                restoreInitialSection={!continuous} prefs={prefs}
                onOpenConfig={openConfig}
                onReplay={openReplay}
                onRerun={onRerun}
              />
            ) : (result && !modules.length ? (
              <div className="page-loading" role="status" aria-live="polite"><Spinner label={t('common.loading')} /></div>
            ) : (!resultLoading && !running && (
              <EmptyState icon="pulse" title={job ? (lang === 'zh' ? '这个任务还没有结果' : 'This job has no result yet') : (lang === 'zh' ? '还没有选择比赛' : 'No match selected')} actions={<><button type="button" className="primary" onClick={() => setTab('overview')}>{t('nav.matches')}</button><button type="button" onClick={() => setShowParams(true)}>{lang === 'zh' ? '分析配置' : 'Run config'}</button></>}>
                <p>{job ? (lang === 'zh' ? '任务需要先成功或部分完成，才能查看分析。' : 'The job must finish successfully or partially before analysis is available.') : (lang === 'zh' ? '先在比赛库选择一场已完成任务，或上传新的 demo。' : 'Choose a finished match in Matches, or import a new demo.')}</p>
              </EmptyState>
            )))
          }</StoryChapter>}

          {(continuous || tab === 'replay') && <StoryChapter id="replay" continuous={continuous}>{result ? (
            <Replay syncRoute={!continuous || (tab === 'replay' && replayVisible)} obscured={homeOpen || (continuous && !replayVisible)} key={active} jobId={active} result={result} focus={replayFocus?.jobId === active ? replayFocus : undefined} panel={panel || '2d'} onPanel={setPanel} onSelectPlayer={setPlayer} onOpenJob={(id, focus) => openReplay(focus, id)} />
          ) : (!resultLoading && (
            <EmptyState icon="play" title={lang === 'zh' ? '先选择一场已完成比赛' : 'Choose a finished match first'} actions={<button type="button" onClick={() => setTab('overview')}>{t('nav.matches')}</button>}>
              <p>{lang === 'zh' ? '先打开一场已完成的比赛，再回到回放。' : 'Open a finished match, then return to replay.'}</p>
            </EmptyState>
          ))}</StoryChapter>}

          {continuous && <RecordLabel result={result}/>}
          {(continuous || tab === 'profiles') && <StoryChapter id="profiles" continuous={continuous}>
            <MemoProfiles showFullCoverage={prefs.fullCoverage} technicalDetails={prefs.technicalDetails} jobId={active} result={result} currentPlayer={player}
              onOpenJob={openJobFromProfile}
              onReplay={openReplayFromProfile} />
          </StoryChapter>}

          {(continuous || tab === 'jobs') && <StoryChapter id="jobs" continuous={continuous}>
            <Jobs
              jobs={visibleJobs} allJobs={jobs} active={active} result={result}
              onSelect={setActive}
              onCancel={cancelJob}
              onRetry={id => retryJob(id)}
              onOpenAnalysis={(id, playerId) => { setActive(id); if (playerId) setPlayer(playerId); setTab('analysis'); }}
              chosenJobs={chosenJobs} setChosenJobs={setChosenJobs}
              aggregate={aggregate} setAggregate={setAggregate}
              fullCoverage={prefs.fullCoverage} technicalDetails={prefs.technicalDetails}
            />
          </StoryChapter>}

          </React.Suspense>
          {continuous && <><ReviewNotes job={job} result={result}/><StoryEnd/></>}
          <footer className="app-footer">
            <button type="button" className="ghost" onClick={showHome}>{lang === 'zh' ? '返回主页' : 'Home'}</button>
            <a href="/fonts/harmonyos/LICENSE.txt" target="_blank" rel="noreferrer">HarmonyOS Sans · OFL</a>
            <a href="/fonts/saira/OFL.txt" target="_blank" rel="noreferrer">Saira · OFL</a>
            <span className="footer-push">CS2 Demo Lab · {t('app.local')}</span>
            <span>{lang === 'zh' ? '不上传录像' : 'No uploads'}</span>
          </footer>
        </main>
      </div>

      <SettingsDialog open={showSettings} prefs={prefs} onChange={next=>{
        if (next.layout !== prefs.layout) {
          if (continuous) setTabState(correspondingModule());
          else scrollToStory(tab);
        }
        appearance.setPrefs(next);
      }} onClose={() => setShowSettings(false)} onShowEntrance={showHome} modules={modules} />

      <ParamsDialog open={showParams} onClose={() => setShowParams(false)} modules={modules}
        selectedModules={selectedModules} onToggle={toggleModule} params={params} onParams={setParams}
        activeJob={active} onApply={() => retryJob(active, true)} result={result}
        steamIds={steamIds} onSteamIds={setSteamIds} />

    </div>
  );
}
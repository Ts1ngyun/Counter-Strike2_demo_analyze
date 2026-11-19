import {initialPreferences, useAppearance} from '../theme/appearance';
import React, {useEffect, useState} from 'react';
import Entrance, {type Launch} from './Entrance';
import {I18nProvider, useI18n} from '../i18n';

type WorkspaceComponent = typeof import('../app/App')['default'];

function initialHome() {
  const query = new URLSearchParams(location.search);
  if (query.has('view') || query.has('job')) return false;
  if (query.has('intro')) return query.get('intro') === 'on';
  if (initialPreferences().layout === 'continuous') return false;
  try { return localStorage.getItem('demo-lab.start-workspace') === 'no'; } catch { return false; }
}

function Entry() {
  const {t} = useI18n();
  const appearance = useAppearance();
  const [home, setHome] = useState(initialHome);
  const [Workspace, setWorkspace] = useState<WorkspaceComponent>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [launch, setLaunch] = useState<Launch>();
  useEffect(() => {
    if (home || Workspace) return;
    let live = true;
    import('../app/App').then(module => { if (live) setWorkspace(() => module.default); })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [home, Workspace, attempt]);
  function enter(target: Launch) { setLaunch(target); setHome(false); }
  return <>
    {Workspace && <div hidden={home} inert={home}><Workspace appearance={appearance} launch={launch} onLaunchHandled={() => setLaunch(undefined)} onShowEntrance={() => setHome(true)} homeOpen={home}/></div>}
    {!Workspace && !home && (error ? <p role="alert">{error} <button onClick={()=>{setError('');setAttempt(v=>v+1)}}>{t('common.retry')}</button></p> : <p role="status">{t('common.loading')}</p>)}
    {home && <Entrance onEnter={enter}/>}
  </>;
}
export default function EntryApp() { return <I18nProvider><Entry/></I18nProvider>; }

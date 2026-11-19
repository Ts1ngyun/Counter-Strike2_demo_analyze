import {localizeError} from '../app/api';
import React, {useEffect, useRef, useState} from 'react';
import {L, useI18n} from '../i18n';
import type {Obj} from '../app/format';

export default function ArchiveAbilityRepair({archiveId, match, player, onReady}: {
  archiveId: string; match: Obj; player: string; onReady: () => void;
}) {
  const {lang} = useI18n();
  const t = (zh: string, en: string) => L(zh, en, lang);
  const [needFile, setNeedFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState('');
  const [error, setError] = useState('');
  const finished = useRef(onReady);
  finished.current = onReady;
  const endpoint = '/api/profiles/' + archiveId + '/entries/' + match.id;

  async function start(file?: File) {
    if (busy || job) return;
    setBusy(true); setError('');
    try {
      let url = endpoint + '/ability-job';
      let body: FormData | undefined;
      if (file) {
        url = '/api/upload'; body = new FormData();
        body.set('file', file); body.set('expected_hash', match.demo_hash); body.set('duplicate_policy', 'reuse');
        body.set('config', JSON.stringify({modules:['player_ability'], players:[player]}));
      }
      const response = await fetch(url, {method:'POST', body});
      if (response.status === 410 && !file) { setNeedFile(true); return; }
      const data = await response.json();
      if (!response.ok) throw Error(file && data.detail?.includes?.('SHA-256') ? t('录像指纹不符，请选择本场原片。', 'Fingerprint mismatch. Choose the original recording.') : localizeError(String(data.detail || response.statusText), response.status));
      setJob(data.id); setNeedFile(false);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    let timer: number;
    async function check() {
      try {
        const status = await fetch('/api/jobs/' + job, {signal:controller.signal});
        const data = await status.json();
        if (!status.ok) throw Error(localizeError(String(data.detail || status.statusText), status.status));
        if (data.status === 'queued' || data.status === 'running') {
          timer = window.setTimeout(check, 1500);
          return;
        }
        if (!['partial','succeeded'].includes(data.status)) throw Error(data.error || data.stage || data.status);
        const response = await fetch(endpoint + '/refresh', {method:'POST', signal:controller.signal});
        const result = await response.json();
        if (!response.ok && response.status !== 409) throw Error(localizeError(String(result.detail || response.statusText), response.status));
        if (!result.improved?.includes('player_ability')) {
          const stored = await fetch(endpoint, {signal:controller.signal});
          const snapshot = stored.ok ? await stored.json() : null;
          if (!snapshot?.snapshot?.modules?.player_ability?.metrics?.length) {
            throw Error(result.detail || L('本次任务没有产生该玩家的能力数据。','This job produced no ability data for the selected player.',lang));
          }
        }
        setJob(''); finished.current();
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e)); setJob('');
      }
    }
    void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [job, endpoint, lang]);

  return <div className="archive-ability-repair">
    {needFile ? <label>{t('选择同一份 .dem 补算能力', 'Choose the same .dem to analyze abilities')}
      <input type="file" accept=".dem" disabled={busy} onChange={e => {const f=e.target.files?.[0]; e.target.value=''; if(f) void start(f);}}/></label> :
      <button type="button" disabled={busy || !!job} onClick={() => void start()}>{job ? t('正在补算能力…','Analyzing abilities…') : t('用原录像补算能力','Analyze missing abilities')}</button>}
    {error && <span role="alert">{error}</span>}
  </div>;
}

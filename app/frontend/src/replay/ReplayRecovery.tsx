import {localizeError} from '../app/api';
import React, {useState} from 'react';
import {L, useI18n} from '../i18n';
import type {Result} from '../app/format';

type Props = {
  jobId: string;
  digest: string;
  sourceAvailable: boolean;
  config?: Result['config'];
  onRecovered: (id: string) => void;
};

export default function ReplayRecovery({jobId, digest, sourceAvailable, config, onRecovered}: Props) {
  const {lang} = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function recover(file?: File) {
    if (busy || (file && !config)) return;
    setBusy(true);
    setError('');
    try {
      let response: Response;
      if (file) {
        const data = new FormData();
        data.set('file', file);
        data.set('config', JSON.stringify(config));
        data.set('duplicate_policy', 'reanalyze');
        data.set('expected_hash', digest);
        response = await fetch('/api/upload', {method: 'POST', body: data});
      } else {
        response = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/retry', {method: 'POST'});
      }
      const result = await response.json();
      if (!response.ok) {
        throw new Error(file && response.status === 422 && result.detail?.includes?.('SHA-256')
          ? L('所选文件的 SHA-256 与原录像不同，请选择同一份录像。','The SHA-256 differs. Choose the original recording.', lang)
          : localizeError(String(result.detail || response.statusText), response.status));
      }
      onRecovered(result.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel replay-recovery" role="region" aria-label={L('恢复回放','Restore replay',lang)}>
    <h3>{L('回放缓存不完整','Replay data is incomplete',lang)}</h3>
    <p>{sourceAvailable
      ? L('已找到本地录像。按原分析设置恢复后，将回到选中的回合与 tick。','The local recording is available. Rebuild with the saved settings to return to this round and tick.',lang)
      : L('请选择同一份 .dem 原片。文件指纹匹配后，将按原分析设置恢复回放。','Choose the same .dem recording. Its fingerprint will be checked before rebuilding with the saved settings.',lang)}</p>
    {sourceAvailable
      ? <button type="button" className="primary" disabled={busy} onClick={() => void recover()}>{L('从本地录像恢复','Rebuild from local recording',lang)}</button>
      : <label>{L('选择原录像','Choose original recording',lang)} <input type="file" accept=".dem" disabled={busy || !config} onChange={e => {const file=e.currentTarget.files?.[0]; e.currentTarget.value=''; if (file) void recover(file);}} /></label>}
    {busy && <p role="status">{L('正在准备恢复…','Preparing recovery…',lang)}</p>}
    {error && <p className="alert error" role="alert">{error}</p>}
    <details><summary>{L('录像指纹','Recording fingerprint',lang)}</summary><code>{digest}</code></details>
  </section>;
}

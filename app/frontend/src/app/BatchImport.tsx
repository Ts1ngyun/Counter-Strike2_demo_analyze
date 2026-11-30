import React, {useEffect, useRef, useState} from 'react';
import Icon from '../ui/Icon';
import {uploadDemo} from './api';
import {formatBytes} from './format';
import type {Job} from './format';
import {Badge} from '../ui/primitives';
import {useI18n} from '../i18n';
import './batch-import.css';
import DemoFolders from './DemoFolders';

type Config = {modules: string[]; parameters: object; players: string[]};
type Item = {id: number; file: File; config: Config; policy: 'reuse' | 'reanalyze'; state: 'waiting' | 'uploading' | 'done' | 'failed' | 'cancelled'; progress: number; error?: string; jobId?: string; reused?: boolean};

export default function BatchImport({folderVisit,onCatalogChange,importFiles, onFilesHandled, config, jobs, hidden, onCreated, onConfig, onCancelJob, onRetryJob}: {folderVisit?:number;onCatalogChange?:()=>void;importFiles?: File[]; onFilesHandled: () => void; config: Config; jobs: Job[]; hidden?: boolean; onCreated: (id: string) => void; onConfig: () => void; onCancelJob: (id: string) => void; onRetryJob: (id: string) => void}) {
  const {lang} = useI18n();
  const T = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [reanalyze, setReanalyze] = useState(false);
  const [warning, setWarning] = useState('');
  const queue = useRef<Item[]>([]);
  const busy = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const nextId = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const createdCallback = useRef(onCreated);
  createdCallback.current = onCreated;
  const lastPublish = useRef(0);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  function publish(force = false) {
    if (!mounted.current) return;
    const now = performance.now();
    if (!force && now - lastPublish.current < 120) return;
    lastPublish.current = now;
    setItems([...queue.current]);
  }

  async function drain() {
    if (busy.current || !mounted.current) return;
    busy.current = true;
    try {
      let item: Item | undefined;
      while (mounted.current && (item = queue.current.find(row => row.state === 'waiting'))) {
        const current = item;
        current.state = 'uploading'; current.progress = 0; current.error = '';
        const abort = new AbortController(); controller.current = abort; publish(true);
        try {
          const ticket = await uploadDemo(current.file, current.config, progress => { current.progress = progress; publish(); }, {signal: abort.signal, duplicatePolicy: current.policy});
          current.state = 'done'; current.jobId = ticket.id; current.reused = ticket.reused_job;
          if (ticket.id && mounted.current) createdCallback.current(ticket.id);
        } catch (error: any) {
          current.state = abort.signal.aborted ? 'cancelled' : 'failed';
          current.error = abort.signal.aborted ? T('上传已取消，可以重试。', 'Upload cancelled; retry is available.') : error.message || T('上传失败，请重试。', 'Upload failed; please retry.');
        } finally { controller.current = null; publish(true); }
      }
    } finally { busy.current = false; }
  }

  function add(files: FileList | File[]) {
    if (!config.modules.length) { setWarning(T('分析模块正在加载，请稍后再添加文件。', 'Analysis modules are still loading; add files after they load.')); return; }
    const all = Array.from(files);
    const valid = all.filter(file => /\.dem$/i.test(file.name) && file.size > 0);
    setWarning(valid.length !== all.length ? T('已跳过非 .dem 文件或空文件，其余文件继续导入。', 'Non-.dem or empty files were skipped; the rest continue.') : '');
    queue.current.push(...valid.map(file => ({id: ++nextId.current, file, config: JSON.parse(JSON.stringify(config)), policy: reanalyze ? 'reanalyze' as const : 'reuse' as const, state: 'waiting' as const, progress: 0})));
    publish(true); void drain();
  }
  useEffect(() => {
    if (importFiles?.length && config.modules.length) {
      add(importFiles);
      onFilesHandled();
    }
  }, [importFiles, config.modules.length]);

  function cancel(item: Item) {
    if (item.state === 'uploading') controller.current?.abort();
    else { item.state = 'cancelled'; publish(true); }
  }
  function retry(item: Item) { item.state = 'waiting'; item.progress = 0; item.error = ''; publish(true); void drain(); }
  const pending = items.filter(item => ['waiting', 'uploading'].includes(item.state)).length;
  const done = items.filter(item => item.state === 'done').length;

  return (
    <section hidden={hidden} className={'batch-import' + (drag ? ' drag' : '')} aria-label={T('批量导入 Demo', 'Batch import demos')}
      onDragOver={event => { event.preventDefault(); setDrag(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDrag(false); }}
      onDrop={event => { event.preventDefault(); setDrag(false); add(event.dataTransfer.files); }}>
      <div className="batch-intro">
        <span className="batch-icon"><Icon name="upload" size={17}/></span>
        <div className="batch-intro-copy"><strong>{T('导入录像', 'Import demos')}</strong><p>{T('拖入一个或多个 .dem 文件，在本机分析。', 'Drop one or more .dem files for local analysis.')}</p></div>
        <div className="batch-intro-actions">
          <button type="button" className="ghost" onClick={onConfig}>{T('分析配置', 'Run config')}</button>
          <button type="button" className="primary" onClick={() => fileInput.current?.click()}>{T('选择录像', 'Choose demos')}</button>
          <input ref={fileInput} id="wb-import-input" aria-label={T('选择多个 Demo 文件', 'Choose multiple demo files')} type="file" multiple accept=".dem" hidden onChange={event => { if (event.target.files) add(event.target.files); event.target.value = ''; }}/>
        </div>
      </div>
      <div className="batch-options">
        <span key={String(reanalyze)} className="policy-note">{reanalyze ? T('相同文件将创建新的分析任务', 'Identical files will start a new analysis') : T('相同内容与配置会打开已有任务', 'Identical content and config open the existing job')}</span>
        <label><input type="checkbox" checked={reanalyze} onChange={event => setReanalyze(event.target.checked)}/>{T('重新分析已有文件', 'Re-analyse existing files')}</label>
      </div>
      {warning && <p className="batch-warning" role="alert">{warning}</p>}
      {!!items.length && (
        <section className="batch-list" aria-label={T('本次导入的文件', 'Files in this import')}>
          <div className="batch-list-head">
            <strong>{T('本次导入', 'This import')} · {items.length} {T('个文件', 'files')}</strong>
            <span>{pending ? pending + T(' 个待完成', ' pending') : T('传输已结束', 'Transfer finished')} · {done} {T('个已入队', 'queued')}</span>
          </div>
          <p className="batch-hint">{T('上传完成后在后台逐个分析。重试沿用添加文件时的分析配置。', 'Each file is analysed in the background after upload. Retry keeps the config captured when the file was added.')}</p>
          <ul>
            {items.map(item => {
              const job = jobs.find(row => row.id === item.jobId);
              return (
                <li key={item.id}>
                  <div className="batch-file">
                    <strong title={item.file.name}>{item.file.name}</strong>
                    <small>{formatBytes(item.file.size)}{item.reused ? T(' · 已复用任务', ' · job reused') : ''}</small>
                    {item.error && <span className="batch-warning">{item.error}</span>}
                  </div>
                  <div className="batch-state" role="status">
                    {item.state === 'done' ? (job ? <Badge status={job.status}/> : T('已入队', 'Queued'))
                      : item.state === 'uploading' ? <><span>{item.progress === 1 ? T('入队中', 'Queuing') : Math.round(item.progress * 100) + '%'}</span><progress value={item.progress} max={1} aria-label={item.file.name + T(' 上传进度', ' upload progress')}/></>
                      : item.state === 'waiting' ? T('等待上传', 'Waiting')
                      : item.state === 'cancelled' ? T('已取消上传', 'Cancelled') : T('上传失败', 'Upload failed')}
                  </div>
                  {['waiting', 'uploading'].includes(item.state) && <button type="button" onClick={() => cancel(item)}>{T('取消', 'Cancel')}</button>}
                  {item.state === 'done' && job && ['queued', 'running'].includes(job.status) && <button type="button" onClick={() => onCancelJob(job.id)}>{T('取消分析', 'Cancel analysis')}</button>}
                  {item.state === 'done' && job && ['failed', 'cancelled'].includes(job.status) && <button type="button" onClick={() => onRetryJob(job.id)}>{T('重试分析', 'Retry analysis')}</button>}
                  {['failed', 'cancelled'].includes(item.state) && <button type="button" onClick={() => retry(item)}>{T('重试', 'Retry')}</button>}
                </li>
              );
            })}
          </ul>
          {!pending && <button type="button" className="ghost" onClick={() => { queue.current = []; publish(true); }}>{T('清空导入记录', 'Clear import list')}</button>}
        </section>
      )}
      <DemoFolders folderVisit={folderVisit} onCatalogChange={onCatalogChange} config={config} onCreated={onCreated}/>
    </section>
  );
}

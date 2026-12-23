import React, {useEffect, useState} from 'react';
import {useI18n} from '../i18n';
import {api} from './api';
import './demo-folders.css';

type Demo = {id: string; paths: string[]; players: Record<string,string>; size: number};
type Catalog = {roots: string[]; demos: Demo[]; players: {id: string; name: string; count: number}[]; scanning: boolean; errors: string[]};
const base = '/demo-catalog';
const post = (path: string, data?: object) => api(base + path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});

function scanIssue(message: string, lang: string) {
  const separator = ' · ';
  const index = message.lastIndexOf(separator);
  if (index < 0) return message;
  const prefix = message.slice(0, index + separator.length);
  const reason = message.slice(index + separator.length);
  const english: Record<string, string> = {
    '无效的 CS2 录像头': 'Invalid CS2 demo header. Check that this is a CS2 .dem file.',
    '录像大小或类型无效': 'The recording has an unsupported file size or type.',
    '扫描时录像已变化，请更新': 'This recording changed during the scan. Refresh after recording finishes.',
  };
  if (reason.startsWith('DemoParser.Exception:')) {
    const hint = lang === 'en'
      ? 'The parser could not read this recording. Check that the download or recording has finished.'
      : '解析器无法读取这份录像。请检查录像录制或下载是否已经完成。';
    return prefix + hint + ' (' + reason + ')';
  }
  return prefix + (lang === 'en' ? english[reason] || reason : reason);
}

const failure = (error: unknown) => error instanceof Error ? error.message : String(error);

export default function DemoFolders({config, onCreated,folderVisit,onCatalogChange}: {folderVisit?:number;onCatalogChange?:()=>void;config: {modules: string[]; parameters: object; players: string[]}; onCreated: (id: string)=>void}) {
  const {lang} = useI18n();
  const t = (zh:string,en:string) => lang === 'zh' ? zh : en;
  const [open,setOpen] = useState(false);
  useEffect(()=>{if(folderVisit)setOpen(true);},[folderVisit]);
  const [catalog,setCatalog] = useState<Catalog>();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [paths,setPaths] = useState('');
  const [search,setSearch] = useState('');
  const [player,setPlayer] = useState('');
  const [selected,setSelected] = useState<string[]>([]);
  const [limit,setLimit] = useState(50);
  useEffect(()=>{
    if (!open || busy) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data: Catalog = await api(base);
        if (cancelled) return;
        setCatalog(data);
        if (data.scanning) timer = setTimeout(refresh, 1000);
      } catch (err) { if (!cancelled) setMessage(failure(err)); }
    }
    void refresh();
    return ()=>{ cancelled = true; clearTimeout(timer); };
  },[open,busy]);

  async function change(path:string, payload?:object) {
    setBusy(true); setMessage('');
    try {
      setCatalog(await post(path,payload));onCatalogChange?.();
      setSelected([]);
      if (path === '/folders') setPaths('');
    } catch (err) { setMessage(failure(err)); }
    finally {setBusy(false);}
  }
  const needle = search.trim().toLowerCase();
  const matching = (catalog?.players ?? []).filter(p=>!needle || p.id.includes(needle) || p.name.toLowerCase().includes(needle));
  const demos = (catalog?.demos ?? []).filter(d=>player ? player in d.players :
    !needle || Object.entries(d.players).some(([id,name])=>id.includes(needle) || name.toLowerCase().includes(needle)));
  const locked = busy || !!catalog?.scanning;
  const chosen = demos.filter(d=>selected.includes(d.id));

  async function analyze() {
    setBusy(true); setMessage('');
    const errors: string[] = [];
    let lastJob = '';
    for (const demo of chosen) {
      try {
        const ticket = await post('/select/'+demo.id,config);
        lastJob = ticket.id;
        setSelected(ids=>ids.filter(id=>id!==demo.id));
      } catch (err) { errors.push(demo.paths[0]+' · '+failure(err)); }
    }
    setMessage([t('已提交或复用任务','Queued or reused')+' '+(chosen.length-errors.length),...errors].join('\n'));
    setBusy(false);
    if (lastJob) onCreated(lastJob);
  }

  return <details id="workspace-demo-folders" open={open} className="demo-folders" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t('录像文件夹与 SteamID 筛选','Demo folders and SteamID filter')}</summary>
    {open && <div className="folder-body">
      <div className="folder-actions">
        <button type="button" disabled={locked} onClick={()=>change('/choose')}>{t('添加文件夹','Add folder')}</button>
        <button type="button" disabled={locked || !catalog?.roots.length} onClick={()=>change('/refresh')}>{catalog?.scanning?t('正在扫描…','Scanning…'):t('一键更新','Refresh folders')}</button>
      </div>
      <details><summary>{t('批量添加文件夹路径','Add multiple folder paths')}</summary>
        <label>{t('每行一个绝对路径','One absolute path per line')}<textarea rows={3} value={paths} onChange={e=>setPaths(e.target.value)}/></label>
        <button type="button" disabled={locked || !paths.trim()} onClick={()=>change('/folders',{paths:paths.split(/\r?\n/).map(p=>p.trim()).filter(Boolean)})}>{t('添加这些目录','Add folders')}</button>
      </details>
      {catalog?.roots.map(root=><div className="folder-path" key={root}><span>{root}</span><button type="button" disabled={locked} onClick={()=>change('/remove',{paths:[root]})}>{t('移除目录','Remove folder')}</button></div>)}
      {catalog && <><label>{t('搜索 SteamID 或玩家名','Search SteamID or player name')}
        <input type="search" disabled={busy} value={search} onChange={e=>{setSearch(e.target.value);setPlayer('');setSelected([]);setLimit(50);}}/></label>
        <label>{t('玩家 · 按不同录像数排序','Players · most demos first')}
          <select value={player} disabled={busy} onChange={e=>{setPlayer(e.target.value);setSelected([]);setLimit(50);}}>
            <option value="">{t('全部匹配玩家','All matching players')}</option>
            {matching.map(p=><option key={p.id} value={p.id}>{p.count} × {p.name} · {p.id}</option>)}
          </select></label>
        <div className="folder-actions"><span>{t('匹配录像','Matching demos')} {demos.length}</span>
          <button type="button" disabled={locked || !demos.length} onClick={()=>setSelected(chosen.length===demos.length?[]:demos.map(d=>d.id))}>{chosen.length && chosen.length===demos.length?t('清除选择','Clear selection'):t('选择全部匹配录像','Select all matches')}</button></div>
        <div className="folder-results">{demos.slice(0,limit).map(d=><label key={d.id}>
          <input type="checkbox" disabled={locked} checked={selected.includes(d.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,d.id]:ids.filter(id=>id!==d.id))}/>
          <span>{d.paths.join(' · ')}<small>{(d.size/1024**2).toFixed(1)} MB · {Object.keys(d.players).length || t('未知','Unknown')} {t('名玩家','players')}</small></span>
        </label>)}</div>
        {limit<demos.length && <button type="button" onClick={()=>setLimit(limit+50)}>{t('显示更多','Show more')}</button>}
        <button type="button" className="primary" disabled={locked || !chosen.length || !config.modules.length} onClick={analyze}>{t('分析所选录像','Analyze selected demos')} ({chosen.length})</button>
      </>}
      {message && <div role="status" className="folder-message">{message}</div>}
      {!!catalog?.errors.length && <details><summary>{t('扫描异常 · 已跳过不可用路径','Scan issues · unavailable paths skipped')} ({catalog.errors.length})</summary>{catalog.errors.map((s,i)=><p key={i}>{scanIssue(s,lang)}</p>)}</details>}
    </div>}
  </details>;
}

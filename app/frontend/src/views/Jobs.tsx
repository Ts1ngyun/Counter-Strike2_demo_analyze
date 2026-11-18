import React, {useEffect, useRef, useState} from 'react';
import {Badge, Callout, EmptyState, Field, Modal, Segmented, Spinner} from '../ui/primitives';
import {metricName} from '../explain/dictionary';
import {api} from '../app/api';
import {formatDate, formatNumber, metricDisplay} from '../app/format';
import type {Job, Metric, Obj, Result} from '../app/format';
import './jobs.css';
import {tr} from '../i18n';
import {serverText} from '../explain/serverText';
import {L, useI18n} from '../i18n';

function formatBytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 ** 2) return (value / 1024).toFixed(1) + ' KiB';
  if (value < 1024 ** 3) return (value / 1024 ** 2).toFixed(1) + ' MiB';
  return (value / 1024 ** 3).toFixed(2) + ' GiB';
}

const TABLES = ['commands', 'fields', 'raw_fields', 'capabilities', 'events', 'rounds', 'players', 'player_states', 'weapon_states', 'shots', 'bursts', 'engagements', 'movement'];

const MODULE_TITLES: Record<string, string> = {basic_stats: '基础比赛统计', combat_review: '交战与死亡复盘', head_line: '交战瞄准变化', stop_shooting: '急停与停步开枪', recoil_control: '连续射击与压枪', utility_analysis: '闪光弹分析'};
const MODULE_TITLES_EN: Record<string, string> = {basic_stats: 'Basic match stats', combat_review: 'Combat & death review', head_line: 'Aim change around duels', stop_shooting: 'Counter-strafe & first shot', recoil_control: 'Spray & recoil description', utility_analysis: 'Flash analysis'};
const SCOPE_NAMES_EN: Record<string, string> = {weapon: 'Weapon', weapon_set: 'Weapon set', analysis_mode: 'Analysis view', team: 'Side', self_pose: 'Pose', distance_bucket: 'Distance', grounded: 'Ground state'};
const moduleTitle = (id: string) => tr(MODULE_TITLES[id], MODULE_TITLES_EN[id]);
const scopeName = (id: string) => tr(SCOPE_NAMES[id], SCOPE_NAMES_EN[id]);
const SCOPE_NAMES: Record<string, string> = {weapon: '武器', weapon_set: '武器范围', analysis_mode: '分析视图', team: '阵营', self_pose: '姿态', distance_bucket: '距离', grounded: '地面状态'};

export default function Jobs({jobs, allJobs, active, result, onSelect, onCancel, onRetry, onOpenAnalysis, chosenJobs, setChosenJobs, aggregate, setAggregate, fullCoverage, technicalDetails}: {
  jobs: Job[];
  allJobs: Job[];
  active: string;
  result: Result | null;
  onSelect: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenAnalysis: (jobId: string, playerId?: string) => void;
  chosenJobs: string[];
  setChosenJobs: (ids: string[]) => void;
  aggregate: Obj | null;
  setAggregate: (value: Obj | null) => void;
  fullCoverage: boolean;
  technicalDetails: boolean;
}) {
  const {lang} = useI18n();
  const T = (zh: string, en: string) => L(zh, en, lang);
  const stageLabel = (stage?: string | null) => {
    if (!stage) return T('等待阶段信息', 'Waiting for stage');
    if (lang === 'zh') return stage;
    return ({'完成':'Complete','失败':'Failed','已取消':'Cancelled','排队':'Queued','排队中':'Queued','解析':'Parsing','提取':'Extracting','构建':'Building','分析':'Analysing','取消':'Cancelled','合作式取消':'Cancelled'} as Record<string,string>)[stage] || stage;
  };
  const cjk = /[\u4e00-\u9fff]/;
  const detailLabel = (detail: string) => lang === 'zh' ? detail : detail
    .replace(/复用事实缓存/g, 'facts cache reused').replace(/完成原始文件解析/g, 'raw demo parsed')
    .replace(/秒/g, 's').replace(/正在/g, '').replace(/等待独立工作进程/g, 'waiting for worker');
  const detailOut = (detail: string) => { const text = detailLabel(detail); return lang === 'en' && cjk.test(text) ? T('历史任务的诊断原文为中文；请查看原始任务详情。', 'Historical diagnostic text is Chinese; open the original job for details.') : text; };
  const errorOut = (error: string) => lang === 'en' && cjk.test(error) ? T('历史任务的错误原文为中文；请查看原始任务详情或服务器日志。', 'Historical error text is Chinese; open the original job or server log.') : error;
  const [section, setSection] = useState('queue');
  const [queueFilter, setQueueFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [storage, setStorage] = useState<Obj | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [table, setTable] = useState('events');
  const [tick, setTick] = useState('');
  const [inspection, setInspection] = useState<any>(null);
  const [inspectionBusy, setInspectionBusy] = useState(false);
  const [aggregatePage, setAggregatePage] = useState(0);
  const ordered = [...jobs].sort((a, b) => (b.created || 0) - (a.created || 0));
  const groupFor = (status: string) => ['running', 'queued'].includes(status) ? 'live' : ['failed', 'partial', 'unsupported'].includes(status) ? 'attention' : 'history';
  const groups = [
    {id: 'live', number: '01', en: 'IN PROGRESS', title: T('正在处理','In progress'), note: T('运行中的任务与待执行队列','Running and queued jobs')},
    {id: 'attention', number: '02', en: 'REQUIRES ATTENTION', title: T('需要处理','Needs attention'), note: T('失败、不支持或仅有部分可用结果','Failed, unsupported, or partially available')},
    {id: 'history', number: '03', en: 'JOB ARCHIVE', title: T('历史记录','History'), note: T('已完成、已取消及其他任务记录','Completed, cancelled and other records')},
  ];
  const groupCounts = Object.fromEntries(groups.map(group => [group.id, allJobs.filter(item => groupFor(item.status) === group.id).length]));
  const search = query.trim().toLowerCase();
  const visible = ordered.filter(item => (queueFilter === 'all' || groupFor(item.status) === queueFilter) && (!search || [item.filename, item.map_name || '', item.id].some(value => value.toLowerCase().includes(search))));
  const selectableVisible = visible.filter(item => ['succeeded', 'partial'].includes(item.status));
  const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every(item => chosenJobs.includes(item.id));

  useEffect(() => {
    if (section !== 'storage') return;
    api('/storage').then(setStorage).catch(error => setError(error.message));
  }, [section]);

  async function aggregateSelected() {
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await api('/aggregate', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({job_ids: chosenJobs})});
      setAggregate(data);
      setAggregatePage(0);
      setMessage(tr('已按总分子 / 总分母合并；同哈希只计一次。', 'Merged by total numerator and denominator; each file hash counts once.'));
    } catch (error: any) {
      setError(error.message || String(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeCopy() {
    if (!result) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await api('/uploads/' + result.demo.demo_hash, {method: 'DELETE'});
      setStorage(await api('/storage'));
      setMessage(tr('已清理应用内原始副本；高频事实与结果仍可复查。', 'Removed the in-app raw copy; cached facts and results remain available.'));
      setDeleteOpen(false);
    } catch (error: any) {
      setError(error.message || String(error));
    } finally {
      setBusy(false);
    }
  }

  const inspectionRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setInspection(null);
    setInspectionBusy(false);
    return () => inspectionRequest.current?.abort();
  }, [active, table, tick, section]);

  async function inspect() {
    inspectionRequest.current?.abort();
    const controller = new AbortController();
    inspectionRequest.current = controller;
    setInspectionBusy(true); setError('');
    try {
      const query = new URLSearchParams({limit: '100'});
      if (tick) { query.set('start', tick); query.set('end', String(Number(tick) + 5)); }
      setInspection(await api('/jobs/' + active + '/inspect/' + table + '?' + query.toString(), {signal: controller.signal}));
    } catch (error: any) {
      if (!controller.signal.aborted) setError(error.message || String(error));
    } finally {
      if (!controller.signal.aborted) setInspectionBusy(false);
    }
  }

  const aggregateRows: Metric[] = aggregate?.metrics || [];
  const aggregatePageSize = 40;
  const aggregatePageCount = Math.max(1, Math.ceil(aggregateRows.length / aggregatePageSize));
  const aggregateSlice = aggregateRows.slice(aggregatePage * aggregatePageSize, (aggregatePage + 1) * aggregatePageSize);

  return (
    <div className="jobs-page">
      <header className="jobs-mast">
        <div className="jobs-mast-index"><span>06</span><small>SCHEDULER / PIPELINE</small></div>
        <div className="jobs-mast-main"><span className="rule-code">LOCAL PIPELINE / BATCH OPERATIONS</span><h1>{T('任务队列','Job queue')}</h1><p>{T('逐文件独立处理。跟进进度，处理异常，再把可用结果合并复盘。','Each file runs independently. Track progress, handle failures, then combine usable results.')}</p></div>
        <div className="jobs-mast-facts"><div><span>{T('全部任务','All jobs')}</span><strong>{allJobs.length}</strong></div><div><span>{T('进行中','Running')}</span><strong>{groupCounts.live}</strong></div><div><span>{T('需处理','Attention')}</span><strong>{groupCounts.attention}</strong></div></div>
      </header>
      <div className="page-toolbar">
        <Segmented label={tr('任务与数据分区', 'Jobs and data sections')} value={section} onChange={setSection} options={[
          {value: 'queue', label: T('任务队列','Jobs')},
          {value: 'aggregate', label: T('多场汇总','Aggregate')},
          {value: 'storage', label: T('本地存储','Local storage')},
          {value: 'inspector', label: T('数据检查','Data inspector')},
        ]} />
      </div>
      {error && <Callout tone="danger" title={T('操作失败','Action failed')} action={<button type="button" onClick={() => setError('')}>{T('关闭','Close')}</button>}>{error}</Callout>}
      {message && <Callout tone="ok" action={<button type="button" onClick={() => setMessage('')}>{T('关闭','Close')}</button>}>{message}</Callout>}

      {section === 'queue' && (
        <>
          <div className="queue-summary" aria-label={T('任务分组筛选','Job group filter')}>
            {[{id: 'all', en: 'ALL RECORDS', title: T('全部任务','All jobs'), count: allJobs.length}, ...groups.map(group => ({...group, count: groupCounts[group.id]}))].map(group => (
              <button type="button" key={group.id} className={queueFilter === group.id ? 'selected' : ''} aria-pressed={queueFilter === group.id} onClick={() => setQueueFilter(group.id)}><span><small>{group.en}</small>{group.title}</span><strong>{group.count.toString().padStart(2, '0')}</strong></button>
            ))}
          </div>
          <section className="queue-workbench" aria-label={T('文件任务记录','File job records')}>
            <div className="queue-tools">
              <label className="queue-search"><span>{T('检索记录','Search')}</span><input type="search" aria-label={T('搜索文件、地图或任务编号','Search file, map or job id')} placeholder={T('文件名 / 地图 / 任务编号','file / map / job id')} value={query} onChange={event => setQuery(event.target.value)} /></label>
              <span className="queue-visible">{T('显示','Showing')} {visible.length} / {allJobs.length} {T('条','records')}</span>
              <div className="section-actions">
                <button type="button" disabled={!selectableVisible.length} onClick={() => setChosenJobs(allVisibleSelected ? chosenJobs.filter(id => !selectableVisible.some(item => item.id === id)) : [...new Set([...chosenJobs, ...selectableVisible.map(item => item.id)])])}>{allVisibleSelected ? T('取消当前选择','Clear visible selection') : T('选择可用结果','Select usable results')}</button>
                <button type="button" disabled={!chosenJobs.length} onClick={() => setChosenJobs([])}>{T('清空选择','Clear selection')}</button>
              </div>
            </div>
            <div className="queue-batch-bar">
              <div><span className="jobs-eyebrow">RESULT COLLECTION</span><strong>{T('已选','Selected')} {chosenJobs.length} {T('项','items')}</strong><span>{T('仅完成与部分可用结果可汇总，同内容只计一次。','Only complete and partial results can be aggregated; identical content counts once.')}</span></div>
              <button type="button" className="primary" disabled={!chosenJobs.length || busy} onClick={() => { setSection('aggregate'); aggregateSelected(); }}>{busy ? T('正在汇总…','Aggregating…') : T('汇总所选 →','Aggregate selected →')}</button>
            </div>
            {groups.filter(group => jobs.length > 0 && (queueFilter === 'all' || queueFilter === group.id)).map(group => {
              const rows = visible.filter(item => groupFor(item.status) === group.id);
              return <section key={group.id} className={'queue-group queue-group--' + group.id} aria-labelledby={'queue-' + group.id}>
                <header className="queue-group-head"><span className="queue-group-number">{group.number}</span><div><span className="jobs-eyebrow">{group.en}</span><h3 id={'queue-' + group.id}>{group.title} <span>{rows.length}</span></h3></div><p>{group.note}</p></header>
                {!!rows.length && <div className="queue-column-head" aria-hidden="true"><span>{T('选择','Select')}</span><span>{T('文件 / 地图','File / map')}</span><span>{T('状态','State')}</span><span>{T('阶段 / 说明','Stage / detail')}</span><span>{T('更新时间','Updated')}</span><span>{T('操作','Actions')}</span></div>}
                <ol className="queue-records">
                  {rows.map(item => {
                    const terminal = ['succeeded', 'partial'].includes(item.status);
                    const running = ['queued', 'running'].includes(item.status);
                    return <li key={item.id} className={'queue-record' + (item.id === active ? ' active-row' : '')}>
                      <div className="queue-select"><input type="checkbox" aria-label={T('选择 ','Select ') + item.filename} disabled={!terminal} checked={chosenJobs.includes(item.id)} onChange={event => setChosenJobs(event.target.checked ? [...new Set([...chosenJobs, item.id])] : chosenJobs.filter(id => id !== item.id))} /></div>
                      <div className="queue-identity"><strong className="queue-file" title={item.filename}>{item.filename}</strong><small>{item.map_name || T('地图未知','map unknown')} <span> / {item.id.slice(0, 8)}</span>{item.id === active && <b className="queue-current">{T('当前任务','Current')}</b>}</small></div>
                      <div className="queue-status"><Badge status={item.status} /></div>
                      <div className="queue-stage"><span>{stageLabel(item.stage)}</span>{item.detail && <small>{detailOut(String(item.detail).split('\n')[0])}</small>}{item.error && <details><summary>{T('展开错误原因','Show error')}</summary><p className="danger-text">{errorOut(item.error)}</p></details>}</div>
                      <time className="num queue-time">{formatDate(item.updated)}</time>
                      <div className="row-actions">{terminal && <button type="button" onClick={() => onOpenAnalysis(item.id)}>{T('查看结果','View result')}</button>}{terminal && item.id !== active && <button type="button" onClick={() => onSelect(item.id)}>{T('设为当前','Make current')}</button>}{running && <button type="button" onClick={() => onCancel(item.id)}>{T('取消任务','Cancel job')}</button>}{!running && <button type="button" onClick={() => onRetry(item.id)}>{T('重试','Retry')}</button>}</div>
                    </li>;
                  })}
                </ol>
                {!rows.length && <p className="queue-group-empty">{search ? T('没有符合检索条件的记录。','No records match this search.') : group.id === 'live' ? T('队列空闲，暂无等待或运行中的任务。','Queue is idle; no running or waiting jobs.') : group.id === 'attention' ? T('暂无需要处理的异常任务。','No failed or partial jobs need attention.') : T('暂无历史记录。','No history yet.')}</p>}
              </section>;
            })}
            {!jobs.length && <EmptyState icon="stack" title={T('还没有任务','No jobs yet')}><p>{T('回到概览上传 demo，处理状态将在这里更新。','Import a demo in Matches; processing state will appear here.')}</p></EmptyState>}
          </section>
        </>
      )}

      {section === 'aggregate' && (
        <section className="panel">
          <div className="section-head">
            <div><h2>{T('多场汇总','Multi-match aggregate')}</h2><p>{T('只合并相同模块、指标、范围、参数和算法版本的比率与计数；中位数和分位数不平均。','Only ratios and counts with identical modules, metrics, scopes, parameters and algorithm versions are combined; medians and quantiles are never averaged.')}</p></div>
            <button type="button" className="primary" disabled={!chosenJobs.length || busy} onClick={aggregateSelected}>{busy ? T('正在汇总…','Aggregating…') : T('汇总所选任务','Aggregate selected')}</button>
          </div>
          <div className="chosen-list">
            {chosenJobs.length ? chosenJobs.map(id => {
              const item = jobs.find(job => job.id === id);
              return <span className="chip" key={id}>{item?.filename || id}<button type="button" aria-label={T('移除','Remove')} onClick={() => setChosenJobs(chosenJobs.filter(value => value !== id))}>×</button></span>;
            }) : <p className="muted">{T('先在「任务队列」勾选已完成的任务。相同 demo 哈希只会计入一次。','Select finished jobs in the queue first. Identical demo hashes count once.')}</p>}
          </div>
          {aggregate ? (
            <>
              <div className="aggregate-head"><strong>{aggregate.distinct_demos} {T('个不同 demo','distinct demos')}</strong><span>{aggregate.metrics?.length || 0} {T('组可比指标','comparable metrics')}{chosenJobs.length > aggregate.distinct_demos ? ' · ' + (chosenJobs.length - aggregate.distinct_demos) + T(' 个重复内容，只计一次',' duplicate items, counted once') : ''}</span></div>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>{T('模块 / 指标','Module / metric')}</th><th>{T('范围','Scope')}</th><th>{T('合并值','Combined')}</th><th>{T('场数','Matches')}</th><th>{T('质量','Quality')}</th></tr></thead>
                  <tbody>
                    {aggregateSlice.map((metric: Metric, index: number) => {
                      const display = metricDisplay(metric);
                      return (
                        <tr key={index}>
                          <td><strong>{metricName(metric.metric_id)}</strong>{technicalDetails && <small>{moduleTitle(metric.module_id || '') || metric.module_id} · {metric.metric_id}</small>}</td>
                          <td className="scope-cell">{[metric.scope?.player_id ? T('玩家','Player') + ' ' + (result?.players.find((person: Obj) => person.player_id === metric.scope.player_id)?.name || metric.scope.player_id) : T('全部玩家','All players'), ...Object.entries(metric.scope || {}).filter(([key]) => key !== 'player_id').map(([key, value]) => (scopeName(key) || key) + '：' + String(value))].join(' · ')}</td>
                          <td className="num">{display.text}{display.suffix}{metric.value === null && <small>{display.unavailable}</small>}</td>
                          <td className="num">{metric.demo_count ?? '—'}</td>
                          <td><span className={'pill ' + (metric.value === null || metric.quality === 'unknown' ? 'warn' : 'neutral')}>{metric.value === null ? T('有场次不可用','some matches unavailable') : T('可合并','combinable')}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="aggregate-pager">
                <span>{T('第','')} {aggregateRows.length ? aggregatePage * aggregatePageSize + 1 : 0}–{Math.min((aggregatePage + 1) * aggregatePageSize, aggregateRows.length)} / {aggregateRows.length} {T('组','groups')}</span>
                <button type="button" disabled={!aggregatePage} onClick={() => setAggregatePage(page => Math.max(0, page - 1))}>{T('上一页','Previous')}</button>
                <span>{aggregatePage + 1} / {aggregatePageCount}</span>
                <button type="button" disabled={aggregatePage + 1 >= aggregatePageCount} onClick={() => setAggregatePage(page => Math.min(aggregatePageCount - 1, page + 1))}>{T('下一页','Next')}</button>
              </div>
              <p className="muted">{(aggregate.limitations || []).map(serverText).join(' ')}</p>
            </>
          ) : <EmptyState icon="stack" title={T('还没有汇总结果','No aggregate yet')}><p>{T('选择至少两个已完成任务后点击汇总。单场也可以汇总，但不会有跨场趋势的意义。','Select at least one finished job and aggregate. A single match is valid but has no cross-match trend meaning.')}</p></EmptyState>}
        </section>
      )}

      {section === 'storage' && (
        <section className="panel">
          <div className="section-head"><div><h2>{T('本地文件与缓存','Local files & cache')}</h2><p>{T('删除应用内原始副本后，已生成的事实和结果仍保留，但无法补抽缺失字段。','Removing the app-owned original copy keeps facts and results, but missing fields cannot be re-extracted.')}</p></div><button type="button" onClick={() => api('/storage').then(setStorage).catch(error => setError(error.message))}>{T('刷新','Refresh')}</button></div>
          {!storage && <Spinner label={T('正在读取存储占用…','Reading storage usage…')} />}
          {storage && (
            <>
              <div className="storage-grid">
                {Object.entries(storage.groups || {}).map(([name, size]) => (
                  <div className="storage-card" key={name}>
                    <span>{({uploads: T('原始 demo 副本','Original demo copies'), facts: T('高频事实','Facts'), module_cache: T('模块缓存','Module cache'), results: T('分析结果','Results')} as Record<string,string>)[name] || name}</span>
                    <strong>{formatBytes(size)}</strong>
                  </div>
                ))}
              </div>
              <p className="storage-policy">{lang === 'zh' || !cjk.test(String(storage.policy)) ? storage.policy : T('应用内上传副本与缓存保存在本机数据目录；删除副本不会影响已生成的结果或外部原始文件。','App-owned uploads and caches live in the local data directory; deleting a copy does not alter generated results or external originals.')}</p>
              <p className="muted">{T('数据目录：','Data directory: ')}<code>{storage.root}</code></p>
              {result && <button type="button" className="danger" onClick={() => setDeleteOpen(true)}>{T('清理当前 demo 的应用内副本','Remove this demo copy from the app')}</button>}
              <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title={T('清理应用内原始副本？','Remove the app-owned original copy?')} eyebrow="DELETE UPLOAD" size="sm" label={T('确认清理','Confirm removal')}
                footer={<><button type="button" onClick={() => setDeleteOpen(false)}>{T('取消','Cancel')}</button><button type="button" className="danger" disabled={busy} onClick={removeCopy}>{T('确认清理','Confirm removal')}</button></>}>
                <p>{T('只删除应用保存的这份原始 demo。已生成的事实、结果、个人存档与外部原始文件不受影响。','Only the app-owned copy of this demo is removed. Generated facts, results, player archives and external originals are unaffected.')}</p>
                <p className="muted">{T('清理后仍可查看已有结果，但重新分析需要重新提供原始文件。','Existing results remain viewable; re-analysis needs the original file again.')}</p>
              </Modal>
            </>
          )}
        </section>
      )}

      {section === 'inspector' && (
        <section className="panel">
          <div className="section-head"><div><h2>{T('开发者数据检查','Developer data inspector')}</h2><p>{T('这里直接读取事实表与字段目录，用来排查解析问题；普通复盘不需要打开。','Reads fact tables and field directories for parser debugging; normal review does not need this.')}</p></div><span className="pill warn">{T('技术工具','Technical tool')}</span></div>
          <Callout tone="warn" title={T('这些不是面向普通用户的结论','These are not user-facing conclusions')}>
            {T('原始字段、命令偏移和事件序号用于验证数据来源。不要把这里的 JSON 当成额外指标；字段缺失不代表数值为 0。','Raw fields, command offsets and event ordinals verify provenance. Do not treat this JSON as extra metrics; a missing field is not a zero.')}
          </Callout>
          <div className="inspector-controls">
            <Field label={T('数据表','Data table')}>
              <select value={table} onChange={event => { setTable(event.target.value); setInspection(null); }}>{TABLES.map(item => <option key={item}>{item}</option>)}</select>
            </Field>
            <Field label={T('起始时间步（可选）','Start tick (optional)')}>
              <input type="number" value={tick} placeholder={T('例如 1272','e.g. 1272')} onChange={event => setTick(event.target.value)} />
            </Field>
            <button type="button" disabled={!result || inspectionBusy} onClick={inspect}>{inspectionBusy ? T('读取中…','Reading…') : T('读取最多 100 条','Read up to 100 rows')}</button>
          </div>
          {!result && <p className="muted">{T('先选择一个已完成的任务。','Select a finished job first.')}</p>}
          {inspection && <pre className="inspector-json">{JSON.stringify(inspection, null, 2)}</pre>}
          {!inspection && result && <p className="muted">{T('选择表并读取。commands 表有真实字节偏移；events 表只有类型内序号，不虚构跨类型顺序。','Select a table and read it. commands has real byte offsets; events only has per-type ordinals, never a fabricated cross-type order.')}</p>}
        </section>
      )}
    </div>
  );
}
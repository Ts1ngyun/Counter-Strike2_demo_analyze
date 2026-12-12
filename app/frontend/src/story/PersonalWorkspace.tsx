import React,{useEffect,useState} from 'react';
import {api} from '../app/api';
import {metricDisplay,type Metric,type Result,type Job} from '../app/format';
import {useI18n} from '../i18n';
import Icon from '../ui/Icon';
import {patternText} from '../components/reviewPatterns';
import MapScan from './MapScan';
import './personal-workspace.css';

type Person={player_id:string;name:string};
type RecordedMatch={demo_hash:string;job_id:string|null;map_name:string|null;filename:string|null;saved_at:number;
  rounds:number|null;outcome:'win'|'loss'|'draw'|null;rating3:number|null;rating2:number|null;lab_rating3:number|null;swing:number|null;versions:Record<string,string|null>};
type HistoricalEvent={job_id:string|null;round_id:string;tick:number;evidence_id:string};
type PlayerHistory={player_id:string;total_matches:number;matches:RecordedMatch[];patterns:{
  key:string;code:string;count:number;match_count:number;algorithm_version:string;example:HistoricalEvent|null;
}[]};
export type WorkspaceProps={
  jobs:Job[];queue:Job[];loaded:boolean;result:Result|null;active:string;player:string;
  onFolders:()=>void;catalogRevision:number;
  onSelect:(job:string)=>void;onPlayer:(id:string)=>void;onLibrary:()=>void;onJobs:()=>void;onArchive:()=>void;
  onAnalysis:(options:{player?:string;scope?:'match';section?:string})=>void;
  onReplay:(job:string,focus:{tick:number;round_id?:string;player_id?:string;module?:string;evidence?:string},panel?:'2d'|'3d')=>void;
  resume?:{jobId:string;round:string;tick:number;player?:string;panel:'2d'|'3d'}|null;
};
const pinKey='demo-lab.workspace-player.v1';
const finite=(n:unknown):n is number=>typeof n==='number' && Number.isFinite(n);
const mapName=(s?:string|null)=>s?.replace(/^(de_|cs_)/,'').replace(/^\w/,c=>c.toUpperCase());
function readPerson():Person|null{
  try {const p=JSON.parse(localStorage.getItem(pinKey)||'null');return p && typeof p.player_id==='string' && typeof p.name==='string'?p:null;}catch{return null;}
}
export default function PersonalWorkspace({jobs,queue,loaded,result,active,player,onSelect,onPlayer,onLibrary,onJobs,onArchive,onAnalysis,onReplay,resume,onFolders,catalogRevision}:WorkspaceProps){
  const {lang,t}=useI18n();
  const w=(zh:string,en:string)=>lang==='zh'?zh:en;
  const [pinned,setPinned]=useState<Person|null>(readPerson);
  const roster:Person[]=(result?.players || []).map(p=>({player_id:String(p.player_id),name:p.name || String(p.player_id)}));
  const person=roster.find(p=>p.player_id===player) || roster.find(p=>p.player_id===pinned?.player_id) || pinned || roster[0];
  const options=pinned && !roster.some(p=>p.player_id===pinned.player_id)?[pinned,...roster]:roster;
  const pid=person?.player_id || '';
  const [reload,setReload]=useState(0);
  const [showHistory,setShowHistory]=useState(false);
  const [catalog,setCatalog]=useState<{roots:number;demos:number;scanning:boolean;errors:number;pending:number|null}|null>(null);
  const [catalogError,setCatalogError]=useState('');
  const [catalogRetry,setCatalogRetry]=useState(0);
  const latestJobUpdate=queue.reduce((n,j)=>Math.max(n,j.updated),0);
  useEffect(()=>{
    const c=new AbortController();let timer:ReturnType<typeof setTimeout>;
    async function load(){
      try {
        const data=await api('/demo-catalog/summary',{signal:c.signal});
        if(c.signal.aborted)return;
        setCatalog(data);setCatalogError('');
        if(data.scanning)timer=setTimeout(load,1500);
      } catch(e){if(!c.signal.aborted)setCatalogError(e instanceof Error?e.message:String(e));}
    }
    void load();
    return ()=>{c.abort();clearTimeout(timer);};
  },[catalogRevision,catalogRetry,latestJobUpdate]);
  const [history,setHistory]=useState<PlayerHistory|null>(null);
  const [error,setError]=useState('');
  const [preferredSeries,setSeries]=useState<'rating3'|'rating2'|'lab_rating3'|'swing'|null>(null);
  useEffect(()=>{
    setHistory(null);setError('');setShowHistory(false);if(!pid)return;
    const c=new AbortController();
    api('/profiles/workspace/'+encodeURIComponent(pid)+'?limit=12',{signal:c.signal})
      .then(d=>{if(!c.signal.aborted)setHistory(d);})
      .catch(e=>{if(!c.signal.aborted)setError(String(e.message || e));});
    return ()=>c.abort();
  },[pid,reload]);
  const recent=history?.player_id===pid ? history.matches : [];
  const tag=history?.player_id===pid?history.patterns[0]:undefined;
  const selected=jobs.find(j=>j.id===active) || queue.find(j=>j.id===active);
  const recorded:Metric[] = result?.job_id === selected?.id ? result?.modules.basic_stats?.metrics || [] : [];
  function matchValue(id:string){
    const m=recorded.find(m=>m.metric_id===id && m.scope.player_id===pid && Object.keys(m.scope).length===1);
    const formatted=metricDisplay(m);return formatted.unavailable?'—':formatted.text+formatted.suffix;
  }
  const series=preferredSeries ?? (recent.some(r=>finite(r.rating3))?'rating3':'rating2');
  const recentMetric=recent.find(r=>finite(r[series]) && r.versions[series]);
  const comparable=recent.filter(r=>finite(r[series]) && recentMetric && r.versions[series]===recentMetric.versions[series]);
  const points=comparable.slice().reverse();
  const low=Math.min(...points.map(r=>r[series]!)),high=Math.max(...points.map(r=>r[series]!));
  const plot=points.map((r,i)=>({x:8+(280*i)/Math.max(1,points.length-1),y:high===low?24:42-36*(r[series]!-low)/(high-low),match:r}));
  const best=comparable.length>1?comparable.reduce((a,b)=>a[series]!>=b[series]!?a:b):undefined;
  const outcomes=recent.filter(r=>r.outcome!=null);
  const waiting=queue.filter(j=>j.status==='queued'||j.status==='running');
  const latest=[...jobs].sort((a,b)=>b.created-a.created).slice(0,4);
  function openPlayerMatch(job:string,who=pid){
    onSelect(job);onAnalysis({player:who,scope:'match',section:'overview'});
  }
  const stamp=(unix:number)=>new Date(unix*1000).toLocaleDateString(lang==='zh'?'zh-CN':'en-US',{month:'short',day:'numeric'});
  const metricName=series==='rating3'?w('R3 估计','R3 estimate'):series==='swing'?'Swing':series==='rating2'?w('Rating 2 估算','Rating 2 est.'):'Lab Rating 3';
  const metricValue=(r:RecordedMatch)=>finite(r[series])?r[series]!.toFixed(2)+(series==='swing'?' pp':''):'—';
  const currentReport = selected && result?.job_id === selected.id ? result : null;
  const firstRound = currentReport?.rounds.find(r=>r.complete && Number.isFinite(r.live_tick))
    ?? currentReport?.rounds.find(r=>Number.isFinite(r.freeze_end_tick) || Number.isFinite(r.start_tick));
  const currentMap = mapName(selected?.map_name);
  const finalScore = currentReport?.rounds.filter(r=>r.complete).at(-1)?.score_after_by_clan;
  const teams = Object.entries(finalScore || {}).filter(([,score])=>finite(score));
  const matchLabel = teams.length===2 ? teams[0][0]+'  '+teams[0][1]+' : '+teams[1][1]+'  '+teams[1][0] : null;
  const position = jobs.findIndex(j=>j.id===active);
  function selectAdjacent(step:number) {
    onSelect(jobs[(position + step + jobs.length) % jobs.length].id);
  }
  const estimated = recorded.some(m=>m.metric_id==='rating_3_estimate' && m.scope.player_id===pid && m.scope.team==null);
  return <div className="personal-workspace">
    <header id="story-base" className="desk-banner">
      <MapScan map={selected?.map_name}/>
      <h1><Icon name="target" size={19}/>{w('复盘工作台','Match review desk')}</h1>
      <div className="desk-cover-copy">
        <strong className="desk-cover-title" aria-live="polite">{currentMap || w('录像库','Demo library')}</strong>
        {selected && <div className="desk-picker">
          {jobs.length>1 && position>=0 && <button type="button" aria-label={w('上一场录像','Previous demo')} onClick={()=>selectAdjacent(-1)}><Icon name="arrow-left" size={18}/></button>}
          <p>{position>=0 && <b>{position+1} / {jobs.length}</b>}<span>{matchLabel || stamp(selected.created)}</span></p>
          {jobs.length>1 && position>=0 && <button type="button" aria-label={w('下一场录像','Next demo')} onClick={()=>selectAdjacent(1)}><Icon name="arrow-right" size={18}/></button>}
        </div>}
        {selected && <p className="desk-source">{selected.filename}</p>}
        <div className="desk-actions">
          {selected && firstRound && <button className="desk-primary" type="button" onClick={()=>onReplay(selected.id,{round_id:firstRound.round_id,tick:firstRound.live_tick ?? firstRound.freeze_end_tick ?? firstRound.start_tick,player_id:roster.some(p=>p.player_id===pid)?pid:undefined},'3d')}><Icon name="play" size={16}/>{w('进入 3D 放映室','Open 3D theater')}</button>}
          <button className={firstRound ? undefined : 'desk-primary'} type="button" onClick={onLibrary}><Icon name="archive" size={16}/>{w('打开录像库','Open match library')}</button>
          {currentReport && <button type="button" onClick={()=>onAnalysis({scope:'match',section:'overview'})}>{w('查看比赛分析','Match analysis')} ↗</button>}
          {resume && queue.some(j=>j.id===resume.jobId) && <button type="button" onClick={()=>onReplay(resume.jobId,{round_id:resume.round,tick:resume.tick,player_id:resume.player},resume.panel)}>
            <Icon name="play" size={15}/>{w('继续上次回放','Resume replay')} · {resume.tick}</button>}
        </div>
      </div>
    </header>
    <dl className="desk-register">
      <div><dt>{w('收录比赛','Library matches')}</dt><dd>{loaded ? jobs.length : '—'}</dd></div>
      <div><dt>{w('本场回合','Recorded rounds')}</dt><dd>{currentReport?.rounds.filter(r=>r.complete).length ?? '—'}</dd></div>
      <div><dt>{w('本场选手','Match players')}</dt><dd>{currentReport?.players.length ?? '—'}</dd></div>
    </dl>
    <div className="desk-grid">
      <section id="story-roster" className="desk-person">
        <header className="desk-line"><h2>{w('玩家表现','Player form')}</h2>
          <select aria-label={w('工作台玩家','Workspace player')} value={pid} disabled={!options.length} onChange={e=>{
            const p=options.find(p=>p.player_id===e.target.value);if(!p)return;
            setPinned(p);try{localStorage.setItem(pinKey,JSON.stringify(p));}catch{}
            if(roster.some(r=>r.player_id===p.player_id))onPlayer(p.player_id);else onPlayer('');
          }}>{options.map(p=><option key={p.player_id} value={p.player_id}>{p.name}</option>)}</select>
        </header>
        <div className="desk-match-label"><b>{mapName(selected?.map_name)||w('当前录像','Current demo')}</b><span>{w('本场全部回合','All recorded rounds')}</span></div>
        <dl className="desk-numbers">
          {[estimated ? [w('R3 估计','R3 est.'),'rating_3_estimate'] : ['Lab Rating 3','lab_rating_3_raw'],['Swing','round_swing'],['ADR','adr_raw'],['KAST','kast_local']].map(([label,id])=>
            <div key={id}><dt>{label}</dt><dd>{matchValue(id)}</dd></div>)}
        </dl>
        <div className="desk-history"><header className="desk-line"><h3>{w('存档走势','Archived form')}</h3>
          <select aria-label={w('走势指标','History metric')} value={series} onChange={e=>setSeries(e.target.value as typeof series)}>
            <option value="rating3">{w('R3 估计','R3 estimate')}</option>
            <option value="rating2">{w('Rating 2 估算','Rating 2 estimate')}</option><option value="lab_rating3">Lab Rating 3</option><option value="swing">Swing</option>
          </select></header>
          {error?<p role="alert">{error} <button type="button" onClick={()=>setReload(n=>n+1)}>{w('重试','Retry')}</button></p>:
            pid && history?.player_id!==pid?<p role="status">{w('读取玩家历史…','Loading player history…')}</p>:
            !recent.length?<p>{w('该玩家尚无已保存的比赛。','No saved matches for this player.')} <button className="desk-link" type="button" onClick={onArchive}>{w('打开档案','Open archives')} ↗</button></p>:
            <>
              <div className="desk-history-facts"><span>{w('最近保存','Recently saved')} <b>{recent.length}</b> / {history?.total_matches}</span>
                {outcomes.length>0 && <span>{w('胜率','Win rate')} <b>{Math.round(100*outcomes.filter(r=>r.outcome==='win').length/outcomes.length)}%</b> · {outcomes.length} {w('场有胜负记录','with known outcome')}</span>}
              </div>
              {plot.length>1 && <figure className="desk-chart"><figcaption>{metricName} · {w('按保存顺序，同版本','Save order, same version')} · {points.length} {w('场','matches')}</figcaption>
                <div><svg viewBox="0 0 296 48" preserveAspectRatio="none" aria-label={metricName+' '+low.toFixed(2)+'–'+high.toFixed(2)} role="img">
                  <path d="M8 42H288 M8 6H288" className="desk-chart-grid"/><polyline points={plot.map(p=>p.x+','+p.y).join(' ')} fill="none"/>
                  {plot.map(p=><circle key={p.match.demo_hash} cx={p.x} cy={p.y} r="2.7"><title>{mapName(p.match.map_name)} · {metricValue(p.match)}</title></circle>)}
                </svg><small>{high.toFixed(2)}<br/>{low.toFixed(2)}</small></div></figure>}
              <ol className="desk-form-list">{recent.slice(0,showHistory?12:4).map(r=><li key={r.demo_hash}><time>{stamp(r.saved_at)}</time>
                <button type="button" disabled={!r.job_id} onClick={()=>r.job_id&&openPlayerMatch(r.job_id)}>{mapName(r.map_name)||w('地图未知','Unknown map')}</button>
                <b>{metricValue(r)}</b><small>{r.outcome ? {win:w('胜','Win'),loss:w('负','Loss'),draw:w('平','Draw')}[r.outcome] : '—'}</small></li>)}</ol>
              {recent.length>4 && <button type="button" className="desk-link" aria-expanded={showHistory} onClick={()=>setShowHistory(v=>!v)}>{showHistory?w('收起历史','Show fewer saves'):w('查看最近全部','Show all recent saves')+' ('+recent.length+')'}</button>}
              {best && <p className="desk-best">{w('同版本最高','Best comparable')} {metricName} · <button type="button" className="desk-link" disabled={!best.job_id} onClick={()=>best.job_id&&openPlayerMatch(best.job_id)}>{mapName(best.map_name)} {metricValue(best)}</button> · {comparable.length} {w('场可比','comparable matches')}</p>}
            </>}
        </div>
        {tag?.example && <div className="desk-proof"><div><small>{w('存档复盘线索','Archive review cue')}</small><b>{patternText(tag.code,lang).label}</b></div>
          <span>{tag.count} {w('段',tag.count===1?'clip':'clips')} · {tag.match_count} {w('场',tag.match_count===1?'match':'matches')}</span>
          <button className="desk-link" type="button" disabled={!tag.example.job_id} onClick={()=>{
            const e=tag.example;if(e?.job_id)onReplay(e.job_id,{tick:e.tick,round_id:e.round_id,player_id:pid,module:'combat_review',evidence:e.evidence_id});
          }}>{w('看片段','Open clip')} ↗</button></div>}
      </section>
      <section id="story-films" className="desk-library">
        <header className="desk-line"><h2>{w('最近录像','Recent demos')}</h2><span>{loaded?jobs.length:'—'} {w('场',jobs.length===1?'match':'matches')}</span></header>
        <ol>{latest.map(j=><li key={j.id}><button type="button" data-selected={j.id===active} onClick={()=>{
          onSelect(j.id);if(['succeeded','partial'].includes(j.status))onAnalysis({scope:'match',section:'overview'});else onJobs();
        }}>
          <span className="desk-map-icon" aria-hidden="true">{j.map_name && <img alt="" src={'/maps/'+encodeURIComponent(j.map_name)+'.png'} onError={e=>e.currentTarget.hidden=true}/>}</span>
          <span className="desk-match-copy"><b>{mapName(j.map_name)||w('地图待识别','Map pending')}</b><small>{j.filename}</small></span>
          <span className="desk-match-date">{stamp(j.created)} <i>↗</i></span>
        </button></li>)}</ol>
        {!latest.length&&<p>{loaded?w('尚未导入录像。','No demos imported yet.'):w('正在读取录像库…','Loading library…')}</p>}
        <div className="desk-queue"><Icon name="stack" size={16}/><span>{w('任务队列','Job queue')} · {loaded?waiting.length:'—'} {w('待完成','pending')}</span>
          <button type="button" className="desk-link" onClick={onJobs}>{w('查看','View')} ↗</button></div>
        <div className="desk-folders"><header className="desk-line"><h3>{w('Demo 文件夹','Demo folders')}</h3>
          <button type="button" className="desk-link" onClick={onFolders}>{w('管理文件夹','Manage folders')} ↗</button></header>
          {catalogError?<p role="alert">{catalogError} <button type="button" onClick={()=>setCatalogRetry(n=>n+1)}>{w('重试','Retry')}</button></p>:
            !catalog?<p role="status">{w('正在读取文件夹状态…','Loading folder status…')}</p>:
            <p>{catalog.roots===0?w('尚未关联文件夹。','No folders connected.'):w('已关联','Connected')+' '+catalog.roots+' · '+w('已发现录像','Demos found')+' '+catalog.demos}
              {catalog.roots>0 && ' · '+(catalog.scanning?w('扫描中…','Scanning…'):catalog.pending===null?w('待分析数量未知','Pending count unknown'):w('待分析','Awaiting analysis')+' '+catalog.pending)}
              {catalog.errors>0 && ' · '+w('扫描异常','Scan issues')+' '+catalog.errors}</p>}
        </div>
        {waiting.slice(0,2).map(j=><p className="desk-job" key={j.id}>{j.filename} · {t('status.'+j.status)}</p>)}
      </section>
    </div>
  </div>;
}

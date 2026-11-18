import React, {useEffect, useRef, useState} from 'react';
import {api} from '../app/api';
import type {Job} from '../app/format';
import type {Tab} from '../app/chrome';
import {useI18n} from '../i18n';
import Icon, {type IconName} from '../ui/Icon';
import './entrance.css';

export type Launch = {view: Tab; job?: string; files?: File[]; resumeQuery?: string};
type Inventory = {matches: Job[]; jobs: Job[]};
const ready = (j: Job) => j.status === 'succeeded' || j.status === 'partial';

export default function Entrance({onEnter}: {onEnter: (launch: Launch) => void}) {
  const {lang, setLang, t} = useI18n();
  const L = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [inventory, setInventory] = useState<Inventory>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [direct, setDirect] = useState(() => { try { return localStorage.getItem('demo-lab.start-workspace') === 'yes'; } catch { return false; } });
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({preventScroll:true}); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const [matches, jobs] = await Promise.all(['/matches','/jobs'].map(path => api(path, {signal:controller.signal})));
        if (controller.signal.aborted) return;
        setInventory({matches, jobs}); setError('');
        timer = window.setTimeout(load, jobs.some((j:Job) => ['queued','running'].includes(j.status)) ? 3000 : 30000);
      } catch (e) { if (!controller.signal.aborted) setError(String(e instanceof Error ? e.message : e)); }
    }
    void load();
    return () => {controller.abort(); clearTimeout(timer);};
  }, [refresh]);
  const recent = [...(inventory?.matches || [])].sort((a,b) => b.created-a.created);
  const [lastReview] = useState(() => {
    try { return JSON.parse(localStorage.getItem('demo-lab.last-review') || 'null'); } catch { return null; }
  });
  const previous = recent.find(j => ready(j) && (j.id === lastReview?.job || j.demo_hash === lastReview?.hash));
  const latest = previous || recent.find(ready);
  const map = latest?.map_name;
  const mapTitle = map?.replace(/^(de_|cs_)/,'');
  const states = ['queued','running','partial','failed'] as const;
  const flow: [IconName,string,string,Tab][] = [
    ['archive',L('选定比赛','Find a match'),L('按地图、状态与收藏缩小范围。','Narrow the library by map, status and saved matches.'),'overview'],
    ['target',L('比较表现','Compare performance'),L('选一名玩家，切换阵营或单回合。','Choose a player, then compare sides or isolate one round.'),'analysis'],
    ['play',L('定位现场','Review the round'),L('沿证据回到时间轴，保存值得复看的片段。','Follow evidence to the timeline and bookmark a clip.'),'replay'],
    ['users',L('跟踪趋势','Track progress'),L('收录玩家快照，在多场比赛间比较。','Collect player snapshots and compare matches over time.'),'profiles'],
  ];
  return <main className="review-home">
    <header className="home-nav"><strong><i>CS2</i> DEMO LAB</strong>
      <div><button onClick={() => setLang(lang==='zh'?'en':'zh')}>{lang==='zh'?'English':'中文'}</button><button onClick={() => onEnter({view:'overview'})}>{L('进入工作台','Open workspace')} ↗</button></div>
    </header>
    <section className="home-hero">
      <div className="home-intro"><p className="home-cap">{L('本地录像复盘','Offline demo review')}</p>
        <h1 ref={heading} tabIndex={-1}>{L('比赛复盘室','Match review room')}</h1>
        <p>{L('从整场比分到一次交火。导入 CS2 录像，比较玩家表现，再回到对应回合核对证据。','Start with the scoreline. Compare player performance, then return to the exact round to see how an engagement unfolded.')}</p>
        <div className="home-actions"><button className="primary" onClick={() => input.current?.click()}><Icon name="upload"/>{L('导入录像','Import demos')}</button>
        <button onClick={() => onEnter({view:'overview'})}>{L('浏览比赛库','Browse library')} →</button></div>
        <input type="file" hidden multiple accept=".dem" ref={input} onChange={e=>{const files=Array.from(e.target.files || []); if(files.length) onEnter({view:'overview',files});}}/>
        <label className="home-direct"><input type="checkbox" checked={direct} onChange={e=>{const yes=e.target.checked;setDirect(yes);try{localStorage.setItem('demo-lab.start-workspace',yes?'yes':'no')}catch{}}}/>{L('启动时直接打开工作台','Open the workspace on startup')}</label>
      </div>
      <div className="home-radar">
        {(!latest || map && /^(de|cs|ar)_[a-z0-9_]+$/.test(map)) && <img src={'/maps/'+(map && /^(de|cs|ar)_[a-z0-9_]+$/.test(map)?map:'de_mirage')+'.png'} alt="" onError={e=>{e.currentTarget.style.visibility='hidden'}}/>}
        <div><span>{previous?L('上次复盘','Last reviewed'):latest?L('最近可复盘比赛','Latest available match'):L('离线雷达图','Offline radar')}</span>
          <strong>{mapTitle || (latest?L('地图未知','Unknown map'):'Mirage')}</strong>
          {latest && <button onClick={()=>onEnter({view:previous && lastReview?.view === 'replay'?'replay':'analysis',job:latest.id,resumeQuery:previous?.id===lastReview?.job?lastReview?.query:undefined})}>{previous?L('继续复盘','Resume review'):L('打开分析','Review match')} →</button>}</div>
      </div>
    </section>
    <div className="home-activity"><section><div className="home-section-head"><h2>{L('近期比赛','Recent matches')}</h2><button onClick={()=>onEnter({view:'overview'})}>{L('查看全部','View all')} →</button></div>
      {error && <div role="alert">{error} <button onClick={()=>setRefresh(v=>v+1)}>{t('common.retry')}</button></div>}
      {!inventory && !error && <p role="status">{t('common.loading')}</p>}
      {inventory && !recent.length && <p>{L('选择本机 .dem 文件开始。分析完成后，可从这里打开比分、阵容和回合报告。','Choose a local .dem file to get started. Completed analyses appear here with scores, rosters and round reports.')}</p>}
      {recent.slice(0,4).map(j=><button key={j.id} className="home-match" onClick={()=>onEnter({view:ready(j)?'analysis':'jobs',job:j.id})}>
        <Icon name="file"/><span><b>{j.filename}</b><small>{j.map_name || L('地图未知','Unknown map')} · {new Date(j.created*1000).toLocaleDateString(lang==='zh'?'zh-CN':'en-US')}</small></span><em>{t('status.'+j.status)}</em><span>↗</span></button>)}
    </section><section><div className="home-section-head"><h2>{L('任务队列','Job queue')}</h2><button onClick={()=>onEnter({view:'jobs'})}>{L('管理','Manage')} →</button></div>
      <dl>{states.map(key=><div key={key}><dt>{t('status.'+key)}</dt><dd>{inventory?inventory.jobs.filter(j=>j.status===key).length:'—'}</dd></div>)}</dl>
    </section></div>
    <section className="home-guide"><h2>{L('复盘流程','Review workflow')}</h2><div>{flow.map(([icon,name,hint,view])=><button key={view} onClick={()=>onEnter({view,job:(view==='analysis'||view==='replay')?latest?.id:undefined})}><Icon name={icon}/><b>{name} ↗</b><span>{hint}</span></button>)}</div></section>
  </main>;
}

import { useEffect, useRef, useState, type FormEvent } from 'react';

const guns: [number, string][] = [
  [7,'AK-47'], [16,'M4A4'], [60,'M4A1-S'], [9,'AWP'], [1,'Desert Eagle'], [4,'Glock-18'],
  [61,'USP-S'], [32,'P2000'], [8,'AUG'], [10,'FAMAS'], [13,'Galil AR'], [39,'SG 553'],
  [40,'SSG 08'], [11,'G3SG1'], [38,'SCAR-20'], [2,'Dual Berettas'], [3,'Five-SeveN'],
  [30,'Tec-9'], [36,'P250'], [63,'CZ75-Auto'], [64,'R8'], [17,'MAC-10'], [19,'P90'],
  [23,'MP5-SD'], [24,'UMP-45'], [26,'PP-Bizon'], [33,'MP7'], [34,'MP9'], [25,'XM1014'],
  [27,'MAG-7'], [29,'Sawed-Off'], [35,'Nova'], [14,'M249'], [28,'Negev'],
];
const maxRules = 4;
type Rule = {player:string; definition:number; paint:string; seed:string; wear:string; stickers:string[]};
type Result = {steam_id:string; definition:number; weapons:number; stickers:number; active_tick:number|null};
type Receipt = {
  filename:string; url:string; sky_snapshots:number; rules:Result[]; sha256:string; size_bytes:number;
};
type Props = {
  jobId:string; players:{player_id:string; name:string}[]; selected:string;
  t:(zh:string,en:string)=>string;
};

function blankRule(player:string, definition:number):Rule {
  return {player, definition, paint:'', seed:'0', wear:'0.01', stickers:Array(5).fill('')};
}

function ExportCommand({command, t}: {command:string; t:Props['t']}) {
  const [notice,setNotice]=useState('');
  return <div className="export-command">
    <code>{command}</code>
    <button type="button" aria-label={t('复制','Copy')+' '+command} onClick={async()=>{
      try {
        await navigator.clipboard.writeText(command);
        setNotice(t('已复制','Copied'));
      } catch {
        setNotice(t('请选中指令手动复制','Select the command to copy manually'));
      }
    }}>{t('复制','Copy')}</button>
    {notice && <small role="status">{notice}</small>}
  </div>;
}

export function DemoFileEditor({jobId,players,selected,t}:Props) {
  const roster = players.filter(p => /^[1-9][0-9]{16}$/.test(p.player_id));
  const defaultPlayer = roster.find(p=>p.player_id===selected)?.player_id || roster[0]?.player_id || '';
  const [sky,setSky] = useState('keep'), [color,setColor] = useState('#96b7ff');
  const [gun,setGun] = useState(false);
  const [rules,setRules] = useState(()=>[blankRule(defaultPlayer,7)]);
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [receipt,setReceipt] = useState<Receipt|null>(null);
  const download = useRef<HTMLAnchorElement>(null);
  useEffect(()=>{
    if (receipt) download.current?.scrollIntoView({block:'nearest'});
  },[receipt]);
  const canExport = !busy && (gun || sky !== 'keep') && (!gun || rules.every(rule=>
    roster.some(p=>p.player_id===rule.player) && (Number(rule.paint)>0 || rule.stickers.some(id=>Number(id)>0))));
  function clearResult() {
    setReceipt(null);
    setError('');
  }
  function update(index:number, change:Partial<Rule>) {
    setRules(rules.map((rule,i)=>i===index?{...rule,...change}:rule));
  }
  function addRule() {
    const next = guns.find(([id])=>!rules.some(rule=>rule.definition===id));
    if (!next || rules.length>=maxRules) return;
    clearResult();
    setRules([...rules,blankRule(rules[rules.length-1].player,next[0])]);
  }
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (!canExport) return;
    setBusy(true);
    clearResult();
    try {
      const response = await fetch('/api/jobs/'+encodeURIComponent(jobId)+'/demo-edits', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          sky:sky==='keep'?null:sky==='off'?'off':color.slice(1),
          weapons:gun?rules.map(rule=>({
            steam_id:rule.player,definition:rule.definition,paint:Number(rule.paint),
            seed:rule.paint?Number(rule.seed):0,wear:rule.paint?Number(rule.wear):0.01,
            stickers:rule.stickers.map(Number),
          })):[],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : t('文件参数无效。','Invalid file settings.'));
      setReceipt(data);
    } catch(e) {
      setError(e instanceof Error ? e.message : t('文件导出失败。','Export failed.'));
    } finally { setBusy(false); }
  }
  return <section className="studio-section demo-file-editor">
    <h3>{t('导出游戏录像','Export game recording')}</h3>
    <p>{t('从原始 .dem 生成一份独立副本，可用 CS2 的 playdemo 打开。','Create a separate .dem from the original for playback in CS2.')}</p>
    <form onSubmit={submit} onChange={clearResult}>
      <fieldset disabled={busy}><legend>{t('地图天空','Map sky')}</legend>
        <label>{t('天空实体','Sky entity')}<select value={sky} onChange={e=>setSky(e.target.value)}>
          <option value="keep">{t('保留原貌','Keep recorded sky')}</option>
          <option value="tint">{t('调整色调','Tint sky')}</option>
          <option value="off">{t('关闭天空','Disable sky')}</option>
        </select></label>
        {sky==='tint' && <label>{t('天空色调','Sky tint')}<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>}
      </fieldset>
      <fieldset disabled={busy}><legend>{t('选手装备','Player equipment')}</legend>
        <label><input type="checkbox" disabled={!roster.length} checked={gun} onChange={e=>setGun(e.target.checked)}/>{t('修改枪械外观','Edit weapon appearance')}</label>
        {!roster.length && <small>{t('未找到带 Steam ID 的选手。','No players with Steam IDs found.')}</small>}
        {gun && <>
          <small>{t('装备被其他人拾取后仍保留外观。每种枪型只能设置一次，最多 4 条规则。','Appearance follows the item after pickup. Use a different weapon type for each of up to 4 rules.')}</small>
          <small>{t('每条规则至少填写一项涂装或贴纸 ID，空白保留原样。','Enter a paint or sticker ID for each rule. Blank fields keep the recorded appearance.')}</small>
          {rules.map(({player,definition,paint,seed,wear,stickers},i)=>
            <fieldset key={i}>
              <legend>{t('装备规则','Rule')} {i+1}</legend>
              <label>{t('选手','Player')}<select required value={player} onChange={e=>update(i,{player:e.target.value})}>
                <option value="">{t('选择选手','Choose a player')}</option>
                {roster.map(p=><option key={p.player_id} value={p.player_id}>{p.name}</option>)}
              </select></label>
              <label>{t('枪型','Weapon')}<select value={definition} onChange={e=>update(i,{definition:Number(e.target.value)})}>
                {guns.map(([id,name])=><option key={id} value={id} disabled={rules.some((rule,j)=>j!==i && rule.definition===id)}>{name}</option>)}
              </select></label>
              <label>{t('涂装 ID','Paint kit ID')}<input type="number" min="1" max="65535" step="1" placeholder={t('保留原涂装','Keep paint')} value={paint} onChange={e=>update(i,{paint:e.target.value})}/></label>
              {Number(paint)>0 && <>
                <label>{t('图案模板','Pattern seed')}<input required type="number" min="0" max="1000" value={seed} onChange={e=>update(i,{seed:e.target.value})}/></label>
                <label>{t('磨损','Wear')}<input required type="number" min="0.0000001" max="1" step="any" value={wear} onChange={e=>update(i,{wear:e.target.value})}/></label>
              </>}
              {stickers.map((id,j)=><label key={j}>{t('贴纸槽','Sticker slot')} {j+1}
                <input type="number" min="1" max="65535" step="1" value={id} onChange={e=>update(i,{stickers:stickers.map((v,k)=>k===j?e.target.value:v)})}/></label>)}
              {rules.length>1 && <button type="button" onClick={()=>{clearResult();setRules(rules.filter((_,j)=>j!==i));}}>
                {t('移除规则','Remove rule')} {i+1}
              </button>}
            </fieldset>)}
          {rules.length<maxRules && <button type="button" onClick={addRule}>{t('添加装备规则','Add rule')}</button>}
          {rules.length>1 && <small>{t('逐条写入并回读，全部通过后生成一个副本。','Each rule is verified in turn. One copy is saved only if all succeed.')}</small>}
        </>}
      </fieldset>
      <button type="submit" disabled={!canExport}>{busy?t('正在写入并回读…','Writing and verifying…'):t('生成 .dem 副本','Generate .dem copy')}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {receipt && <div className="export-receipt" aria-live="polite">
      <p>{t('已回读文件','Verified file')} · {(receipt.size_bytes/1048576).toFixed(1)} MiB</p>
      <a ref={download} href={receipt.url} download={receipt.filename}>{t('下载修改后的 .dem','Download edited .dem')}</a>
      <p>{t('放入 CS2 的 game/csgo 目录后，在控制台输入','Place in CS2’s game/csgo folder, then enter in the console')}</p>
      <ExportCommand command={'playdemo '+receipt.filename} t={t}/>
      {receipt.sky_snapshots>0 && <p>{t('天空快照','Sky snapshots')} {receipt.sky_snapshots}</p>}
      {receipt.rules.map(row=><div key={row.definition}>
        <small>{roster.find(p=>p.player_id===row.steam_id)?.name || row.steam_id} · {guns.find(([id])=>id===row.definition)?.[1]}</small>
        <p>{t('涂装枪械','Painted weapons')} {row.weapons} · {t('贴纸槽','Sticker slots')} {row.stickers}</p>
        {row.active_tick!=null && <ExportCommand command={'demo_gototick '+row.active_tick} t={t}/>}
      </div>)}
      <details><summary>{t('副本 SHA-256','Copy SHA-256')}</summary><code>{receipt.sha256}</code></details>
    </div>}
  </section>;
}

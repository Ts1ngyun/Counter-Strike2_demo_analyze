import { useState, type FormEvent } from 'react';

const guns: [number, string][] = [
  [7,'AK-47'], [16,'M4A4'], [60,'M4A1-S'], [9,'AWP'], [1,'Desert Eagle'], [4,'Glock-18'],
  [61,'USP-S'], [32,'P2000'], [8,'AUG'], [10,'FAMAS'], [13,'Galil AR'], [39,'SG 553'],
  [40,'SSG 08'], [11,'G3SG1'], [38,'SCAR-20'], [2,'Dual Berettas'], [3,'Five-SeveN'],
  [30,'Tec-9'], [36,'P250'], [63,'CZ75-Auto'], [64,'R8'], [17,'MAC-10'], [19,'P90'],
  [23,'MP5-SD'], [24,'UMP-45'], [26,'PP-Bizon'], [33,'MP7'], [34,'MP9'], [25,'XM1014'],
  [27,'MAG-7'], [29,'Sawed-Off'], [35,'Nova'], [14,'M249'], [28,'Negev'],
];
type Receipt = {filename:string; url:string; weapons:number; stickers:number; sky_snapshots:number; active_tick:number|null};
type Props = {
  jobId:string; players:{player_id:string; name:string}[]; selected:string;
  t:(zh:string,en:string)=>string;
};

export function DemoFileEditor({jobId,players,selected,t}:Props) {
  const roster = players.filter(p => /^[1-9][0-9]{16}$/.test(p.player_id));
  const [sky,setSky] = useState('keep'), [color,setColor] = useState('#96b7ff');
  const [gun,setGun] = useState(false), [player,setPlayer] = useState(selected || roster[0]?.player_id || '');
  const [definition,setDefinition] = useState(7), [paint,setPaint] = useState(''), [seed,setSeed] = useState('0');
  const [wear,setWear] = useState('0.01'), [stickers,setStickers] = useState<string[]>(Array(5).fill(''));
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [receipt,setReceipt] = useState<Receipt|null>(null);
  const canExport = !busy && (gun || sky !== 'keep') && (!gun || (roster.some(p => p.player_id === player) &&
    (Number(paint) > 0 || stickers.some(id => Number(id) > 0))));
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (!canExport) return;
    setBusy(true); setReceipt(null); setError('');
    try {
      const response = await fetch('/api/jobs/'+encodeURIComponent(jobId)+'/demo-edits', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          sky:sky==='keep'?null:sky==='off'?'off':color.slice(1),
          weapon:gun?{steam_id:player,definition,paint:Number(paint),seed:Number(seed),
            wear:Number(wear),stickers:stickers.map(Number)}:null,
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
    <form onSubmit={submit} onChange={()=>{setReceipt(null);setError('');}}>
      <fieldset disabled={busy}><legend>{t('地图天空','Map sky')}</legend>
        <label>{t('天空实体','Sky entity')}<select value={sky} onChange={e=>setSky(e.target.value)}>
          <option value="keep">{t('保留原貌','Keep recorded sky')}</option>
          <option value="tint">{t('调整色调','Tint sky')}</option>
          <option value="off">{t('关闭天空','Disable sky')}</option>
        </select></label>
        {sky==='tint' && <label>{t('天空色调','Sky tint')}<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>}
      </fieldset>
      <fieldset disabled={busy}><legend>{t('选手装备','Player equipment')}</legend>
        <label><input type="checkbox" checked={gun} onChange={e=>setGun(e.target.checked)}/>{t('修改枪械外观','Edit weapon appearance')}</label>
        {gun && <>
          <label>{t('选手','Player')}<select required value={player} onChange={e=>setPlayer(e.target.value)}>
            <option value="">{t('选择选手','Choose a player')}</option>
            {roster.map(p=><option key={p.player_id} value={p.player_id}>{p.name}</option>)}
          </select></label>
          <label>{t('枪型','Weapon')}<select value={definition} onChange={e=>setDefinition(Number(e.target.value))}>
            {guns.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <small>{t('应用于该选手持有过的匹配枪械，包括之后被其他人拾取的同一把枪。','Applies to matching weapon entities held by this player, including after another player picks them up.')}</small>
          <label>{t('涂装 ID','Paint kit ID')}<input type="number" min="1" max="65535" step="1" placeholder={t('保留原涂装','Keep paint')} value={paint} onChange={e=>setPaint(e.target.value)}/></label>
          {Number(paint)>0 && <>
            <label>{t('图案模板','Pattern seed')}<input required type="number" min="0" max="1000" value={seed} onChange={e=>setSeed(e.target.value)}/></label>
            <label>{t('磨损','Wear')}<input required type="number" min="0.0000001" max="1" step="any" value={wear} onChange={e=>setWear(e.target.value)}/></label>
          </>}
          <small>{t('贴纸填写游戏内的贴纸 ID，空白保留原槽位。','Enter in-game sticker IDs. Leave a slot empty to preserve it.')}</small>
          {stickers.map((id,i)=><label key={i}>{t('贴纸槽','Sticker slot')} {i+1}
            <input type="number" min="1" max="65535" step="1" value={id} onChange={e=>setStickers(stickers.map((v,j)=>j===i?e.target.value:v))}/></label>)}
        </>}
      </fieldset>
      <button type="submit" disabled={!canExport}>{busy?t('正在写入并回读…','Writing and verifying…'):t('生成 .dem 副本','Generate .dem copy')}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {receipt && <div role="status">
      <p>{t('已回读文件','Verified file')} · {t('天空快照','Sky snapshots')} {receipt.sky_snapshots} · {t('涂装枪械','Painted weapons')} {receipt.weapons} · {t('贴纸槽','Sticker slots')} {receipt.stickers}</p>
      <a href={receipt.url} download={receipt.filename}>{t('下载修改后的 .dem','Download edited .dem')}</a>
      <p>{t('放入 CS2 的 game/csgo 目录后，在控制台输入','Place in CS2’s game/csgo folder, then enter in the console')}</p>
      <code>playdemo {receipt.filename}</code>
      {receipt.active_tick!=null && <p>{t('装备观察位置','Inspect equipment at')} <code>demo_gototick {receipt.active_tick}</code></p>}
    </div>}
  </section>;
}

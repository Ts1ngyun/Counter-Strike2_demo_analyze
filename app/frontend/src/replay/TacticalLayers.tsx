import {useState} from 'react';
import {L, type Lang} from '../i18n';
import Icon from '../ui/Icon';

const groups = [
  {id:'base', zh:'基础战术', en:'Tactical', items:[
    ['positions','玩家位置','Player positions'], ['names','姓名','Names'], ['facing','朝向','Facing'],
    ['eliminated','阵亡玩家','Eliminated players'], ['weapon','手持武器','Active weapon'], ['bomb','已下包位置','Planted C4']]},
  {id:'combat', zh:'战斗事件', en:'Combat', items:[
    ['kills','击杀连线','Kill links'], ['damage','伤害位置','Damage locations'], ['shots','开火位置','Shot origins']]},
  {id:'utility', zh:'道具', en:'Utility', items:[
    ['smoke','烟雾弹落点','Smoke origins'], ['flash','闪光爆点','Flash bursts'], ['fire','燃烧区域起点','Fire origins'],
    ['he','高爆手雷爆点','HE bursts'], ['trajectory','实测弹体轨迹','Projectile tracks']]},
  {id:'space', zh:'空间分析', en:'Spatial analysis', items:[
    ['paths','近期移动路径','Recent paths'], ['density','全回合站位密度','Round position density'],
    ['deathHeat','全回合死亡位置','Round death locations']]},
  {id:'analysis', zh:'数据分析', en:'Match data', items:[
    ['economy','开局装备价值','Opening equipment'], ['swing','回合 Swing 事件','Round Swing events']]},
] as const;

export type LayerId = typeof groups[number]['items'][number][0];
export type Layers = Set<LayerId>;
const presets: {id:string; zh:string; en:string; layers:LayerId[]}[] = [
  {id:'basic',zh:'基础回放',en:'Match replay',layers:['positions','facing','names','eliminated','bomb','kills']},
  {id:'tactics',zh:'战术分析',en:'Tactical review',layers:['positions','facing','paths','kills','bomb']},
  {id:'utility',zh:'道具分析',en:'Utility review',layers:['positions','smoke','flash','fire','he','trajectory']},
  {id:'combat',zh:'交战复盘',en:'Engagements',layers:['positions','names','weapon','kills','damage','shots','swing']},
  {id:'economy',zh:'经济分析',en:'Economy review',layers:['positions','weapon','economy','swing']},
];

export function useTacticalLayers() {
  const [layers,set] = useState<Layers>(() => new Set(presets[0].layers));
  const preset = presets.find(p => p.layers.length === layers.size && p.layers.every(k => layers.has(k)))?.id || '';
  function change(keys: LayerId[], enable: boolean) {
    set(previous => {
      const next = new Set(previous);
      for (const key of keys) if (enable) next.add(key); else next.delete(key);
      return next;
    });
  }
  function select(id: string) {
    const next = presets.find(p => p.id === id);
    if (next) set(new Set(next.layers));
  }
  return {layers,preset,change,select};
}

export function TacticalLayers({controls,lang}: {controls:ReturnType<typeof useTacticalLayers>;lang:Lang}) {
  const tr = (zh:string,en:string) => L(zh,en,lang);
  return <aside className="tactical-layers" aria-label={tr('战术图层','Tactical layers')}>
    <h3><Icon name="filter" size={16}/>{tr('战术图层','Tactical layers')}</h3>
    <label className="preset-field">{tr('显示预设','Layer preset')}
      <select aria-label={tr('显示预设','Layer preset')} value={controls.preset} onChange={e => controls.select(e.target.value)}>
        {!controls.preset && <option value="">{tr('自定义','Custom')}</option>}
        {presets.map(p => <option value={p.id} key={p.id}>{tr(p.zh,p.en)}</option>)}
      </select>
    </label>
    {groups.map(group => {
      const keys = group.items.map(item => item[0]);
      const count = keys.filter(k => controls.layers.has(k)).length;
      return <div className="layer-group" key={group.id}>
        <details open={group.id === 'base' || undefined}>
          <summary>{tr(group.zh,group.en)} <small>{count}/{keys.length}</small></summary>
          {group.items.map(([id,zh,en]) => <label key={id}>
            <input type="checkbox" checked={controls.layers.has(id)} onChange={e=>controls.change([id],e.target.checked)}/>
            {tr(zh,en)}</label>)}
        </details>
        <button type="button" className="layer-switch" aria-pressed={count>0} title={tr('整组开关','Toggle group')}
          aria-label={tr('整组切换','Toggle group')+' · '+tr(group.zh,group.en)}
          onClick={()=>controls.change(keys,!count)}><span/></button>
      </div>;
    })}
  </aside>;
}

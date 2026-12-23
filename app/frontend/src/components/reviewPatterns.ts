import type {Lang} from '../i18n';

const patterns:Record<string,[string,string,string,string]>={
  reload_death:['换弹时阵亡','Died while reloading','回看开始换弹前的位置、剩余弹量和最近的掩体。','Review cover, magazine state and the moment the reload began.'],
  utility_death:['持道具时阵亡','Died holding utility','回看切出道具到接敌之间的路线和队友掩护。','Check the route and teammate cover between selecting utility and contact.'],
  multiple_attackers:['受到多人伤害','Damaged by multiple enemies','对照受伤顺序，检查是否同时暴露给不同方向。','Follow the damage sequence and check which angles were exposed.'],
  moving_first_shot:['首枪时移动','Moving on first shot','比较开火前后的地速和武器阈值，复核该次开枪时机。','Compare movement speed around the first shot with its weapon threshold.'],
  blind_event:['片段内出现致盲','Blind event in clip','回看闪光时间、玩家朝向和伤害事件的先后次序。','Check when the blind event occurred relative to facing and incoming damage.'],
  traded:['阵亡后获补枪','Death followed by a trade','回看队友到位时间与两次击杀间隔。','Check the teammate’s timing and the interval between the two deaths.'],
};
export function patternText(code:string,lang:Lang){
  const entry=patterns[code];
  return {label:entry?.[lang==='zh'?0:1] || code,
    cue:entry?.[lang==='zh'?2:3] || (lang==='zh'?'打开对应片段核对事件顺序。':'Open the clip to inspect the event sequence.')};
}

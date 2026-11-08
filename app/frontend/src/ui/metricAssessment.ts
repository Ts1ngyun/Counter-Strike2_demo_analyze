export type Assessment = {tone: 'good' | 'poor' | 'neutral'; label: string};
const directions: Record<string, number> = {
  kpr: 1, dpr: -1, deaths: -1, kd: 1, kill_diff_per_round: 1, damage_diff_per_round: 1, adr_raw: 1, adr_effective: 1, kast_local: 1,
  multi_kill_rate: 1, opening_success: 1, opening_win_rate: 1,
  movement_to_first_shot_ready_rate: 1, shot_low_speed_rate: 1,
};
export function assessValue(id: string, value: unknown, reference: number[], basis: 'match' | 'history', sample = 0, quality = 'derived', coverage: number | null = 1): Assessment {
  if (typeof value !== 'number' || !Number.isFinite(value)) return {tone:'neutral',label:'数据未知'};
  if (!directions[id]) return {tone:'neutral',label:'描述性指标，不评价好坏'};
  if (quality === 'estimated' || quality === 'unknown' || coverage === null || coverage < 1) return {tone:'neutral',label:'数据不完整或属于估计，不作颜色评价'};
  const values = reference.filter(Number.isFinite).sort((a,b)=>a-b);
  if (sample < 12 || values.length < (basis === 'match' ? 8 : 5)) return {tone:'neutral',label:'参考样本不足'};
  const quantile = (p:number) => {const n=(values.length-1)*p,i=Math.floor(n);return values[i]+(values[Math.min(i+1,values.length-1)]-values[i])*(n-i)};
  const low=quantile(.25),high=quantile(.75),source=basis==='match'?'本场玩家':'个人历史';
  if (low === high || (value >= low && value <= high)) return {tone:'neutral',label:`处于${source}中间范围`};
  const better=(value>high ? 1 : -1)*directions[id]>0;
  return {tone:better?'good':'poor',label:`相对${source}${better?'较好':'偏低'}；按四分位比较，不代表职业水平`};
}
export function sameMetricScope(a: Record<string,any>, b:Record<string,any>) {
  const strip=(s:Record<string,any>)=>Object.entries(s||{}).filter(([k])=>k!=='player_id').sort(([a],[b])=>a.localeCompare(b));
  return JSON.stringify(strip(a))===JSON.stringify(strip(b));
}

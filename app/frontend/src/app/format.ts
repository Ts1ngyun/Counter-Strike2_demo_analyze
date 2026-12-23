import {tr} from '../i18n';
export type Obj = Record<string, any>;

export type Metric = {
  metric_id: string;
  module_id?: string;
  value: number | null;
  unit: string;
  quality: string;
  coverage: number | null;
  numerator: number | null;
  denominator: number | null;
  eligible_count: number;
  evaluated_count: number;
  unknown_count: number;
  excluded_count: number;
  scope: Obj;
  definition?: Obj;
  parameter_snapshot?: Obj;
  evidence_refs?: string[];
  evidence_count?: number;
  damage_sample?: {evidence_id: string; round_id: string; tick: number};
  quantile_sample?: {evidence_id: string; round_id: string; tick: number};
  aggregation?: string;
  demo_count?: number;
  unavailable_demos?: number;
  limitations?: string[];
  sample_unit?: string;
};

export type Job = {
  identity_status?: string;
  analysis_count?: number;
  id: string;
  demo_hash: string;
  filename: string;
  status: string;
  stage: string;
  detail?: string | null;
  error?: string | null;
  created: number;
  updated: number;
  map_name?: string | null;
  patch_version?: string | null;
};

export type Result = {
  job_id: string;
  demo: Obj;
  players: Obj[];
  rounds: Obj[];
  round_coverage?: {status: 'partial' | 'continuous' | 'unknown'; recorded: number; first?: number; last?: number; gaps?: number[][]};
  modules: Record<string, Obj>;
  config: {modules: string[]; parameters: Obj; players: string[]};
  performance: Obj;
  limitations?: string[];
  capabilities?: Obj;
  fields?: Obj;
  contract_version?: number;
};

export type RoundStatRow = {
  round_id: string;
  player_id: string;
  team: number | null;
  values: Obj;
  metrics: Metric[];
};

export type RoundStatsResponse = {schema_version: number; total: number; rows: RoundStatRow[]};

export const statusTextMap: Record<string, string> = {
  planned: '规划中',
  queued: '排队中',
  running: '分析中',
  succeeded: '完成',
  partial: '部分可用',
  unsupported: '数据不支持',
  failed: '失败',
  cancelled: '已取消',
};

export const qualityTextMap: Record<string, string> = {
  observed: '观测事实',
  derived: '计算得出',
  estimated: '估计值',
  unknown: '暂不可用',
};

export const phaseTextMap: Record<string, string> = {
  official: '正式回合',
  warmup: '热身',
  knife: '拼刀回合',
  restart: '重开',
  incomplete: '不完整',
  unscored: '未计分',
  score_unknown: '比分未知',
  score_reset: '比分回退',
  score_ambiguous: '比分不一致',
};

const reasonText: Record<string, string> = {
  warmup: '热身阶段，不进入统计。',
  knife: '回合内只有近战武器攻击，判定为拼刀回合（如开局拼刀选边），不进入统计。',
  restart: '比赛重开，不进入统计。',
  incomplete: '回合边界或录像数据不完整。',
  unscored: '没有让最终比分增加，未计分。',
  score_unknown: '比分记录缺失或冲突，无法确认是否计分。',
  score_reset: '比分出现回退，不能按正常回合计分。',
  score_ambiguous: '比分变化超过 1 分，无法确认归属。',
};

const ENGLISH: Record<string, string> = {
  '规划中': 'Planned',
  '排队中': 'Queued',
  '分析中': 'Analysing',
  '完成': 'Complete',
  '部分可用': 'Partial',
  '数据不支持': 'Not supported by data',
  '失败': 'Failed',
  '已取消': 'Cancelled',
  '观测事实': 'Observed',
  '计算得出': 'Derived',
  '估计值': 'Estimated',
  '暂不可用': 'Unavailable',
  '正式回合': 'Official',
  '热身': 'Warmup',
  '拼刀回合': 'Knife round',
  '重开': 'Restart',
  '不完整': 'Incomplete',
  '未计分': 'Unscored',
  '比分未知': 'Score unknown',
  '比分回退': 'Score reset',
  '比分不一致': 'Score mismatch',
  '热身阶段，不进入统计。': 'Warmup, not included in statistics.',
  '回合内只有近战武器攻击，判定为拼刀回合（如开局拼刀选边），不进入统计。': 'Only melee attacks in this round, so it counts as a knife round and is not included.',
  '比赛重开，不进入统计。': 'Match restart, not included in statistics.',
  '回合边界或录像数据不完整。': 'Round boundaries or demo data are incomplete.',
  '没有让最终比分增加，未计分。': 'The final score did not increase, so this round is unscored.',
  '比分记录缺失或冲突，无法确认是否计分。': 'Score records are missing or conflicting.',
  '比分出现回退，不能按正常回合计分。': 'The score went backwards, so this round cannot be scored normally.',
  '比分变化超过 1 分，无法确认归属。': 'The score changed by more than one, so the round cannot be attributed.',
  '秒': 's',
  '次': 'count',
  '伤害 / 回合': 'damage / round',
  '生命值': 'HP',
  '次 / 回合': 'per round',
  '次 / 开火': 'per shot',
  '距离单位': 'units',
  '回合参与': 'Round participation',
  '伤害事件': 'Damage event',
  '交战片段': 'Engagement clip',
  '击杀前瞄准': 'Pre-kill aim',
  '连续射击轨迹': 'Spray trajectory',
  '头线几何': 'Head-line geometry',
  '停步 / 开枪': 'Stop / shot',
  '移动后首枪': 'First shot after moving',
  '连续射击': 'Spray',
  '闪光': 'Flash',
  '闪光复盘': 'Flash review',
  '这一回合的击杀、存活和补枪条件进入了基础统计。': 'This round counted toward kills, survival and trades in basic stats.',
  '记录到一次伤害事件，相关状态通过了该模块的一致性检查。': 'A damage event whose state passed this module consistency check.',
  '击杀前窗口采样足够，进入上下瞄准变化的计算。': 'The pre-kill window has enough samples for the vertical aim change.',
  '连续射击片段采样足够，进入瞄准方向描述。': 'The spray has enough samples for the aim description.',
  '几何条件满足，进入实验头线估计。': 'Geometry conditions met for the experimental head-line estimate.',
  '开枪瞬间的速度状态满足该片段的计算条件。': 'Speed at the shot meets the conditions for this clip.',
  '移动后第一次开枪的状态满足该片段的计算条件。': 'The first shot after moving meets the conditions for this clip.',
  '连续射击片段满足最少弹数与姿态条件。': 'The spray meets the minimum shots and pose conditions.',
  '闪光与致盲记录通过唯一配对检查。': 'Flash and blind records passed the unique pairing check.',
  '闪光引爆与受影响记录进入逐颗复盘。': 'Detonation and affected players are included in the per-flash review.',
};
const localized = (text: string) => tr(text, ENGLISH[text] || text);

export function statusText(status: string): string {
  return localized(statusTextMap[status] || status);
}

export function statusTone(status: string): string {
  if (['succeeded', 'observed', 'ready', 'in_band', 'reasonable'].includes(status)) return 'ok';
  if (['partial', 'estimated', 'ambiguous', 'unreviewed', 'uncertain'].includes(status)) return 'warn';
  if (['failed', 'moving', 'problem'].includes(status)) return 'danger';
  if (['running', 'queued'].includes(status)) return 'info';
  if (['derived'].includes(status)) return 'accent';
  return 'neutral';
}

export function qualityText(quality: string): string {
  return localized(qualityTextMap[quality] || quality);
}

export function phaseText(phase: string): string {
  return localized(phaseTextMap[phase] || phase);
}

export function exclusionText(reason: string | null | undefined): string {
  if (!reason) return tr('没有给出排除原因。', 'No exclusion reason was given.');
  return reasonText[reason] ? localized(reasonText[reason]) : tr('排除原因：' + reason + '。', 'Excluded: ' + reason + '.');
}

export function formatBytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 ** 2) return (value / 1024).toFixed(1) + ' KiB';
  if (value < 1024 ** 3) return (value / 1024 ** 2).toFixed(1) + ' MiB';
  return (value / 1024 ** 3).toFixed(2) + ' GiB';
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('zh-CN', {maximumFractionDigits: digits, minimumFractionDigits: 0});
}

export function unitLabel(unit: string | undefined): string {
  const map: Record<string, string> = {
    seconds: '秒',
    ratio: '%',
    count: '次',
    degrees: '°',
    'hp/round': '伤害 / 回合',
    'hp': '生命值',
    'per_round': '次 / 回合',
    'kills/death': '',
    'events/fire': '次 / 开火',
    units: '距离单位',
  };
  return unit ? localized(map[unit] || '') : '';
}

export function formatFixed(value: number | null | undefined, digits: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('zh-CN', {minimumFractionDigits: digits, maximumFractionDigits: digits});
}

export function coverageText(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return tr('覆盖率未知', 'Coverage unknown');
  if (value >= 1) return tr('全部样本可计算', 'All samples computable');
  if (value < 1 && value * 100 >= 99.95) return tr('可计算样本不足 100%', 'Slightly under 100% computable');
  return tr('约 ' + formatNumber(value * 100, 1) + '% 的样本可计算', 'About ' + formatNumber(value * 100, 1) + '% of samples computable');
}

export function coverageChipText(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return tr('覆盖率未知', 'Coverage unknown');
  if (value >= 1) return tr('覆盖 100%', 'Coverage 100%');
  if (value * 100 >= 99.95) return tr('覆盖 <100%', 'Coverage <100%');
  return tr('覆盖 ' + formatNumber(value * 100, 1) + '%', 'Coverage ' + formatNumber(value * 100, 1) + '%');
}

export type MetricDisplay = {text: string; suffix: string; unavailable: string | null};

export function metricDisplay(metric: Metric | null | undefined): MetricDisplay {
  if (!metric) return {text: tr('暂无数据', 'No data'), suffix: '', unavailable: tr('没有这项数据。', 'This data is not available.')};
  const value = metric.value;
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    let reason = tr('当前数据不足，暂时算不出。', 'Not enough data to compute this yet.');
    if (metric.denominator === 0) reason = tr('没有符合条件的样本，因此不能算成 0。', 'No eligible samples, so this cannot be treated as 0.');
    else if (metric.evaluated_count === 0) reason = tr('没有可可靠计算的样本。', 'No samples can be computed reliably.');
    else if (metric.unknown_count > 0) reason = tr('有 ' + metric.unknown_count + ' 项数据无法确认，这一项暂不计算。', metric.unknown_count + ' item(s) could not be confirmed, so this is not computed.');
    else if (metric.quality === 'unknown') reason = tr('这项数据无法可靠计算。', 'This cannot be computed reliably.');
    return {text: tr('暂无数据', 'No data'), suffix: '', unavailable: reason};
  }
  if (metric.unit === 'ratio' && metric.metric_id !== 'kd') {
    return {text: formatNumber(value * 100, 1), suffix: '%', unavailable: null};
  }
  if (metric.unit === 'pp/round') return {text:(value>0?'+':'')+formatNumber(value,2),suffix:' pp',unavailable:null};
  if (metric.unit === 'index') return {text:formatFixed(value,2),suffix:'',unavailable:null};
  if (metric.unit === 'degrees') return {text: formatNumber(value, 1), suffix: '°', unavailable: null};
  if (metric.unit === 'seconds' || metric.unit === 'second') return {text: formatNumber(value, 2), suffix: tr(' 秒', ' s'), unavailable: null};
  if (metric.unit === 'units') return {text: formatNumber(value, 0), suffix: tr(' 单位', ' units'), unavailable: null};
  if (metric.metric_id === 'kd' || metric.unit === 'kills/death') return {text: formatFixed(value, 2), suffix: '', unavailable: null};
  if (metric.unit === 'per_round') return {text: formatFixed(value, 2), suffix: '', unavailable: null};
  if (metric.unit === 'hp/round') return {text: formatNumber(value, 1), suffix: '', unavailable: null};
  if (metric.unit === 'hp') return {text: formatNumber(value, 0), suffix: '', unavailable: null};
  if (metric.unit === 'events/fire') return {text: formatNumber(value, 3), suffix: '', unavailable: null};
  if (metric.unit === 'count') return {text: formatNumber(value, 0), suffix: '', unavailable: null};
  if (!metric.unit) return {text: formatNumber(value, 2), suffix: '', unavailable: null};
  return {text: formatNumber(value, 2), suffix: ' ' + metric.unit, unavailable: null};
}

export function formatDate(timestamp: number | undefined, withTime = true): string {
  if (!timestamp) return tr('时间未知', 'Time unknown');
  const date = new Date(timestamp * 1000);
  return date.toLocaleString(tr('zh-CN', 'en-US'), {year: 'numeric', month: '2-digit', day: '2-digit', hour: withTime ? '2-digit' : undefined, minute: withTime ? '2-digit' : undefined});
}

export function roundName(round: Obj | undefined): string {
  if (!round) return '全部回合';
  return (round.round_id || '回合') + ' · ' + phaseText(round.phase);
}

const evidenceKindNames: Record<string, string> = {
  round_stats: '回合参与',
  round_swing: 'Round Swing',
  damage: '伤害事件',
  combat_review: '交战片段',
  kill_aim: '击杀前瞄准',
  view_trajectory: '连续射击轨迹',
  head_geometry: '头线几何',
  stop_shooting: '停步 / 开枪',
  movement_to_first_shot: '移动后首枪',
  recoil_control: '连续射击',
  flash: '闪光',
  flash_review: '闪光复盘',
};

export function evidenceKindText(kind: string | undefined): string {
  if (!kind) return tr('证据', 'Evidence');
  return evidenceKindNames[kind] ? localized(evidenceKindNames[kind]) : tr('证据记录', 'Evidence record');
}

const evidenceReasonPlain: Record<string, string> = {
  round_stats: '这一回合的击杀、存活和补枪条件进入了基础统计。',
  damage: '记录到一次伤害事件，相关状态通过了该模块的一致性检查。',
  kill_aim: '击杀前窗口采样足够，进入上下瞄准变化的计算。',
  view_trajectory: '连续射击片段采样足够，进入瞄准方向描述。',
  head_geometry: '几何条件满足，进入实验头线估计。',
  stop_shooting: '开枪瞬间的速度状态满足该片段的计算条件。',
  movement_to_first_shot: '移动后第一次开枪的状态满足该片段的计算条件。',
  recoil_control: '连续射击片段满足最少弹数与姿态条件。',
  flash: '闪光与致盲记录通过唯一配对检查。',
  flash_review: '闪光引爆与受影响记录进入逐颗复盘。',
};

export function evidenceReasonText(row: Obj | null | undefined): string {
  if (!row) return tr('没有可用说明。', 'No description available.');
  return evidenceReasonPlain[row.kind] ? localized(evidenceReasonPlain[row.kind]) : tr('这条记录通过了该模块的纳入检查。', 'This record passed the module inclusion check.');
}

export function teamName(team: number | null | undefined): string {
  if (team === 2) return tr('阵营 2（T）', 'Side 2 (T)');
  if (team === 3) return tr('阵营 3（CT）', 'Side 3 (CT)');
  return tr('阵营未知', 'Side unknown');
}

export function sameScope(scope: Obj, filters: Obj): boolean {
  return Object.entries(filters).every(([key, value]) => !value || scope[key] === value);
}

export function unique<T>(values: T[]): T[] {
  return Array.from(new Set(values));
}
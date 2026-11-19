import React, {createContext, useContext, useEffect, useMemo, useState} from 'react';

export type Lang = 'zh' | 'en';
const KEY = 'cs2.language.v1';

type Dict = Record<string, string>;
const en: Dict = {
  'nav.matches': 'Matches', 'nav.analysis': 'Match analysis', 'nav.profiles': 'Archive',
  'nav.replay': 'Offline replay', 'nav.jobs': 'Jobs',
  'nav.matches.hint': 'Import, queue and match dossier', 'nav.analysis.hint': 'Players, sides and abilities',
  'nav.profiles.hint': 'Saved players and trends', 'nav.replay.hint': '2D replay and map workspace',
  'nav.jobs.hint': 'Background analysis and storage',
  'app.title': 'CS2 Demo Lab', 'app.local': 'Runs locally', 'app.localNote': 'No uploads · offline analysis',
  'common.settings': 'Settings', 'common.close': 'Close', 'common.cancel': 'Cancel', 'common.save': 'Save',
  'common.retry': 'Retry', 'common.refresh': 'Refresh', 'common.loading': 'Loading…', 'common.unknown': 'Unknown',
  'common.noData': 'No data', 'common.all': 'All', 'common.both': 'Both sides', 'common.t': 'T side', 'common.ct': 'CT side',
  'common.more': 'Details', 'common.evidence': 'Evidence', 'common.export': 'Export', 'common.search': 'Search',
  'common.clear': 'Clear', 'common.apply': 'Apply', 'common.back': 'Back', 'common.open': 'Open',
  'common.player': 'Player', 'common.players': 'Players', 'common.match': 'Match', 'common.matches': 'Matches',
  'common.map': 'Map', 'common.round': 'Round', 'common.rounds': 'Rounds', 'common.score': 'Score',
  'common.team': 'Team', 'common.avg': 'Average', 'common.total': 'Total', 'common.sample': 'Sample',
  'common.coverage': 'Coverage', 'common.estimated': 'Estimate', 'common.experimental': 'Experimental',
  'common.notOfficial': 'Not official', 'common.version': 'Version', 'common.source': 'Source',
  'common.language': 'Language', 'common.theme': 'Theme', 'common.display': 'Display', 'common.about': 'About',
  'common.chinese': '中文', 'common.english': 'English',
  'status.succeeded': 'Complete', 'status.partial': 'Partially available', 'status.running': 'Analyzing',
  'status.queued': 'Queued', 'status.failed': 'Failed', 'status.cancelled': 'Cancelled',
  'status.unsupported': 'Unsupported', 'status.planned': 'Planned',
  'quality.observed': 'Observed', 'quality.derived': 'Derived', 'quality.estimated': 'Estimated', 'quality.unknown': 'Unavailable',
  'settings.title': 'Settings', 'settings.eyebrow': 'Preferences',
  'settings.themeTitle': 'Theme', 'settings.themeHint': 'Backgrounds, panels, buttons, text and charts all change.',
  'settings.languageTitle': 'Language', 'settings.languageHint': 'The interface, metric names, explanations and chart labels switch together.',
  'settings.displayTitle': 'Display & reading', 'settings.displayHint': 'Type, density, motion and technical detail are separate settings.',
  'settings.aboutTitle': 'About & sources', 'settings.aboutHint': 'Formulas, versions, licenses and the limits of what this data can say.',
  'settings.motion': 'Motion', 'settings.motionSystem': 'Follow system', 'settings.motionReduce': 'Reduce motion',
  'settings.density': 'Density', 'settings.comfortable': 'Comfortable', 'settings.compact': 'Compact',
  'settings.background': 'Background image', 'settings.backgroundHint': 'Stored in this browser only. Softening is applied when the image is imported.',
  'settings.reading': 'Data display', 'settings.fullCoverage': 'Show all coverage',
  'settings.sampleDetails': 'Show sample details', 'settings.methodNotes': 'Show method notes',
  'settings.qualityLabels': 'Show all quality labels', 'settings.technicalDetails': 'Show technical details',
  'settings.moduleStatus': 'Show module status',
  'settings.restore': 'Restore defaults', 'settings.done': 'Done',
  'settings.theme.signal': 'Industrial · default', 'settings.theme.signalHint': 'Signal yellow · black · paper',
  'settings.theme.daylight': 'Daylight', 'settings.theme.daylightHint': 'Porcelain · graphite · blue',
  'settings.theme.midnight': 'Midnight', 'settings.theme.midnightHint': 'Charcoal · silver · sky blue',
  'settings.theme.sepia': 'Reading sepia', 'settings.theme.sepiaHint': 'Warm paper · umber · olive gold',
  'settings.theme.frost': 'Cold blue', 'settings.theme.frostHint': 'Cold white · ice panel · cobalt',
  'settings.fontNote': 'Body text defaults to 18px.',
  'analysis.title': 'Match analysis', 'analysis.eyebrow': 'Match ledger',
  'analysis.pickPlayer': 'Choose a player', 'analysis.noResult': 'Choose a finished match first',
  'analysis.leftNav': 'Analysis sections', 'analysis.overview': 'Overview', 'analysis.abilities': 'Abilities',
  'analysis.aim': 'Aim', 'analysis.stop': 'Counter-strafe', 'analysis.spray': 'Spray', 'analysis.flash': 'Flash',
  'analysis.heatmap': 'Heatmap', 'analysis.awards': 'Awards',
  'analysis.basic': 'Core performance', 'analysis.abilityIntro': 'Expand a group for its sub-metrics.',
  'analysis.noSkillScore': 'Expand a metric for its definition and basis.',
  'analysis.aimHint': 'Aim change around kills. Smaller movement does not prove better crosshair placement.',
  'analysis.stopHint': 'Speed state around the first shot after movement. A reference rule, not a hit guarantee.',
  'analysis.sprayHint': 'Observed view movement during a burst. No recoil-accuracy score is produced.',
  'analysis.flashHint': 'Native blind events are authoritative. Estimated state changes are labelled; missing native events stay unknown.',
  'analysis.heatmapHint': 'A Gaussian density rendering of real event positions. Smoothing is visualisation, not a reconstructed path.',
  'analysis.evidenceHint': 'Evidence tables live in Offline replay now. Open a row there to keep job, round, player and tick together.',
  'analysis.openReplay': 'Open evidence in replay', 'analysis.roundScope': 'Scope',
  'analysis.allRounds': 'All rounds', 'analysis.oneRound': 'One round', 'analysis.sideBasis': 'Actual side',
  'analysis.mvp': 'MVP', 'analysis.liability': 'Liability', 'analysis.awardRule': 'Combines Rating and Swing; not an official award.',
  'analysis.notEnough': 'Not enough complete inputs to rank.', 'analysis.excluded': 'Excluded',
  'analysis.firepower': 'Firepower', 'analysis.entrying': 'Entrying', 'analysis.trading': 'Trading',
  'analysis.opening': 'Opening', 'analysis.closing': 'Closing', 'analysis.sniping': 'Sniping', 'analysis.utility': 'Utility',
  'analysis.rating': 'Rating & Swing', 'analysis.groupHint': 'Expand to see sub-metrics',
  'analysis.bothSidesNote': 'Both sides are combined; rates use combined counts.',
  'analysis.unknownSide': 'This module cannot be split by side in this report.',
  'profiles.title': 'Archive', 'profiles.eyebrow': 'Local player archive',
  'profiles.pick': 'Choose an archive', 'profiles.new': 'New archive', 'profiles.name': 'Archive name',
  'profiles.note': 'Note (optional)', 'profiles.create': 'Create archive', 'profiles.rename': 'Rename or edit note',
  'profiles.selectPlayer': 'Choose a player', 'profiles.performance': 'Performance', 'profiles.matches': 'Matches',
  'profiles.abilities': 'Abilities', 'profiles.collect': 'Add matches', 'profiles.collectHint': 'Save the current match or batch-add finished analyses. The same match and SteamID never double-count.',
  'profiles.currentMatch': 'Current match', 'profiles.batch': 'Batch add', 'profiles.manage': 'Manage archive',
  'profiles.history': 'History & hidden', 'profiles.export': 'Export archive JSON', 'profiles.refresh': 'Fill missing data',
  'profiles.oldSnapshot': 'This snapshot predates ability groups. Re-open the source job or use “Fill missing data”.',
  'profiles.unique': 'One archive, match and player counts once.', 'profiles.noProfiles': 'No archive yet. Create one to keep players across matches.',
  'profiles.saved': 'Saved', 'profiles.updated': 'New version saved', 'profiles.already': 'Already saved — no double count',
  'replay.title': 'Replay', 'replay.eyebrow': 'Round replay',
  'replay.2d': '2D replay', 'replay.spatial': 'Map workspace', 'replay.3d': '3D replay',
  'replay.events': 'Round events', 'replay.evidence': 'Evidence', 'replay.evidenceHint': 'Evidence appears when opened.',
  'replay.panel': 'Panel', 'replay.play': 'Play', 'replay.pause': 'Pause', 'replay.speed': 'Speed',
  'replay.floor': 'Floor', 'replay.players': 'Players', 'replay.bookmarks': 'Bookmarks',
  'replay.calibration': 'Local map calibration', 'replay.openEvidence': 'Locate in replay',
  'replay.noEvidence': 'No evidence rows match these filters.', 'replay.loadEvidence': 'Load evidence',
  'jobs.title': 'Jobs', 'jobs.eyebrow': 'Local pipeline',
  'overview.title': 'Matches', 'overview.eyebrow': 'Local match dossier',
  'entrance.skip': 'Skip', 'entrance.enter': 'Enter analysis', 'entrance.note': 'Local files · match dossier · replay',
  'entrance.kicker': 'A LOCAL MATCH LEDGER', 'entrance.headline': 'Every round,', 'entrance.headline2': 'worth another look.',
  'entrance.body': 'Your demos stay on this machine. Read the match, the players and the evidence behind every number.',
  'about.version': 'Application & algorithm versions', 'about.licenses': 'Licenses',
  'about.rating': 'Rating 2.0 estimate', 'about.swing': 'Experimental Round Swing', 'about.awards': 'MVP / liability rule',
  'about.why': 'Why not Rating 3.0', 'about.limits': 'Known limits',
};
const zh: Dict = {
  'nav.matches': '比赛库', 'nav.analysis': '对局分析', 'nav.profiles': '档案集', 'nav.replay': '离线回放', 'nav.jobs': '任务队列',
  'nav.matches.hint': '导入、队列与比赛卷宗', 'nav.analysis.hint': '玩家、阵营与能力', 'nav.profiles.hint': '跨场表现与趋势',
  'nav.replay.hint': '2D 回放与地图工作区', 'nav.jobs.hint': '后台分析与存储',
  'app.title': 'CS2 Demo Lab', 'app.local': '仅在本机运行', 'app.localNote': '不上传录像 · 可离线分析',
  'common.settings': '设置', 'common.close': '关闭', 'common.cancel': '取消', 'common.save': '保存', 'common.retry': '重试',
  'common.refresh': '刷新', 'common.loading': '正在载入…', 'common.unknown': '未知', 'common.noData': '暂无数据',
  'common.all': '全部', 'common.both': '双方', 'common.t': 'T 方', 'common.ct': 'CT 方', 'common.more': '详情',
  'common.evidence': '证据', 'common.export': '导出', 'common.search': '搜索', 'common.clear': '清除', 'common.apply': '应用',
  'common.back': '返回', 'common.open': '打开', 'common.player': '玩家', 'common.players': '玩家', 'common.match': '比赛',
  'common.matches': '比赛', 'common.map': '地图', 'common.round': '回合', 'common.rounds': '回合', 'common.score': '比分',
  'common.team': '队伍', 'common.avg': '平均', 'common.total': '合计', 'common.sample': '样本', 'common.coverage': '覆盖',
  'common.estimated': '估算', 'common.experimental': '实验', 'common.notOfficial': '非官方', 'common.version': '版本',
  'common.source': '来源', 'common.language': '语言', 'common.theme': '主题', 'common.display': '显示', 'common.about': '关于',
  'common.chinese': '中文', 'common.english': 'English',
  'status.succeeded': '完成', 'status.partial': '部分可用', 'status.running': '分析中', 'status.queued': '排队中',
  'status.failed': '失败', 'status.cancelled': '已取消', 'status.unsupported': '数据不支持', 'status.planned': '规划中',
  'quality.observed': '观测事实', 'quality.derived': '计算得出', 'quality.estimated': '估计值', 'quality.unknown': '暂不可用',
  'settings.title': '设置', 'settings.eyebrow': '偏好', 'settings.themeTitle': '主题',
  'settings.themeHint': '背景、面板、按钮、文字与图表一起改变。',
  'settings.languageTitle': '语言', 'settings.languageHint': '导航、指标、说明与图表标签一起切换。',
  'settings.displayTitle': '显示与阅读', 'settings.displayHint': '字号、密度、动效和技术信息各自独立。',
  'settings.aboutTitle': '关于与来源', 'settings.aboutHint': '公式、版本、许可证，以及这些数据能说明和不能说明的边界。',
  'settings.motion': '动态效果', 'settings.motionSystem': '跟随系统', 'settings.motionReduce': '减少动态',
  'settings.density': '信息密度', 'settings.comfortable': '舒适', 'settings.compact': '紧凑',
  'settings.background': '背景图片', 'settings.backgroundHint': '只保存在当前浏览器；柔化在导入时写入像素。',
  'settings.reading': '数据展示', 'settings.fullCoverage': '显示全部覆盖率', 'settings.sampleDetails': '显示样本明细',
  'settings.methodNotes': '显示方法说明', 'settings.qualityLabels': '显示全部质量标签', 'settings.technicalDetails': '显示技术信息',
  'settings.moduleStatus': '显示模块状态', 'settings.restore': '恢复默认', 'settings.done': '完成',
  'settings.theme.signal': '工业黄黑 · 默认', 'settings.theme.signalHint': '信号黄 · 炭黑 · 纸白',
  'settings.theme.daylight': '日光', 'settings.theme.daylightHint': '瓷白 · 石墨 · 蓝',
  'settings.theme.midnight': '暗色', 'settings.theme.midnightHint': '炭黑 · 银灰 · 天蓝',
  'settings.theme.sepia': '米色电子书', 'settings.theme.sepiaHint': '暖纸 · 深褐 · 橄榄金',
  'settings.theme.frost': '冷白蓝', 'settings.theme.frostHint': '冷白 · 冰蓝面板 · 钴蓝',
  'settings.fontNote': '正文默认 18px。',
  'analysis.title': '对局分析', 'analysis.eyebrow': '比赛账本', 'analysis.pickPlayer': '选择玩家',
  'analysis.noResult': '先选择一场已完成的比赛', 'analysis.leftNav': '分析导航', 'analysis.overview': '概览',
  'analysis.abilities': '能力', 'analysis.aim': '瞄准', 'analysis.stop': '急停', 'analysis.spray': '连射',
  'analysis.flash': '闪光', 'analysis.heatmap': '热力', 'analysis.awards': '奖项',
  'analysis.basic': '核心表现', 'analysis.abilityIntro': '展开能力组查看细分指标。',
  'analysis.noSkillScore': '展开指标可看定义与口径。',
  'analysis.aimHint': '击杀前后的视角变化。角度小不等于预瞄正确。',
  'analysis.stopHint': '移动后第一次开枪附近的速度状态；是参考规则，不保证命中。',
  'analysis.sprayHint': '连射期间观测到的视角变化；不生成压枪准度分数。',
  'analysis.flashHint': '原生致盲事件优先；状态推导标为估计，缺失原生事件保持未知。',
  'analysis.heatmapHint': '真实事件位置的高斯密度渲染；平滑是可视化，不是实际轨迹。',
  'analysis.evidenceHint': '证据明细已迁到离线回放。打开任一行会同时保留 job、回合、玩家与 tick。',
  'analysis.openReplay': '在回放中查看证据', 'analysis.roundScope': '范围', 'analysis.allRounds': '全部回合',
  'analysis.oneRound': '单回合', 'analysis.sideBasis': '按实际阵营', 'analysis.mvp': 'MVP',
  'analysis.liability': '背锅位', 'analysis.awardRule': '综合 Rating 与 Swing；不是官方评选。',
  'analysis.notEnough': '完整输入不足，暂不排名。', 'analysis.excluded': '未参与排名',
  'analysis.firepower': '火力', 'analysis.entrying': '突破', 'analysis.trading': '补枪', 'analysis.opening': '首杀',
  'analysis.closing': '残局', 'analysis.sniping': '狙击', 'analysis.utility': '道具', 'analysis.rating': '评分与 Swing',
  'analysis.groupHint': '展开查看子指标', 'analysis.bothSidesNote': '双方合并统计；比率按合计计算。',
  'analysis.unknownSide': '本报告的这个模块无法按实际阵营拆分。',
  'profiles.title': '档案集', 'profiles.eyebrow': '本地玩家档案', 'profiles.pick': '选择档案集', 'profiles.new': '新建档案集',
  'profiles.name': '档案名称', 'profiles.note': '备注（可选）', 'profiles.create': '创建档案', 'profiles.rename': '修改名称与备注',
  'profiles.selectPlayer': '选择玩家', 'profiles.performance': '表现', 'profiles.matches': '比赛', 'profiles.abilities': '能力',
  'profiles.collect': '收录比赛', 'profiles.collectHint': '收录当前比赛或批量收录已完成分析。同场同 SteamID 不会重复累计。',
  'profiles.currentMatch': '当前比赛', 'profiles.batch': '批量收录', 'profiles.manage': '管理档案', 'profiles.history': '历史与隐藏',
  'profiles.export': '导出档案 JSON', 'profiles.refresh': '补全缺失数据',
  'profiles.oldSnapshot': '旧快照不含能力组。可打开原任务重收录，或使用“补全缺失数据”。',
  'profiles.unique': '同一档案、同一比赛与玩家只计一次。', 'profiles.noProfiles': '还没有档案。新建一份，把玩家跨场记录下来。',
  'profiles.saved': '已保存', 'profiles.updated': '已保存新版本', 'profiles.already': '已收录，无重复计数',
  'replay.title': '回放', 'replay.eyebrow': '回合回放', 'replay.2d': '2D 回放', 'replay.spatial': '地图工作区',
  'replay.3d': '3D 回放',
  'replay.events': '回合事件', 'replay.evidence': '证据', 'replay.evidenceHint': '展开后显示证据。',
  'replay.panel': '面板', 'replay.play': '播放', 'replay.pause': '暂停', 'replay.speed': '倍速', 'replay.floor': '楼层',
  'replay.players': '玩家', 'replay.bookmarks': '书签', 'replay.calibration': '本地底图校准',
  'replay.openEvidence': '在回放中定位', 'replay.noEvidence': '没有符合筛选的证据。', 'replay.loadEvidence': '加载证据',
  'jobs.title': '任务队列', 'jobs.eyebrow': '本地流水线', 'overview.title': '比赛库', 'overview.eyebrow': '本地比赛卷宗',
  'entrance.skip': '跳过', 'entrance.enter': '进入分析', 'entrance.note': '本地文件 · 比赛卷宗 · 回放',
  'entrance.kicker': '一份本地比赛账本', 'entrance.headline': '每一回合，', 'entrance.headline2': '都值得再看一遍。',
  'entrance.body': '比赛留在本机。读比赛、读玩家，也读每个数字背后的证据。',
  'about.version': '应用与算法版本', 'about.licenses': '许可证', 'about.rating': 'Rating 2.0 估算',
  'about.swing': '实验 Round Swing', 'about.awards': 'MVP / 背锅位规则', 'about.why': '为什么不用 Rating 3.0',
  'about.limits': '已知限制',
};

const messages: Record<Lang, Dict> = {zh, en};

type Ctx = {lang: Lang; setLang: (l: Lang) => void; t: (key: string, params?: Record<string, string | number>) => string};
const I18nContext = createContext<Ctx>({lang: 'zh', setLang: () => {}, t: key => key});

function readLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'zh') return saved;
    return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
  } catch { return 'zh'; }
}

let activeLang: Lang = readLang();
/** For code outside components; callers re-render through useI18n when the language changes. */
export function tr(zhText: string, enText: string) { return activeLang === 'en' ? enText : zhText; }

export function I18nProvider({children}: {children: React.ReactNode}) {
  const [lang, setLangState] = useState<Lang>(readLang);
  activeLang = lang;
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = lang === 'zh' ? 'CS2 Demo Lab · 本地复盘' : 'CS2 Demo Lab · Local Review';
    try { localStorage.setItem(KEY, lang); } catch {}
  }, [lang]);
  const value = useMemo<Ctx>(() => ({
    lang,
    setLang: (next) => setLangState(next),
    t: (key, params) => {
      let text = messages[lang][key] ?? messages.zh[key] ?? key;
      for (const [name, replacement] of Object.entries(params || {})) text = text.replaceAll('{' + name + '}', String(replacement));
      return text;
    },
  }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() { return useContext(I18nContext); }
export function L(zhText: string, enText: string, lang: Lang) { return lang === 'zh' ? zhText : enText; }

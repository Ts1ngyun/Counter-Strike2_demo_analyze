import {version} from '../../package.json';
import React, {useEffect, useState} from 'react';
import {BackgroundPanel} from '../theme/Background';
import Icon, {type IconName} from '../ui/Icon';
import {Field, Modal, Segmented} from '../ui/primitives';
import {paramName} from '../explain/MetricExplain';
import type {Obj} from '../app/format';
import {defaults, THEMES, type Preferences, type ThemeStyle} from '../theme/appearance';
import {useI18n} from '../i18n';
import {tr} from '../i18n';
import './chrome.css';

export type Tab = 'overview' | 'analysis' | 'profiles' | 'replay' | 'jobs';

export const NAV: {id: Tab; labelKey: string; n: string; hintKey: string; icon: IconName}[] = [
  {id: 'overview', labelKey: 'nav.matches', n: '01', hintKey: 'nav.matches.hint', icon: 'archive'},
  {id: 'analysis', labelKey: 'nav.analysis', n: '02', hintKey: 'nav.analysis.hint', icon: 'pulse'},
  {id: 'profiles', labelKey: 'nav.profiles', n: '03', hintKey: 'nav.profiles.hint', icon: 'users'},
  {id: 'replay', labelKey: 'nav.replay', n: '04', hintKey: 'nav.replay.hint', icon: 'play'},
  {id: 'jobs', labelKey: 'nav.jobs', n: '05', hintKey: 'nav.jobs.hint', icon: 'stack'},
];

export function Sidebar({tab, onSelect, onSettings, localOnly = true}: {
  tab: Tab;
  onSelect: (tab: Tab) => void;
  onSettings: () => void;
  localOnly?: boolean;
}) {
  const {t} = useI18n();
  return (
    <aside className="sidebar" aria-label={t('analysis.leftNav')}>
      <button type="button" className="brand" onClick={() => onSelect('overview')} aria-label={t('app.title')}>
        <span className="brand-mark" aria-hidden="true"><span className="brand-glyph">CS</span></span>
        <span className="brand-text"><strong>DEMO LAB</strong><span>MATCH LEDGER</span></span>
      </button>
      <nav aria-label={t('analysis.leftNav')}>
        {NAV.map(item => (
          <button key={item.id} type="button" className={'nav-item' + (tab === item.id ? ' selected' : '')}
            aria-current={tab === item.id ? 'page' : undefined} onClick={() => onSelect(item.id)}>
            <span className="n" aria-hidden="true">{item.n}</span>
            <span className="nav-copy"><span className="nav-title">{t(item.labelKey)}</span><span className="nav-sub">{t(item.hintKey)}</span></span>
            <span className="nav-icon" aria-hidden="true"><Icon name={item.icon} size={18} /></span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        {localOnly && <div className="local-note"><span className="live-dot" aria-hidden="true" /><div><strong>{t('app.local')}</strong><small>{t('app.localNote')}</small></div></div>}
        <button type="button" className="sidebar-settings" onClick={onSettings} aria-label={t('common.settings')} aria-haspopup="dialog">
          <Icon name="settings" size={18} /><span>{t('common.settings')}</span>
        </button>
      </div>
    </aside>
  );
}

export function TopBar({title, children, onSettings}: {title: React.ReactNode; children?: React.ReactNode; onSettings: () => void}) {
  const {t} = useI18n();
  return (
    <header className="topbar">
      <span className="mobile-brand" aria-hidden="true"><span className="brand-mark"><span className="brand-glyph">CS</span></span>DEMO LAB</span>
      <div className="topbar-crumb"><b>CS2</b><i aria-hidden="true" /><span>MATCH LEDGER</span><i aria-hidden="true" /><span>{title}</span></div>
      <div className="topbar-actions">{children}
        <button type="button" className="icon-button settings-trigger" onClick={onSettings} aria-label={t('common.settings')} title={t('common.settings')} aria-haspopup="dialog">
          <Icon name="settings" size={18} />
        </button>
      </div>
    </header>
  );
}

export function MobileTabs({tab, onSelect, onSettings}: {tab: Tab; onSelect: (tab: Tab) => void; onSettings: () => void}) {
  const {t} = useI18n();
  return (
    <nav className="mobile-tabs" aria-label={t('analysis.leftNav')}>
      {NAV.map(item => (
        <button key={item.id} type="button" aria-current={tab === item.id ? 'page' : undefined} onClick={() => onSelect(item.id)}>
          <span className="n" aria-hidden="true">{item.n}</span>{t(item.labelKey)}
        </button>
      ))}
      <button type="button" onClick={onSettings} aria-label={t('common.settings')}><span className="n" aria-hidden="true"><Icon name="settings" size={14} /></span>{t('common.settings')}</button>
    </nav>
  );
}

export type HeadFact = {value: React.ReactNode; unit?: string; label: string; note?: string};

export function PageHeader({index, title, en, lede, facts, actions, compact = false}: {
  index: string; title: React.ReactNode; en: string; lede?: React.ReactNode; facts?: HeadFact[]; actions?: React.ReactNode; compact?: boolean;
}) {
  return (
    <header className={'page-head' + (compact ? ' compact' : '')}>
      <div className="page-head-row">
        <div className="page-title-block">
          <span className="eyebrow"><span className="head-index">{index}</span>{en}</span>
          <h1 className="page-title">{title}<span className="page-title-en">{en}</span></h1>
          {lede && <p className="page-lede">{lede}</p>}
          {actions && <div className="page-head-actions">{actions}</div>}
        </div>
        {facts && facts.length > 0 && <div className="head-facts">{facts.map(fact => (
          <div className="head-fact" key={fact.label}><b>{fact.value}{fact.unit && <em>{fact.unit}</em>}</b><span>{fact.label}</span>{fact.note && <small>{fact.note}</small>}</div>
        ))}</div>}
      </div>
    </header>
  );
}

const displaySwitches: {key: keyof Preferences; labelKey: string; hintKey?: string}[] = [
  {key: 'technicalDetails', labelKey: 'settings.technicalDetails'},
];

export function SettingsDialog({open, prefs, onChange, onClose, onShowEntrance, modules = []}: {
  open: boolean;
  prefs: Preferences;
  onChange: (next: Preferences) => void;
  onClose: () => void;
  onShowEntrance?: () => void;
  modules?: Obj[];
}) {
  const {t, lang, setLang} = useI18n();
  const [tab, setTab] = useState<'theme' | 'language' | 'display' | 'about'>('theme');
  const [formulas, setFormulas] = useState<Obj | null>(null);
  useEffect(() => {
    if (!open || formulas) return;
    fetch('/api/meta/formulas').then(r => r.ok ? r.json() : null).then(setFormulas).catch(() => setFormulas(null));
  }, [open, formulas]);
  useEffect(() => { if (open) setTab('theme'); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t('settings.title')} eyebrow={t('settings.eyebrow')} label={t('settings.title')} side size="lg"
      footer={<div className="settings-footer"><button type="button" onClick={() => onChange({...defaults})}>{t('settings.restore')}</button><span className="muted">{t('settings.fontNote')}</span><button type="button" className="primary" onClick={onClose}>{t('settings.done')}</button></div>}>
      <div className="settings-shell">
        <nav className="settings-tabs" role="tablist" aria-label={t('settings.title')}>
          {([['theme','common.theme'],['language','common.language'],['display','common.display'],['about','common.about']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{t(label)}</button>
          ))}
        </nav>

        {tab === 'theme' && <section className="settings-section">
          <div className="settings-heading"><div><h3>{t('settings.themeTitle')}</h3><p>{t('settings.themeHint')}</p></div></div>
          <div className="theme-grid">
            {THEMES.map(theme => (
              <button key={theme.id} type="button" className={'theme-card theme-' + theme.id + (prefs.themeStyle === theme.id ? ' selected' : '')}
                aria-pressed={prefs.themeStyle === theme.id} onClick={() => onChange({...prefs, themeStyle: theme.id as ThemeStyle})}>
                <span className="theme-preview" aria-hidden="true"><i /><i /><i /><i /><b /><em /></span>
                <span className="theme-copy"><strong>{t(theme.nameKey)}</strong><small>{t(theme.hintKey)}</small></span>
                <span className="theme-state">{prefs.themeStyle === theme.id ? '●' : ''}</span>
              </button>
            ))}
          </div>
        </section>}

        {tab === 'language' && <section className="settings-section">
          <div className="settings-heading"><div><h3>{t('settings.languageTitle')}</h3><p>{t('settings.languageHint')}</p></div></div>
          <div className="language-grid" role="group" aria-label={t('settings.languageTitle')}>
            <button type="button" aria-pressed={lang === 'zh'} className={lang === 'zh' ? 'selected' : ''} onClick={() => setLang('zh')}><strong>中文</strong><small>简体中文界面、指标、说明与图表标签</small></button>
            <button type="button" aria-pressed={lang === 'en'} className={lang === 'en' ? 'selected' : ''} onClick={() => setLang('en')}><strong>English</strong><small>Interface, metric names, explanations and chart labels</small></button>
          </div>
        </section>}

        {tab === 'display' && <section className="settings-section">
          <div className="settings-heading"><div><h3>{t('settings.displayTitle')}</h3><p>{t('settings.displayHint')}</p></div></div>
          <div className="settings-inline">
            <Field label={t('settings.motion')}><Segmented label={t('settings.motion')} value={prefs.motion} options={[{value:'system',label:t('settings.motionSystem')},{value:'reduce',label:t('settings.motionReduce')}]} onChange={value => onChange({...prefs, motion: value as Preferences['motion']})} /></Field>
            <Field label={t('settings.density')}><Segmented label={t('settings.density')} value={prefs.density} options={[{value:'comfortable',label:t('settings.comfortable')},{value:'compact',label:t('settings.compact')}]} onChange={value => onChange({...prefs, density: value as Preferences['density']})} /></Field>
          </div>
          <div className="switch-grid">{displaySwitches.map(item => (
            <label className="setting-toggle" key={item.key}><input type="checkbox" checked={Boolean(prefs[item.key])} onChange={event => onChange({...prefs, [item.key]: event.target.checked})} /><span>{t(item.labelKey)}</span></label>
          ))}</div>
          <div className="settings-subhead"><h3>{t('settings.background')}</h3><p>{t('settings.backgroundHint')}</p></div>
          <BackgroundPanel />
        </section>}

        {tab === 'about' && <section className="settings-section about-sheet">
          <div className="settings-heading"><div><h3>{t('settings.aboutTitle')}</h3><p>{t('settings.aboutHint')}</p></div><span className="version-chip">{version}</span></div>
          <details className="about-details">
            <summary>{lang === 'zh' ? '基础指标怎么看' : 'How to read core stats'}</summary>
            <p>{lang === 'zh' ? 'ADR 是每回合记录伤害。10 回合记录 800 点伤害，ADR 就是 80。事件里的伤害可能包含超过对手剩余生命值的部分。' : 'ADR is recorded damage per round. 800 damage over 10 rounds gives 80 ADR. The event can include damage beyond the opponent’s remaining health.'}</p>
            <p>{lang === 'zh' ? 'KAST 是有击杀、助攻、存活或被队友及时补枪的回合占比。同一回合满足多个条件也只算一次。比较时请留意回合数和阵营。' : 'KAST is the share of rounds with a kill, assist, survival or timely trade of your death. A round counts once even if several conditions apply. Check round counts and sides when comparing players.'}</p>
            <p>{lang === 'zh' ? 'KPR 是平均每回合击杀数。20 回合拿到 15 次击杀，KPR 就是 0.75。DPR 用同样的方法统计阵亡。分侧比较时，两项都只用该阵营的参战回合作分母。' : 'KPR is kills per round. 15 kills over 20 rounds gives 0.75 KPR. DPR uses the same calculation for deaths. For a side comparison, both rates use rounds played on that side.'}</p>
          </details>
          <div className="about-grid">
            <article><h4>{t('about.rating')}</h4><p className="about-formula">{formulas?.rating?.formula || 'impact = 2.13*KPR + 0.42*APR − 0.41; rating = 0.0073*KAST% + 0.3591*KPR − 0.5329*DPR + 0.2372*impact + 0.0032*ADR + 0.1587'}</p><p>{t('common.notOfficial')} · Dave community regression</p><a href="https://dave.xn--tckwe/posts/reverse-engineering-hltv-rating/" target="_blank" rel="noreferrer">{t('common.source')} ↗</a></article>
            <article><h4>{t('about.swing')}</h4><p>{formulas?.swing?.formula || 'Pre-plant elimination probability, each duel 50/50; mean signed change in percentage points.'}</p><p>{t('common.experimental')} · {t('common.notOfficial')}</p></article>
            <article><h4>{t('about.awards')}</h4><p>{lang === 'en' ? (formulas?.awards?.normalization_en || 'Rating 65% + Swing 35%, min–max normalized; missing inputs excluded; ties kept.') : (formulas?.awards?.normalization || 'Rating 65% + Swing 35%, min–max normalized; missing inputs excluded; ties kept.')}</p><p>{t('common.notOfficial')} · application rule</p></article>
            <article><h4>{t('about.why')}</h4><p>{lang === 'en' ? (formulas?.rating?.why_not_rating_30_en || 'HLTV publishes the components of Rating 3.0 but not a complete reproducible formula or the required map/economy win-probability tables. This app does not invent them.') : (formulas?.rating?.why_not_rating_30 || 'HLTV publishes the components of Rating 3.0 but not a complete reproducible formula or the required map/economy win-probability tables. This app does not invent them.')}</p></article>
          </div>
          <details className="about-details" open><summary>{t('about.version')}</summary>
            <p>{version} · contract {modules[0]?.contract_version || 1} · normalization 1.2.0</p>
            <ul className="module-version-list">{modules.map(m => <li key={m.id}><b>{(lang === 'en' && m.title_en) || m.title}</b><span>{m.id} · v{m.version} · {m.status}</span></li>)}</ul>
          </details>
          <details className="about-details"><summary>{t('about.licenses')}</summary>
            <p>HarmonyOS Sans SC · Saira (SIL Open Font License) · React · Vite · FastAPI · DuckDB · demoparser2. Radar assets: Awpy-data / Valve; see <a href="/maps/NOTICE.txt" target="_blank" rel="noreferrer">map notice</a>.</p>
            <p><a href="/fonts/harmonyos/LICENSE.txt" target="_blank" rel="noreferrer">HarmonyOS Sans license</a> · <a href="/fonts/saira/OFL.txt" target="_blank" rel="noreferrer">Saira OFL</a></p>
          </details>
          <details className="about-details"><summary>{t('common.source')} · Rating 3.0 references</summary>
            <p><a href="https://www.hltv.org/news/42485/introducing-rating-30" target="_blank" rel="noreferrer">Introducing Rating 3.0</a> · <a href="https://www.hltv.org/news/43047/rating-30-adjustments-go-live" target="_blank" rel="noreferrer">Adjustments</a> · <a href="https://www.hltv.org/news/45596/rating-30-receives-small-accuracy-improvements" target="_blank" rel="noreferrer">Accuracy improvements</a></p>
          </details>
          {onShowEntrance && <button type="button" className="ghost" onClick={onShowEntrance}>{lang === 'zh' ? '重看启动页' : 'Replay entrance'}</button>}
        </section>}
      </div>
    </Modal>
  );
}

const PARAM_HELP: Record<string, string> = {
  trade_seconds: '阵亡后多久内被队友补掉，仍算“有贡献”。',
  window_start_ms: '击杀前观察窗口的起点。',
  window_end_ms: '击杀前观察窗口的终点，负数表示在击杀之前。',
  horizontal_cone_deg: '判断目标是否在准星前方水平范围的角度。',
  eye_stand: '站立时眼睛高度的模型参数。',
  eye_duck: '蹲伏时眼睛高度的模型参数。',
  head_stand: '站立时头部高度的模型参数。',
  head_duck: '蹲伏时头部高度的模型参数。',
  head_radius: '估计头部的半径。',
  flash_exclude_seconds: '致盲后多久内的采样不进入瞄准统计。',
  kill_min_coverage: '击杀窗口最少需要多少有效采样。',
  threshold_scale: '武器停步速度参考值的缩放倍率。',
  movement_lookback_ms: '开枪前回看多久的运动。',
  movement_min_ms: '至少持续多久的移动才算“移动后开枪”。',
  movement_enter_multiplier: '判定进入移动状态的滞回倍率。',
  boundary_margin: '接近速度阈值时的模糊带，避免硬切。',
  min_burst_shots: '连续射击片段至少需要几发。',
  pose_change_limit: '姿态变化超过多少就不按同一段处理。',
  before_death_seconds: '死亡复盘向前截取多久。',
  after_death_seconds: '死亡复盘向后截取多久。',
  engagement_gap_seconds: '两次交火间隔多久就切开。',
  speed_margin: '速度比较时保留的余量。',
  kill_window_seconds: '闪光后多久内发生的击杀才算关联。',
};

const PARAM_HELP_EN: Record<string, string> = {
  trade_seconds: 'How soon after a death a teammate trade still counts as contribution.',
  window_start_ms: 'Start of the pre-kill observation window.',
  window_end_ms: 'End of the pre-kill window; negative means before the kill.',
  horizontal_cone_deg: 'Horizontal angle used to decide whether a target is in front of the crosshair.',
  eye_stand: 'Model eye height when standing.',
  eye_duck: 'Model eye height when crouched.',
  head_stand: 'Model head height when standing.',
  head_duck: 'Model head height when crouched.',
  head_radius: 'Estimated head radius.',
  flash_exclude_seconds: 'How long after being blinded samples stay out of aim statistics.',
  kill_min_coverage: 'Minimum valid samples required in a kill window.',
  threshold_scale: 'Scale applied to the weapon stop-speed reference.',
  movement_lookback_ms: 'How far before the shot to look for movement.',
  movement_min_ms: 'Minimum movement time to count as moving before the shot.',
  movement_enter_multiplier: 'Hysteresis multiplier for entering the moving state.',
  boundary_margin: 'Fuzzy band near the speed threshold to avoid hard cut-offs.',
  min_burst_shots: 'Minimum shots in a spray clip.',
  pose_change_limit: 'Pose change above this splits the clip.',
  before_death_seconds: 'How far before a death the clip starts.',
  after_death_seconds: 'How far after a death the clip ends.',
  engagement_gap_seconds: 'Gap between fights that splits engagements.',
  speed_margin: 'Margin kept when comparing speed.',
  kill_window_seconds: 'How soon after a flash a kill counts as related.',
};
const paramHelp = (key: string) => tr(PARAM_HELP[key], PARAM_HELP_EN[key]);

export function ParamsDialog({open, onClose, modules, selectedModules, onToggle, params, onParams, activeJob, onApply, result, steamIds, onSteamIds}: {
  open: boolean; onClose: () => void; modules: Obj[]; selectedModules: string[]; onToggle: (id: string, enabled: boolean) => void;
  params: Obj; onParams: (next: Obj) => void; activeJob: string; onApply: () => void; result: Obj | null; steamIds: string; onSteamIds: (value: string) => void;
}) {
  const {t, lang} = useI18n();
  const parameterErrors = modules.flatMap(module => {
    if (!selectedModules.includes(module.id)) return [] as string[];
    const properties = module.parameters_schema_body?.properties || {};
    return Object.entries(properties as Record<string, any>).flatMap(([key, schema]) => {
      const raw = params[module.id]?.[key];
      if (raw === undefined || raw === null) return [] as string[];
      const value = Number(raw);
      const invalid = !Number.isFinite(value) || (schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum);
      return invalid ? [module.title + ' / ' + (paramName(key) || schema.title || key)] : [];
    });
  });
  return (
    <Modal open={open} onClose={onClose} title={lang === 'zh' ? '分析配置' : 'Analysis configuration'} eyebrow="Run configuration" label={t('settings.title')} size="lg"
      footer={<div className="params-foot"><span className="muted">{lang === 'zh' ? '阈值为实验参数；修改不会改变原始事实。' : 'Thresholds are experimental; raw facts are not modified.'}</span><button type="button" onClick={onClose}>{t('common.close')}</button><button type="button" className="primary" disabled={!activeJob || !selectedModules.length || parameterErrors.length > 0} onClick={onApply}>{lang === 'zh' ? '用当前配置重新分析' : 'Re-analyse with these settings'}</button></div>}>
      <p className="muted">{lang === 'zh' ? '选择要运行的模块并调整阈值。重新分析会创建新任务；可复用的解析结果与模块缓存仍会复用。' : 'Choose modules and thresholds. Re-analysis creates a new job and reuses compatible facts and module caches.'}</p>
      <Field label={lang === 'zh' ? '指定 SteamID（可选）' : 'SteamID filter (optional)'} hint={lang === 'zh' ? '留空分析全部玩家；多个 ID 用逗号分隔。' : 'Leave empty for every player. Separate IDs with commas.'}>
        <input value={steamIds} onChange={event => onSteamIds(event.target.value)} placeholder="76561198041683378, 76561198074762801" />
      </Field>
      <div className="params-list">{modules.map(module => {
        const properties = module.parameters_schema_body?.properties || {};
        const isSelected = selectedModules.includes(module.id);
        return <section className={'param-module' + (isSelected ? ' selected' : '')} key={module.id}>
          <header><label className="param-check"><input type="checkbox" disabled={!module.enabled} checked={isSelected} onChange={event => onToggle(module.id, event.target.checked)} /><span><strong>{module.title}</strong><small>{module.enabled ? 'v' + module.version : (lang === 'zh' ? '规划中，暂不可运行' : 'Planned, not runnable')}</small></span></label>
            {module.enabled && Object.keys(properties).length > 0 && <button type="button" className="ghost" onClick={() => onParams({...params, [module.id]: module.defaults})}>{lang === 'zh' ? '恢复默认' : 'Defaults'}</button>}</header>
          {Object.keys(properties).length > 0 && <div className="param-grid">{Object.entries(properties as Record<string, any>).map(([key, schema]) => (
            <label key={key}><span>{paramName(key) || schema.title || key}</span><input type="number" step={schema.type === 'integer' ? 1 : 'any'} min={schema.minimum} max={schema.maximum} value={params[module.id]?.[key] ?? schema.default} onChange={event => onParams({...params, [module.id]: {...params[module.id], [key]: Number(event.target.value)}})} /><small>{paramHelp(key) || '—'}</small></label>
          ))}</div>}
        </section>;
      })}</div>
      {parameterErrors.length > 0 && <p className="form-error" role="alert">{lang === 'zh' ? '参数超出 schema 范围：' : 'Parameters outside schema: '}{parameterErrors.join('、')}</p>}
      {result && <p className="muted">{lang === 'zh' ? '当前结果的模块版本：' : 'Current result module versions: '}{Object.entries(result.modules).map(([id, module]: [string, any]) => id + ' ' + (module.metrics?.[0]?.algorithm_version || '?')).join(' · ')}</p>}
    </Modal>
  );
}

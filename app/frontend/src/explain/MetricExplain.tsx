import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {Metric, Obj} from '../app/format';
import {coverageText, metricDisplay, qualityText} from '../app/format';
import {glossaryCopy, metricCopy, metricName, type MetricCopy} from './dictionary';
import {METRICS_EN} from './dictionary.en';
import {metricTitle} from '../components/metrics';
import './explain.css';
import {tr} from '../i18n';
import {useI18n} from '../i18n';

export const PARAM_NAMES: Record<string, string> = {
  trade_seconds: '补枪窗口（秒）',
  window_start_ms: '候选窗口起点（毫秒）',
  window_end_ms: '候选窗口终点（毫秒）',
  horizontal_cone_deg: '水平候选锥角（度）',
  eye_stand: '站立眼高（模型单位）',
  eye_duck: '蹲伏眼高（模型单位）',
  head_stand: '站立头高（模型单位）',
  head_duck: '蹲伏头高（模型单位）',
  head_radius: '头部半径（模型单位）',
  flash_exclude_seconds: '致盲排除阈值（秒）',
  threshold_scale: '武器速度阈值倍率',
  movement_lookback_ms: '移动回看窗口（毫秒）',
  movement_min_ms: '最低运动时长（毫秒）',
  movement_enter_multiplier: '运动进入滞回倍率',
  boundary_margin: '边界模糊带（速度单位）',
  min_burst_shots: '最小连续射击弹数',
  pose_change_limit: '姿态变化排除阈值',
  kill_min_coverage: '击杀窗口最低覆盖率',
  before_death_seconds: '死亡前片段（秒）',
  after_death_seconds: '死亡后片段（秒）',
  engagement_gap_seconds: '交战切分间隔（秒）',
  speed_margin: '速度余量',
  kill_window_seconds: '闪后击杀关联窗口（秒）',
};

const PARAM_NAMES_EN: Record<string, string> = {
  trade_seconds: 'Trade window (s)',
  window_start_ms: 'Candidate window start (ms)',
  window_end_ms: 'Candidate window end (ms)',
  horizontal_cone_deg: 'Horizontal candidate cone (deg)',
  eye_stand: 'Standing eye height (model units)',
  eye_duck: 'Crouched eye height (model units)',
  head_stand: 'Standing head height (model units)',
  head_duck: 'Crouched head height (model units)',
  head_radius: 'Head radius (model units)',
  flash_exclude_seconds: 'Blind exclusion threshold (s)',
  threshold_scale: 'Weapon speed threshold scale',
  movement_lookback_ms: 'Movement lookback (ms)',
  movement_min_ms: 'Minimum movement time (ms)',
  movement_enter_multiplier: 'Movement entry hysteresis',
  boundary_margin: 'Boundary margin (speed units)',
  min_burst_shots: 'Minimum spray shots',
  pose_change_limit: 'Pose change exclusion limit',
  kill_min_coverage: 'Minimum kill window coverage',
  before_death_seconds: 'Clip before death (s)',
  after_death_seconds: 'Clip after death (s)',
  engagement_gap_seconds: 'Engagement split gap (s)',
  speed_margin: 'Speed margin',
  kill_window_seconds: 'Post-flash kill window (s)',
};

export function paramName(key: string): string | undefined {
  return tr(PARAM_NAMES[key], PARAM_NAMES_EN[key]);
}

type ExplainProps = {
  metricId?: string;
  term?: string;
  definition?: Obj;
  metric?: Metric | null;
  title?: string;
  compact?: boolean;
  inline?: boolean;
  align?: 'left' | 'right';
};

export default function Explain({metricId, term, definition, metric, title, compact, inline}: ExplainProps) {
  const {lang} = useI18n();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState({left: 0, top: 0, bottom: null as number | null, width: 380, above: false, maxHeight: 520});
  const trigger = useRef<HTMLButtonElement | null>(null);
  const popover = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<number | null>(null);
  const suppressFocus = useRef(false);

  const copy: MetricCopy = metricId
    ? (lang === 'en' && METRICS_EN[metricId]
      ? {name: definition?.title_en || definition?.title || metricId, ...METRICS_EN[metricId]}
      : lang === 'en' && definition?.definition_en
      ? {name: definition.title_en || definition.title || metricId, oneLine: definition.definition_en}
      : metricCopy(metricId, definition))
    : glossaryCopy(term || '', lang);
  const resolvedTitle = title || (metricId ? (lang === 'en' ? metricTitle({metric_id: metricId, definition}, 'en') : metricName(metricId, definition)) : copy.name);
  const display = metric ? metricDisplay(metric) : null;

  function place() {
    const button = trigger.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(392, window.innerWidth - 24);
    const margin = 12;
    let left = rect.left;
    if (left + width > window.innerWidth - margin) left = rect.right - width;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    const height = window.innerHeight;
    const belowStart = Math.max(margin, Math.min(rect.bottom + 8, height - margin));
    const aboveEnd = Math.max(margin, Math.min(rect.top - 8, height - margin));
    const spaceBelow = height - margin - belowStart;
    const spaceAbove = aboveEnd - margin;
    const docked = window.innerWidth <= 560 || Math.max(spaceAbove, spaceBelow) < 220;
    const above = docked || (spaceBelow < 340 && spaceAbove > spaceBelow);
    const maxHeight = Math.min(560, docked ? height - 2 * margin : above ? spaceAbove : spaceBelow);
    setPosition({left, width, above, maxHeight, top:above ? 0 : belowStart,
      bottom:docked ? margin : above ? height - aboveEnd : null});
  }

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  function dismiss() {
    suppressFocus.current = true;
    setPinned(false);
    setOpen(false);
    trigger.current?.focus({preventScroll: true});
    requestAnimationFrame(() => { suppressFocus.current = false; });
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (trigger.current?.contains(target) || popover.current?.contains(target)) return;
      setPinned(false);
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  }, []);

  const show = (delay = 0) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    if (pinned) return;
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 120);
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={'explain-trigger' + (compact ? ' compact' : '') + (inline ? ' inline' : '')}
        aria-label={tr('怎么理解：', 'How to read: ') + resolvedTitle}
        aria-expanded={open}
        aria-haspopup="dialog"
        onMouseEnter={() => show(80)}
        onMouseLeave={hide}
        onFocus={() => { if (!suppressFocus.current) setOpen(true); }}
        onBlur={() => { if (!pinned) setOpen(false); }}
        onClick={event => {
          event.preventDefault();
          event.stopPropagation();
          const next = !(open && pinned);
          setPinned(next);
          setOpen(next);
          if (next && event.detail === 0) {
            requestAnimationFrame(() => popover.current?.querySelector('button')?.focus({preventScroll: true}));
          }
        }}
      ><span aria-hidden="true">?</span></button>
      {open && createPortal(
        <div
          ref={popover}
          className={'explain-pop glass' + (position.above ? ' above' : '')}
          style={{left: position.left, width: position.width, maxHeight: position.maxHeight, ...(position.above ? {bottom: position.bottom ?? 0} : {top: position.top})}}
          role="dialog"
          aria-label={resolvedTitle + tr(' 说明', ' explanation')}
          onMouseEnter={() => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }}
          onMouseLeave={hide}
        >
          <div className="explain-head">
            <div>
              <span className="eyebrow">{tr('指标说明', 'Metric notes')}</span>
              <h3>{resolvedTitle}</h3>
            </div>
            <button type="button" className="explain-close" aria-label={tr('关闭说明', 'Close explanation')} onClick={dismiss}>×</button>
          </div>
          <p className="explain-lead">{copy.oneLine}</p>
          {metric?.quality === 'estimated' && <p className="explain-estimate">{tr('估算值 · 非官方指标', 'Estimate · not an official metric')}</p>}
          <details className="explain-details">
            <summary>{tr('公式与补充说明', 'Formula and notes')}</summary>
            {copy.example && <p>{copy.example}</p>}
            {copy.cannot && <p>{copy.cannot}</p>}
            {metric && <p>{tr('当前值：', 'Current value: ')}{display?.text}{display?.suffix} · {qualityText(metric.quality)} · {coverageText(metric.coverage)}</p>}
            <dl>
              {definition?.formula && <><dt>{tr('公式', 'Formula')}</dt><dd>{definition.formula}</dd></>}
              {definition?.inclusion && <><dt>{tr('纳入', 'Included')}</dt><dd>{definition.inclusion}</dd></>}
              {definition?.exclusion && <><dt>{tr('排除', 'Excluded')}</dt><dd>{definition.exclusion}</dd></>}
              {definition?.numerator_denominator && <><dt>{tr('分母与样本', 'Denominator and samples')}</dt><dd>{definition.numerator_denominator}</dd></>}
              {definition?.time_requirements && <><dt>{tr('时间要求', 'Timing')}</dt><dd>{definition.time_requirements}</dd></>}
              {definition?.limitations && <><dt>{tr('已知局限', 'Known limits')}</dt><dd>{definition.limitations}</dd></>}
              {metric && <><dt>{tr('本次统计', 'This run')}</dt><dd>{metric.denominator !== null && metric.denominator !== undefined ? tr('分子 ', 'Numerator ') + (metric.numerator ?? '—') + tr(' / 分母 ', ' / denominator ') + metric.denominator : tr('有效样本 ', 'Valid samples ') + metric.evaluated_count}{tr('，未知 ', ', unknown ')}{metric.unknown_count}{tr('，排除 ', ', excluded ')}{metric.excluded_count}{tr('。', '.')}</dd></>}
              {metric?.parameter_snapshot && Object.keys(metric.parameter_snapshot).length > 0 && <><dt>{tr('当前参数', 'Parameters')}</dt><dd>{Object.entries(metric.parameter_snapshot).map(([key, value]) => (paramName(key) || key) + tr('：', ': ') + String(value)).join('；')}</dd></>}
            </dl>
            {metricId && !definition?.formula && !copy.detail && <p className="muted">{tr('这份结果没有附带完整公式；请以当前分析版本的指标定义为准。', 'This result has no full formula; refer to the metric definition of the current version.')}</p>}
          </details>
        </div>,
        document.body,
      )}
    </>
  );
}

export function Term({children, term, metricId, definition}: {children?: React.ReactNode; term?: string; metricId?: string; definition?: Obj}) {
  return (
    <span className="term">
      {children}
      <Explain term={term} metricId={metricId} definition={definition} compact />
    </span>
  );
}
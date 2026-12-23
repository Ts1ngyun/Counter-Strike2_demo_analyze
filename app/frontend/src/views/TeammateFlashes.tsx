import React from 'react';
import type {Metric, Obj} from '../app/format';
import {L, useI18n} from '../i18n';
import {MetricStat} from '../components/metrics';
import {sideNum, type Side} from '../components/analysis';

export default function TeammateFlashes({module, player, side, roundLabel, onReplay}: {
  module?: Obj; player: string; side: Side; roundLabel: (id: string) => string;
  onReplay: (row: Obj) => void;
}) {
  const {lang} = useI18n();
  const t = (zh: string, en: string) => L(zh, en, lang);
  const team = sideNum(side);
  const metrics = (module?.metrics || []).filter((m: Metric) => m.scope.player_id === player && (m.scope.team ?? null) === team);
  const metric = (id: string): Metric | undefined => metrics.find((m: Metric) => m.metric_id === id);
  const effects = metric('teammate_flash_effects'), people = metric('teammates_flashed'), time = metric('teammate_blind_seconds');
  const details = module?.details;
  const absent = details?.event_support?.native_blind_available === false;
  const rows: Obj[] = (details?.teammate_flashes || []).filter((r: Obj) => r.player_id === player && (team === null || r.thrower_team === team));
  const groups = new Map<string, Obj[]>();
  for (const row of rows) {
    const id = JSON.stringify(row.identity || [row.round_id, row.tick, row.entity_id, row.event_id]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  const status = !module || module.status === 'failed' ? t('本次分析无结果', 'No result in this analysis')
    : absent ? t('未知，录像缺少原生致盲记录', 'Unknown, no native blind-event stream')
    : effects?.value == null ? t('未知，缺少可判定记录', 'Unknown, insufficient attributable records')
    : t(`确认 ${effects.value} 次，涉及 ${people?.value ?? '—'} 名队友`, `${effects.value} confirmed effects on ${people?.value ?? '—'} teammates`);
  return <details className="fun-block teammate-flashes"><summary>{t('队友闪光', 'Teammate flashes')} · {status}
    {!!effects?.unknown_count && <> · {t(`${effects.unknown_count} 条归属未知`, `${effects.unknown_count} records unattributed`)}</>}
    {!!time?.unknown_count && <> · {t('总时长不完整', 'Incomplete duration')}</>}
  </summary>
    <p>{t('整场所选阵营。按同一颗闪光、同一名队友去重，自闪排除。时长为事件记录值之和。','Selected side across the match. Each flash counts once per teammate; self-flashes are excluded. Durations sum the individual event records.')}</p>
    {effects && !absent && <p>{t(`共 ${effects.eligible_count} 条致盲记录，可判定归属 ${effects.evaluated_count} 条，未知 ${effects.unknown_count} 条。`,
      `${effects.eligible_count} blind records, ${effects.evaluated_count} attributable and ${effects.unknown_count} unknown.`)}</p>}
    {absent && <p>{t('录像能记录闪光引爆；要确认影响了哪位队友，还需要 player_blind 事件。','The demo can record detonations. Identifying an affected teammate requires a player_blind event.')}</p>}
    {metrics.length > 0 && <div className="core-grid compact-grid">{metrics.map((m: Metric) => <MetricStat key={m.metric_id} metric={m} lang={lang} peers={[]}/>)}</div>}
    {groups.size > 0 && <details className="teammate-flash-list"><summary>{t('回看有队友受影响的闪光', 'Replay flashes affecting teammates')}</summary>
      <ul>{Array.from(groups, ([id, victims]) => {
        const r = victims[0];
        return <li key={id}><button type="button" className="link" onClick={() => onReplay(r)}>{roundLabel(r.round_id)} · tick {r.tick} ↗</button>
          <span>{victims.map(v => (v.target_name || v.target_id) + ' ' + (typeof v.duration === 'number' ? v.duration.toFixed(2) + ' s' : t('时长未知', 'duration unknown'))).join(' · ')}</span></li>;
      })}</ul>
    </details>}
  </details>;
}

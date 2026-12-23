import React from 'react';
import {useI18n, L} from '../i18n';
import type {Obj} from '../app/format';

type Props = {
  role?: Obj;
  settings?: Obj;
  available: boolean;
  roundLabel: (id: string) => string;
  onReplay: (tick: number, round: string) => void;
};

export default function WeaponPreference({role, settings, available, roundLabel, onReplay}: Props) {
  const {lang} = useI18n();
  const t = (zh: string, en: string) => L(zh, en, lang);
  const belowMinimum = role && settings && (role.shots < settings.min_shots || role.rounds < settings.min_rounds);
  const unknown = !role || role.role === 'unknown';
  const label = !unknown ? (role.role === 'sniper' ? t('狙击枪', 'Sniper rifles') : t('步枪', 'Rifles'))
    : !available ? t('本次分析无结果', 'Unavailable in this analysis')
    : !role ? t('未知，缺少开火记录', 'Unknown, no recorded shots')
    : belowMinimum ? t('未知，样本不足', 'Unknown, too few samples')
    : settings ? t('未知，用枪分散', 'Unknown, mixed weapon use') : t('未知', 'Unknown');
  return <details className="fun-block weapon-preference">
    <summary>{t('武器使用倾向', 'Weapon preference')} · {label}
      {role && <small> · {role.shots} {t('枪', 'shots')} / {role.rounds} {t('个开火回合', 'rounds with shots')}</small>}</summary>
    <p>{t('按整场所选阵营的已识别枪械开火计数。武器射速会影响占比。','Counts identified gunfire across the match on the selected side. Fire rates affect these shares.')}</p>
    {role?.weapon_shots && <p>{t('步枪', 'Rifles')} {role.weapon_shots.rifle || 0} / {role.shots} · {t('狙击枪','Sniper rifles')} {role.weapon_shots.sniper || 0} / {role.shots}</p>}
    {settings && <p>{t(`判定需要至少 ${settings.min_rounds} 个开火回合、${settings.min_shots} 次枪械开火，且一类占比达到 ${Math.round(settings.dominant_share*100)}%。`,
      `Requires at least ${settings.min_rounds} rounds with shots, ${settings.min_shots} shots and a category share of ${Math.round(settings.dominant_share*100)}%.`)}</p>}
    {(['rifle','sniper'] as const).map(category => {
      const shot = role?.examples?.[category];
      return shot && <button type="button" key={category} onClick={()=>onReplay(shot.tick,shot.round_id)}>{t('回看','Replay')} {roundLabel(shot.round_id)} · {shot.weapon} · tick {shot.tick}</button>;
    })}
  </details>;
}

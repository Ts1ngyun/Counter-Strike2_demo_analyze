import React from 'react';

/** Dave's 2021 regression. KAST enters as percent, never as a 0–1 fraction. */
export function estimateRating(metrics: {metric_id: string; value: number | null}[]) {
  const value = (id: string) => {
    const found = metrics.filter(metric => metric.metric_id === id);
    return found.length === 1 ? found[0].value : null;
  };
  const kpr = value('kpr'), dpr = value('dpr'), kast = value('kast_local');
  const adr = value('adr_raw'), assists = value('assists'), rounds = value('participated_rounds');
  if ([kpr, dpr, kast, adr, assists, rounds].some(v => v === null || !Number.isFinite(v)) || !rounds) return null;
  const impact = 2.13 * kpr! + .42 * assists! / rounds - .41;
  return .0073 * kast! * 100 + .3591 * kpr! - .5329 * dpr! + .2372 * impact + .0032 * adr! + .1587;
}

export default function RatingEstimate({metrics}: {metrics: {metric_id: string; value: number | null}[]}) {
  const value = estimateRating(metrics);
  return <article className="rating-estimate">
    <span>Rating 2.0 <small>估算</small></span>
    <strong>{value === null ? '暂无数据' : value.toFixed(2)}</strong>
    <details><summary aria-label="Rating 估算说明" title="社区估算，使用本地 KAST、记录伤害和游戏助攻。点击查看来源。">?</summary>
      <p>采用 Dave 的社区回归公式，并非 HLTV 官方评分。本地 KAST 使用设定的补枪窗口；ADR 为记录伤害，可能包含过量伤害、抬高估算；助攻使用游戏事件。跨场按参与回合加权，输入缺失或版本不兼容时不计算。</p>
      <a href="https://dave.xn--tckwe/posts/reverse-engineering-hltv-rating/" target="_blank" rel="noreferrer">公式来源</a>
    </details>
  </article>;
}

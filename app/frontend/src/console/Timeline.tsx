import React, { useEffect, useMemo, useState } from "react";
import type { Obj, Result } from "../app/format";
import { type Translate, tools } from "./navigation";
import { useResource } from "./resources";

export default function Timeline({
  job,
  data,
  t,
}: {
  job: string;
  data: Result;
  t: Translate;
}) {
  const [round, setRound] = useState(
    String(
      data.rounds.find((r) => r.complete)?.round_id ||
        data.rounds[0]?.round_id ||
        "",
    ),
  );
  const [index, setIndex] = useState(0);
  const [playing, play] = useState(false);
  const [module, setModule] = useState(
    Object.keys(data.modules).find((k) => data.modules[k].evidence_count > 0) ||
      "",
  );
  const [offset, setOffset] = useState(0);
  const [hit, setHit] = useState<number | null>(null);
  const [maps, setMaps] = useState<Obj>({});
  useEffect(() => {
    const c = new AbortController();
    fetch("/maps/map_data.json", { signal: c.signal })
      .then((r) => r.json())
      .then(setMaps)
      .catch(() => {});
    return () => c.abort();
  }, []);
  const base = "/jobs/" + job;
  const frames = useResource<Obj>(
    round
      ? base +
          "/replay/frames?" +
          new URLSearchParams({ round_id: round, step: "32" })
      : "",
  );
  const evidence = useResource<{ total: number; rows: Obj[] }>(
    round && module
      ? base +
          "/evidence/" +
          module +
          "?" +
          new URLSearchParams({
            round_id: round,
            limit: "12",
            offset: String(offset),
          })
      : "",
  );
  const samples = useMemo(() => {
    const byTick = new Map<number, Obj[]>();
    for (const row of frames?.data?.states || []) {
      const group = byTick.get(row.tick);
      if (group) group.push(row);
      else byTick.set(row.tick, [row]);
    }
    return Array.from(byTick);
  }, [frames]);
  const cursor = Math.min(index, Math.max(0, samples.length - 1));
  const [tick, players] = samples[cursor] || [null, []];
  const exact = useResource<Obj>(
    hit !== null
      ? base +
          "/replay/frames?" +
          new URLSearchParams({
            round_id: round,
            start: String(hit),
            end: String(hit),
            step: "1",
          })
      : "",
  );
  const points: Obj[] = hit !== null ? exact?.data?.states || [] : players;
  const map = String(data.demo.header?.map_name || "");
  const radar = maps[map];
  useEffect(() => {
    if (!playing || samples.length < 2) return;
    if (index >= samples.length - 1) {
      play(false);
      return;
    }
    const seconds = Number(frames?.data?.tick_seconds);
    const elapsed =
      Number.isFinite(seconds) && seconds > 0
        ? (samples[index + 1][0] - samples[index][0]) * seconds * 1000
        : 500;
    const timer = window.setTimeout(
      () => setIndex((n) => n + 1),
      Math.max(16, elapsed),
    );
    return () => clearTimeout(timer);
  }, [playing, index, samples, frames]);
  return (
    <section className="ops-timeline">
      <div className="ops-tablehead">
        <h2>{t("战术回放", "Tactical replay")}</h2>
        <select
          aria-label={t("回放回合", "Replay round")}
          value={round}
          onChange={(e) => {
            setRound(e.target.value);
            setIndex(0);
            setOffset(0);
            setHit(null);
            play(false);
          }}
        >
          {data.rounds.map((r) => (
            <option key={r.round_id} value={r.round_id}>
              {r.complete ? "R" : "#"}
              {r.complete && r.score_delta === 1
                ? r.score_after_total
                : r.round_number || Number(r.round_id.slice(1))}
            </option>
          ))}
        </select>
      </div>
      {(frames?.error || exact?.error) && (
        <p role="alert">{frames?.error || exact?.error}</p>
      )}
      <div className="ops-replay-grid">
        <div>
          <div className="ops-radar">
            {radar && (
              <img
                src={"/maps/" + encodeURIComponent(map) + ".png"}
                alt={map}
              />
            )}
            {radar &&
              points
                .filter((p) => Number.isFinite(p.X) && Number.isFinite(p.Y))
                .map((p) => (
                  <i
                    key={p.player_id}
                    title={p.name}
                    style={{
                      left: (p.X - radar.pos_x) / radar.scale / 10.24 + "%",
                      top: (radar.pos_y - p.Y) / radar.scale / 10.24 + "%",
                      background: p.team_num === 2 ? "#ffa34a" : "#65c6fe",
                      opacity: p.is_alive === false ? 0.45 : 1,
                    }}
                  />
                ))}
            {!radar && (
              <span>{t("无已校准底图", "Calibrated radar unavailable")}</span>
            )}
          </div>
          <div className="ops-scrub">
            <button
              disabled={samples.length < 2}
              aria-label={t("播放或暂停", "Play or pause")}
              onClick={() => {
                setHit(null);
                if (cursor === samples.length - 1) setIndex(0);
                play(!playing);
              }}
            >
              {playing ? "Ⅱ" : "▷"}
            </button>
            <input
              type="range"
              aria-label="Tick"
              min={0}
              max={Math.max(0, samples.length - 1)}
              value={cursor}
              onChange={(e) => {
                setIndex(Number(e.target.value));
                setHit(null);
                play(false);
              }}
            />
            <code>tick {hit ?? tick ?? "—"}</code>
          </div>
          {!points.length && (
            <p>
              {frames?.data
                ? t("此时刻没有位置样本", "No positions at this tick")
                : t("正在读取回合…", "Loading round…")}
            </p>
          )}
        </div>
        <div className="ops-evidence">
          <h3>{t("回合证据", "Round evidence")}</h3>
          <select
            aria-label={t("证据模块", "Evidence module")}
            value={module}
            onChange={(e) => {
              setModule(e.target.value);
              setOffset(0);
            }}
          >
            {Object.keys(data.modules).map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
          {evidence?.error && <p role="alert">{evidence.error}</p>}
          {evidence?.data?.rows.map((e, i) => (
            <button
              disabled={!Number.isFinite(e.tick)}
              key={e.evidence_id ?? i}
              onClick={() => {
                play(false);
                setHit(e.tick);
                const near = samples.findIndex(([n]) => n >= e.tick);
                setIndex(near < 0 ? Math.max(0, samples.length - 1) : near);
              }}
            >
              <code>{e.tick ?? "—"}</code>
              <span>
                {e.judgement || e.event_name || e.weapon || e.evidence_id}
              </span>
            </button>
          ))}
          {evidence?.data?.total === 0 && (
            <p>
              {t(
                "此回合没有该模块的证据",
                "No evidence for this module in this round",
              )}
            </p>
          )}
          {!!evidence?.data?.total && (
            <div className="ops-actions">
              <button
                disabled={!offset}
                onClick={() => setOffset((n) => n - 12)}
              >
                ←
              </button>
              <small>
                {offset + 1} / {evidence.data.total}
              </small>
              <button
                disabled={offset + 12 >= evidence.data.total}
                onClick={() => setOffset((n) => n + 12)}
              >
                →
              </button>
            </div>
          )}
        </div>
      </div>
      <a
        className="ops-tool-link"
        href={tools("replay", job, {
          round,
          ...(hit !== null ? { tick: String(hit) } : {}),
        })}
      >
        {t(
          "热力图、实验 3D 与片段收藏",
          "Heatmaps, experimental 3D and bookmarks",
        )}{" "}
        ↗
      </a>
    </section>
  );
}

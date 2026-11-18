import React, { useMemo, useState } from "react";
import { api } from "../app/api";
import type { Job, Metric, Obj, Result } from "../app/format";
import { metricCell, useResource } from "./resources";
import { label, tools, type Translate } from "./navigation";

import { Player } from "./Player";

const Timeline = React.lazy(() => import("./Timeline"));

export function Report({
  job,
  t,
  back,
}: {
  job: Job;
  t: Translate;
  back: () => void;
}) {
  const base = "/jobs/" + job.id;
  const result = useResource<Result>(base + "/review");
  const data = result?.data;
  const [round, setRound] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [side, setSide] = useState("");
  const stats = useResource<{
    rows: { player_id: string; metrics: Metric[] }[];
  }>(
    round
      ? base +
          "/round-stats?" +
          new URLSearchParams({ round_id: round, side: side || "both" })
      : "",
  );
  const metrics = useMemo(() => {
    const indexed = new Map<string, Map<string, Metric>>();
    function add(player: string, m: Metric) {
      let row = indexed.get(player);
      if (!row) {
        row = new Map();
        indexed.set(player, row);
      }
      if (!row.has(m.metric_id)) row.set(m.metric_id, m);
    }
    if (round)
      for (const row of stats?.data?.rows || [])
        for (const m of row.metrics) add(String(row.player_id), m);
    else
      for (const m of (data?.modules.basic_stats?.metrics || []) as Metric[]) {
        const s = m.scope;
        if (
          s.player_id &&
          (side ? s.team === (side === "T" ? 2 : 3) : s.team == null) &&
          !s.round_id &&
          !s.weapon &&
          !s.self_pose &&
          !s.distance_bucket
        )
          add(String(s.player_id), m);
      }
    return indexed;
  }, [round, side, stats, data]);
  const teams = Array.from(
    new Map<number, Obj>(
      (data?.demo.final_state || [])
        .filter((s: Obj) => [2, 3].includes(s.team_num))
        .map((s: Obj) => [s.team_num, s]),
    ).values(),
  );
  const query = {
    ...(round ? { round, scope: "round" } : {}),
    ...(side ? { side } : {}),
  };
  return (
    <article>
      <button onClick={back}>← {t("返回列表", "Back to list")}</button>
      <div className="ops-title">
        <h1>{job.map_name || t("比赛报告", "Match report")}</h1>
        <span>{label(job.status, t)}</span>
      </div>
      <p className="ops-filename">{job.filename}</p>
      {result?.error && <p role="alert">{result.error}</p>}
      {!result && <p>{t("正在读取报告…", "Loading report…")}</p>}
      {data && (
        <>
          <div className="ops-score">
            {teams.length
              ? teams.map((s) => (
                  <div key={s.team_num}>
                    <strong>{s.team_rounds_total ?? "—"}</strong>
                    <span>
                      {s.team_clan_name || t("未知队伍", "Unknown team")}
                    </span>
                  </div>
                ))
              : t("录像未提供最终比分", "Final score unavailable")}
          </div>
          <section>
            <div className="ops-tablehead">
              <h2>{t("记分板", "Scoreboard")}</h2>
              <div className="ops-actions">
                <select
                  aria-label={t("回合", "Round")}
                  value={round}
                  onChange={(e) => setRound(e.target.value)}
                >
                  <option value="">{t("整场", "All rounds")}</option>
                  {data.rounds
                    .filter((r) => r.complete)
                    .map((r) => (
                      <option key={r.round_id} value={r.round_id}>
                        R
                        {r.score_delta === 1
                          ? r.score_after_total
                          : (r.round_number ?? Number(r.round_id.slice(1)))}
                      </option>
                    ))}
                </select>
                <select
                  aria-label={t("阵营", "Side")}
                  value={side}
                  onChange={(e) => setSide(e.target.value)}
                >
                  <option value="">T + CT</option>
                  <option>T</option>
                  <option>CT</option>
                </select>
              </div>
            </div>
            {stats?.error && <p role="alert">{stats.error}</p>}
            <div className="ops-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("玩家", "Player")}</th>
                    {["K", "D", "K/D", "ADR", "KAST"].map((id) => (
                      <th key={id}>{id}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.players.map((p) => (
                    <tr key={p.player_id}>
                      <td>
                        <button
                          aria-pressed={playerId === String(p.player_id)}
                          onClick={() => setPlayerId(String(p.player_id))}
                        >
                          {p.name || p.player_id}
                        </button>
                      </td>
                      {["kills", "deaths", "kd", "adr_raw", "kast_local"].map(
                        (id) => (
                          <td key={id}>
                            {metricCell(
                              metrics.get(String(p.player_id))?.get(id),
                            )}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {playerId && (
            <Player
              key={playerId}
              data={data}
              job={job.id}
              id={playerId}
              side={side}
              t={t}
            />
          )}
          <div className="ops-actions ops-links">
            <a href={tools("analysis", job.id, query)}>
              {t("查看证据", "Inspect evidence")} ↗
            </a>
            <button
              aria-expanded={replaying}
              onClick={() => setReplaying((v) => !v)}
            >
              {replaying
                ? t("收起回放", "Close replay")
                : t("打开回放", "Open replay")}{" "}
              ▷
            </button>
            <a
              href={base.replace("/jobs", "/api/jobs") + "/export/json"}
              download
            >
              {t("导出 JSON", "Export JSON")} ↓
            </a>
          </div>
          <React.Suspense fallback={<p>…</p>}>
            {replaying && <Timeline job={job.id} data={data} t={t} />}
          </React.Suspense>
          <details className="ops-scan">
            <summary>
              {t("解析详情", "Parser details")} ·{" "}
              {Object.keys(data.modules).length} {t("个模块", "modules")}
            </summary>
            <p>SHA-256 · {data.demo.demo_hash}</p>
            {Object.entries(data.modules).map(([id, m]) => (
              <p key={id}>
                {id} · {label(m.status, t)} · {m.evidence_count ?? "—"}{" "}
                {t("条证据", "evidence items")}
              </p>
            ))}
          </details>
        </>
      )}
    </article>
  );
}

export function Archives({ t }: { t: Translate }) {
  const [revision, update] = useState(0);
  const [selected, select] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const all = useResource<Obj[]>("/profiles?r=" + revision);
  const detail = useResource<Obj>(selected ? "/profiles/" + selected : "");
  return (
    <section>
      <div className="ops-title">
        <h1>{t("玩家档案", "Player archives")}</h1>
        <span>{all?.data?.length ?? "—"}</span>
      </div>
      <form
        className="ops-actions"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError("");
          try {
            const profile = await api("/profiles", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: name.trim() }),
            });
            update((n) => n + 1);
            select(profile.id);
            setName("");
          } catch (e) {
            setError(String(e));
          } finally {
            setSaving(false);
          }
        }}
      >
        <input
          aria-label={t("档案名称", "Archive name")}
          placeholder={t("新档案名称", "New archive name")}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button disabled={saving || !name.trim()}>
          {t("创建档案", "Create archive")}
        </button>
      </form>
      {(error || all?.error || detail?.error) && (
        <p role="alert">{error || all?.error || detail?.error}</p>
      )}
      <div className="ops-list">
        {all?.data?.map((p) => (
          <div className="ops-row" key={p.id}>
            <div>
              <strong>{p.name}</strong>
              <small>
                {p.match_count} {t("场比赛", "matches")} · {p.player_count}{" "}
                {t("名玩家", "players")}
              </small>
            </div>
            <button onClick={() => select(p.id)}>{t("查看", "Open")}</button>
          </div>
        ))}
      </div>
      {all?.data?.length === 0 && (
        <p className="ops-empty">
          {t(
            "创建第一份档案，开始收录玩家。",
            "Create your first archive to collect player records.",
          )}
        </p>
      )}
      {detail?.data && (
        <>
          <h2>{detail.data.name}</h2>
          {(detail.data.entries || []).map((e: Obj) => (
            <div className="ops-row" key={e.id}>
              <div>
                <strong>{e.player_name || e.player_id}</strong>
                <small>{e.map_name || "—"}</small>
              </div>
              <a href={tools("analysis", e.job_id, { player: e.player_id })}>
                {t("来源比赛", "Source match")} ↗
              </a>
            </div>
          ))}
        </>
      )}
      <a className="ops-tool-link" href={tools("profiles")}>
        {t("收录、快照与趋势", "Collection, snapshots and trends")} ↗
      </a>
    </section>
  );
}

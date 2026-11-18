import React, { useState } from "react";
import type { Metric, Obj, Result } from "../app/format";
import { api } from "../app/api";
import { metricCell, useResource } from "./resources";
import { tools, type Translate } from "./navigation";

export function Player({
  data,
  job,
  id,
  side,
  t,
}: {
  data: Result;
  job: string;
  id: string;
  side: string;
  t: Translate;
}) {
  const [module, setModule] = useState("basic_stats");
  const [limit, setLimit] = useState(12);
  const [profile, setProfile] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const archives = useResource<Obj[]>("/profiles");
  const resource = useResource<Metric[]>(
    "/jobs/" +
      job +
      "/review/" +
      encodeURIComponent(module) +
      "/" +
      encodeURIComponent(id) +
      "?side=" +
      (side || "both"),
  );
  const metrics = resource?.data || [];
  const player = data.players.find((p) => String(p.player_id) === id);
  return (
    <section className="ops-player">
      <div className="ops-tablehead">
        <div>
          <small>
            {t("整场玩家指标", "Match-level player metrics")} ·{" "}
            {side || "T + CT"}
          </small>
          <h2>{player?.name || id}</h2>
        </div>
        <select
          aria-label={t("分析模块", "Analysis module")}
          value={module}
          onChange={(e) => {
            setModule(e.target.value);
            setLimit(12);
          }}
        >
          {Object.keys(data.modules).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </div>
      {metrics.slice(0, limit).map((m, i) => (
        <details key={module + id + i}>
          <summary>
            <span>
              {t(
                m.definition?.title || m.metric_id,
                m.definition?.title_en || m.metric_id,
              )}
            </span>
            <strong>{metricCell(m)}</strong>
          </summary>
          <p>
            {t(
              m.definition?.definition || m.metric_id,
              m.definition?.definition_en || m.metric_id,
            )}
          </p>
          <p>
            {t("已评估 / 合格样本", "Evaluated / eligible")} ·{" "}
            {m.evaluated_count ?? "—"} / {m.eligible_count ?? "—"}　
            {t("未知", "Unknown")} · {m.unknown_count ?? "—"}
          </p>
        </details>
      ))}
      {resource?.error && <p role="alert">{resource.error}</p>}
      {resource?.data && !metrics.length && (
        <p>
          {t(
            "此模块没有该筛选下的整场指标。",
            "No match-level metrics for this selection.",
          )}
        </p>
      )}
      {metrics.length > limit && (
        <button onClick={() => setLimit((n) => n + 12)}>
          {t("展开更多指标", "Show more metrics")}
        </button>
      )}
      <div className="ops-actions ops-links">
        <a href={tools("analysis", job, { player: id, side })}>
          {t("完整分析", "Full analysis")} ↗
        </a>
        {!!archives?.data?.length && (
          <>
            <select
              aria-label={t("收录到档案", "Destination archive")}
              value={profile}
              onChange={(e) => {
                setProfile(e.target.value);
                setFeedback("");
              }}
            >
              <option value="">{t("选择档案", "Choose archive")}</option>
              {archives.data.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button
              disabled={!profile || saving}
              onClick={async () => {
                setSaving(true);
                setFeedback("");
                try {
                  const out = await api("/profiles/" + profile + "/entries", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ job_id: job, player_ids: [id] }),
                  });
                  setFeedback(
                    out.entries?.[0]?.action === "already_saved"
                      ? t("已在档案中", "Already archived")
                      : t("已收录", "Saved"),
                  );
                } catch (e) {
                  setFeedback(String(e));
                } finally {
                  setSaving(false);
                }
              }}
            >
              {t("收录玩家", "Save player")}
            </button>
          </>
        )}
      </div>
      <p role="status">{feedback || archives?.error}</p>
    </section>
  );
}

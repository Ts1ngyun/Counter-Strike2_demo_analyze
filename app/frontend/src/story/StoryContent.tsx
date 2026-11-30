import PersonalWorkspace, {type WorkspaceProps} from './PersonalWorkspace';
import Icon from '../ui/Icon';
import React, { useEffect, useMemo, useState } from "react";
import type { Job, Obj, Result, Metric } from "../app/format";
import { metricDisplay, statusText } from "../app/format";
import { roundCode, roundWinner } from "../components/analysis";
import { useI18n } from "../i18n";
import { scrollToStory } from "./StoryLayout";

function useWords() {
  const { lang } = useI18n();
  return (cn: string, en: string) => (lang === "zh" ? cn : en);
}
function Heading({ en, children }: { en: string; children: React.ReactNode }) {
  return (
    <header className="chapter-heading">
      <span className="chapter-code">↘　{en}</span>
      <h2>{children}</h2>
    </header>
  );
}
function spread(key: string, content: React.ReactNode) {
  return (
    <div key={key} className="survey-change">
      {content}
    </div>
  );
}
export function StoryOpening(props:WorkspaceProps) {
  return <>
    <PersonalWorkspace {...props}/>
    <div className="story-art"><MapAtlas map={props.result?.demo.header?.map_name} jobs={props.jobs}/></div>
  </>;
}

function MapAtlas({ map, jobs }: { map?: string; jobs: Job[] }) {
  const w = useWords();
  const [maps, setMaps] = useState<Record<string, Obj>>({});
  const [selected, select] = useState("");
  const [angle, rotate] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    fetch("/maps/map_data.json", { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setMaps)
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      });
    return () => c.abort();
  }, []);
  const keys = Object.keys(maps);
  const name =
    [selected, map, "de_mirage"].find((k) => k && maps[k]) || keys[0];
  const meta = maps[name];
  return (
    <section id="story-atlas" className="terrain">
      <Heading en="FIELD ATLAS">{w("地图图册", "Map atlas")}</Heading>
      <div className="atlas-frame">
        <div className="relief">
          {meta && (
            <img
              key={name}
              src={"/maps/" + encodeURIComponent(name) + ".png"}
              alt={name}
              loading="lazy"
              style={{ transform: "rotate(" + angle + "deg)" }}
            />
          )}
          <label>
            {w("视角", "Bearing")}{" "}
            <input
              aria-label={w("地图视角", "Map bearing")}
              type="range"
              min="-180"
              max="180"
              value={angle}
              onChange={(e) => rotate(+e.target.value)}
            />
            <output>{angle}°</output>
          </label>
        </div>
        <div className="atlas-caption">
          {spread(
            name || "",
            <>
              <h3>{name?.toUpperCase() || "—"}</h3>
              <p>
                {error
                  ? w("底图索引读取失败", "Map index unavailable")
                  : w("本地雷达底图", "Local radar map")}{" "}
                · {jobs.filter((j) => j.map_name === name).length}{" "}
                {w("场收录", "matches in library")}
              </p>
              <p>
                X {meta?.pos_x ?? "—"}　Y {meta?.pos_y ?? "—"}　×{" "}
                {meta?.scale ?? "—"}
              </p>
            </>,
          )}
          <select
            aria-label={w("图册地图", "Atlas map")}
            value={name || ""}
            onChange={(e) => {
              select(e.target.value);
              rotate(0);
            }}
          >
            {keys.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}

export function RoundLedger({
  result,
  onRound,
}: {
  result: Result | null;
  onRound: (id: string) => void;
}) {
  const w = useWords();
  const [id, select] = useState("");
  const { lang } = useI18n();
  const rounds = result?.rounds || [];
  const r =
    rounds.find((item) => item.round_id === id) ||
    rounds.find((item) => item.complete) ||
    rounds[0];
  return (
    <div className="story-art">
      <section id="story-rounds" className="summary-ch calendar">
        <Heading en="ROUND LOG">{w("回合日志", "Round log")}</Heading>
        <div className="choices">
          {rounds.map((item) => (
            <button
              key={item.round_id}
              aria-pressed={r === item}
              onClick={() => select(item.round_id)}
            >
              {roundCode(item)}
            </button>
          ))}
        </div>
        <div className="planner">
          <div className="week-sheet">
            <small>{w("时间轴", "Timeline")}</small>
            <h3>{r ? roundCode(r) : "—"}</h3>
            <p>
              tick {r?.start_tick ?? "—"}　→　{r?.end_tick ?? "—"}
            </p>
          </div>
          <div className="day-note">
            <small>{w("回合结果", "Round outcome")}</small>
            <h4>{r ? roundWinner(r, lang) : "—"}</h4>
            <p>
              {r
                ? r.complete
                  ? w("计入正式统计", "Included in match stats")
                  : w("未计入正式统计", "Excluded from match stats")
                : w("尚无回合记录", "No round records yet")}
            </p>
            {r?.complete && (
              <button
                className="line-button"
                onClick={() => onRound(r.round_id)}
              >
                {w("查看单回合分析", "Inspect this round")} ↘
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export function MethodIndex({
  modules,
  result,
}: {
  modules: Obj[];
  result: Result | null;
}) {
  const w = useWords();
  const [key, select] = useState("");
  const mod = modules.find((item) => item.id === key) || modules[0];
  return (
    <div className="story-art">
      <section id="story-methods" className="summary-ch fieldwork">
        <Heading en="FIELD MANUAL">
          {w("分析手册", "Analysis handbook")}
        </Heading>
        {mod &&
          spread(
            mod.id,
            <div className="method-frame">
              <div className="survey-method-plate">
                <small>MODULE　/　{mod.version}</small>
                <strong>{mod.id.replaceAll("_", " / ")}</strong>
              </div>
              <article>
                <h3>{w(mod.title, mod.title_en || mod.title)}</h3>
                <p>
                  {w("所需数据表", "Required tables")} ·{" "}
                  {mod.requires?.tables?.join(" / ") || "—"}
                </p>
                <p>
                  {w("本场分析", "Match result")} ·{" "}
                  {result?.modules[mod.id]
                    ? statusText(result.modules[mod.id].status)
                    : "—"}
                </p>
              </article>
            </div>,
          )}
        <div className="choices">
          {modules.map((m) => (
            <button
              key={m.id}
              aria-pressed={m === mod}
              onClick={() => select(m.id)}
            >
              {w(m.title, m.title_en || m.title)}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function StoryEnd() {
  const w = useWords();
  return (
    <div className="story-art">
      <footer id="story-end" className="endstation">
        <div>
          <b className="end-brand">
            DEMO LAB<span>{w("本地复盘工作区", "Local review workspace")}</span>
          </b>
        </div>
        <div className="end-links">
          <button
            className="line-button"
            onClick={() => scrollToStory("overview")}
          >
            {w("返回比赛库", "Match library")} ↗
          </button>
          <button className="line-button" onClick={() => scrollToStory("base")}>
            {w("返回页首", "Back to top")} ↑
          </button>
        </div>
      </footer>
    </div>
  );
}

export function RecordLabel({ result }: { result: Result | null }) {
  const w = useWords();
  const demo = result?.demo;
  const fields = [
    [
      w("录像标识", "Recording"),
      demo?.source_name,
      demo?.demo_hash || "—",
      "SHA-256",
    ],
    [
      w("解析版本", "Parser"),
      demo?.parser?.name,
      demo?.parser?.version || "—",
      w("解析器版本", "Parser version"),
    ],
    [
      w("时间基准", "Timebase"),
      w("每 tick 秒数", "Seconds per tick"),
      demo?.tick_seconds ?? "—",
      "s / tick",
    ],
    [
      w("结果格式", "Result format"),
      w("分析契约", "Analysis contract"),
      result?.contract_version ?? "—",
      "schema",
    ],
  ];
  const [index, choose] = useState(0);
  const [title, name, value, unit] = fields[index];
  return (
    <div className="story-art">
      <section id="story-label" className="summary-ch lab">
        <Heading en="PROCESS LINE">
          {w("录像检验单", "Recording manifest")}
        </Heading>
        <div className="choices">
          {fields.map(([caption], i) => (
            <button
              key={i}
              aria-pressed={i === index}
              onClick={() => choose(i)}
            >
              {caption}
            </button>
          ))}
        </div>
        {spread(
          String(index),
          <div className="workbench">
            <div className="label-sheet">
              <small>CS2 DEMO LAB</small>
              <h3>{unit}</h3>
              <div className="barcode" />
              <b>{name || "—"}</b>
            </div>
            <article>
              <h3>{title}</h3>
              <p className="survey-value">{String(value)}</p>
            </article>
          </div>,
        )}
      </section>
    </div>
  );
}

export function ReviewNotes({
  job,
  result,
}: {
  job?: Job;
  result: Result | null;
}) {
  const w = useWords();
  const [selected, choose] = useState(0);
  const known = result?.rounds.filter((r) => r.complete).length;
  const articles = [
    {
      title: w("任务状态", "Job status"),
      main: job ? statusText(job.status) : "—",
      lines: [
        job?.error ||
          job?.detail ||
          w("导入录像后显示任务状态。", "Import a demo to see its job status."),
      ],
    },
    {
      title: w("回合口径", "Round coverage"),
      main:
        known == null
          ? "—"
          : String(known) + " / " + (result?.rounds.length ?? 0),
      lines: [
        w(
          "只将符合统计条件的回合计入分母。每个回合的纳入情况可在回合日志核对。",
          "Only eligible rounds enter the denominator. Check individual rounds in the round log.",
        ),
      ],
    },
    {
      title: w("报告限制", "Report limitations"),
      main: String(result?.limitations?.length ?? "—"),
      lines: result?.limitations?.length
        ? result.limitations
        : [
            w(
              "当前没有可展示的限制说明。",
              "No limitations are available for this report.",
            ),
          ],
    },
  ];
  const item = articles[selected];
  return (
    <div className="story-art">
      <section id="story-notes" className="summary-ch journal">
        <Heading en="DISPATCHES">{w("复盘简报", "Review notes")}</Heading>
        <div className="journal-layout">
          {spread(
            String(selected),
            <article className="dispatch-card">
              <div>
                <small>{job?.filename || "CS2 DEMO LAB"}</small>
                <h3>{item.main}</h3>
                {item.lines.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </article>,
          )}
          <div className="journal-list">
            <div className="choices">
              {articles.map((a, i) => (
                <button
                  key={a.title}
                  aria-pressed={selected === i}
                  onClick={() => choose(i)}
                >
                  <b>{a.title}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

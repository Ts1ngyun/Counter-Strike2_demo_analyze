import React, { useCallback, useEffect, useRef, useState } from "react";
import { version } from "../../package.json";
import { api } from "../app/api";
import type { Job } from "../app/format";
import Icon, { type IconName } from "../ui/Icon";
import { label, tools, type Translate } from "./navigation";
const Report = React.lazy(() =>
  import("./Review").then((m) => ({ default: m.Report })),
);
const Archives = React.lazy(() =>
  import("./Review").then((m) => ({ default: m.Archives })),
);
import "./console.css";

function stored(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
type Source = {
  directory: string;
  scanning: boolean;
  imported: number;
  unchanged: number;
  failed: number;
  errors: string[];
};
type Area = "library" | "queue" | "archive";
const areas: [Area, IconName, string, string][] = [
  ["library", "archive", "录像库", "Library"],
  ["queue", "stack", "任务队列", "Queue"],
  ["archive", "users", "玩家档案", "Archives"],
];
export default function Console() {
  const [theme, setTheme] = useState(() =>
    stored("cs2-console-theme", "carbon"),
  );
  const [lang, setLang] = useState(() => stored("cs2.language.v1", "zh"));
  const t: Translate = (zh, en) => (lang === "en" ? en : zh);
  const [area, setArea] = useState<Area>("library");
  const [selected, select] = useState("");
  const [matches, setMatches] = useState<Job[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [source, setSource] = useState<Source>();
  const [loaded, setLoaded] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(30);
  const input = useRef<HTMLInputElement>(null);
  const [revision, refresh] = useState(0);
  const bump = useCallback(() => refresh((n) => n + 1), []);
  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    try {
      localStorage.setItem("cs2-console-theme", theme);
      localStorage.setItem("cs2.language.v1", lang);
    } catch {}
  }, [theme, lang]);
  useEffect(() => {
    const controller = new AbortController();
    let timeout: number;
    async function poll() {
      let delay = 15000;
      try {
        const [m, j, s] = await Promise.all(
          ["/matches", "/jobs", "/demo-directory"].map((path) =>
            api(path, { signal: controller.signal }),
          ),
        );
        if (controller.signal.aborted) return;
        setMatches(m);
        setJobs(j);
        setSource(s);
        setLoaded(true);
        setSyncError("");
        if (
          s.scanning ||
          j.some((row: Job) => ["queued", "running"].includes(row.status))
        )
          delay = 1800;
      } catch (e) {
        if (!controller.signal.aborted) setSyncError(String(e));
      }
      if (!controller.signal.aborted) timeout = window.setTimeout(poll, delay);
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [revision]);
  useEffect(() => {
    api("/demo-directory/refresh", { method: "POST" })
      .then(bump)
      .catch((e) => setError(String(e)));
  }, [bump]);
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      bump();
    }
  }
  const go = (next: Area) => {
    setArea(next);
    select("");
    setSearch("");
    setLimit(30);
  };
  const active = jobs.filter((j) =>
    ["queued", "running"].includes(j.status),
  ).length;
  const rows = area === "queue" ? jobs : matches;
  const filtered = rows.filter((j) =>
    (j.filename + " " + (j.map_name || ""))
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const current =
    matches.find((j) => j.id === selected) ||
    jobs.find((j) => j.id === selected);
  const directory = (kind: "choose" | "refresh" | "disconnect") =>
    action(async () =>
      setSource(await api("/demo-directory/" + kind, { method: "POST" })),
    );
  return (
    <div className="ops" data-palette={theme}>
      <header className="ops-top">
        <a className="ops-brand" href="/">
          <i aria-hidden="true">◩</i> CS2 <b>/</b> DEMO LAB
        </a>
        <span className="ops-version">v{version}</span>
        <div className="ops-settings">
          <select
            aria-label={t("主题", "Theme")}
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
          >
            <option value="carbon">{t("碳黑", "Carbon")}</option>
            <option value="sand">{t("沙岩", "Sandstone")}</option>
            <option value="navy">{t("海军蓝", "Navy")}</option>
          </select>
          <button onClick={() => setLang(lang === "en" ? "zh" : "en")}>
            {lang === "en" ? "中文" : "EN"}
          </button>
        </div>
      </header>
      <div className="ops-body">
        <aside className="ops-rail">
          <nav>
            {areas.map(([id, icon, zh, en]) => (
              <button
                key={id}
                aria-current={area === id ? "page" : undefined}
                onClick={() => go(id)}
              >
                <Icon name={icon} />
                {t(zh, en)}
              </button>
            ))}
          </nav>
          <a className="ops-expert" href={tools("overview")}>
            <Icon name="sliders" />
            {t("详细工具", "Detailed tools")}
          </a>
        </aside>
        <main className="ops-main">
          {(error || syncError) && (
            <div role="alert" className="ops-alert">
              {error || syncError}{" "}
              <button
                onClick={() => {
                  setError("");
                  bump();
                }}
              >
                {t("刷新", "Refresh")}
              </button>
            </div>
          )}
          <React.Suspense fallback={<p role="status">…</p>}>
            {selected && current ? (
              <Report
                key={selected}
                job={current}
                t={t}
                back={() => select("")}
              />
            ) : area === "archive" ? (
              <Archives t={t} />
            ) : (
              <>
                <div className="ops-title">
                  <h1>
                    {area === "queue"
                      ? t("任务队列", "Processing queue")
                      : t("录像库", "Demo library")}
                  </h1>
                  <span>
                    {loaded ? rows.length : "—"} {t("条记录", "records")}
                  </span>
                </div>
                {area === "library" && (
                  <section className="ops-source">
                    <div
                      className="ops-blueprint"
                      role="img"
                      aria-label={t("Mirage 战术底图", "Mirage tactical map")}
                    >
                      <span>DE_MIRAGE</span>
                    </div>
                    <div className="ops-source-inner">
                      <div className="ops-kicker">DEMO SOURCE</div>
                      <h2>
                        {source?.directory
                          ? source.directory
                              .split(/[\\/]/)
                              .filter(Boolean)
                              .pop()
                          : t("连接录像目录", "Connect a demo folder")}
                      </h2>
                      <p>
                        {source?.directory ||
                          t(
                            "选择存放 .dem 的文件夹。每次打开时，自动检查子目录中的新增与变更。",
                            "Select the folder containing your .dem files. New and changed demos in its subfolders are picked up when you return.",
                          )}
                      </p>
                      <div className="ops-actions">
                        <button
                          className="ops-accent"
                          disabled={busy || source?.scanning}
                          onClick={() => directory("choose")}
                        >
                          <Icon name="archive" />
                          {source?.directory
                            ? t("更换目录", "Change folder")
                            : t("选择文件夹", "Choose folder")}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => input.current?.click()}
                        >
                          <Icon name="upload" />
                          {t("导入文件", "Import files")}
                        </button>
                        {source?.directory && (
                          <button
                            disabled={busy || source.scanning}
                            onClick={() => directory("refresh")}
                          >
                            <Icon name="refresh" />
                            {t("扫描", "Scan")}
                          </button>
                        )}
                      </div>
                      <input
                        ref={input}
                        type="file"
                        accept=".dem"
                        multiple
                        hidden
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          e.target.value = "";
                          if (files.length)
                            void action(async () => {
                              const failures: string[] = [];
                              for (const f of files) {
                                const body = new FormData();
                                body.append("file", f);
                                try {
                                  await api("/upload", {
                                    method: "POST",
                                    body,
                                  });
                                } catch (err) {
                                  failures.push(f.name + " · " + err);
                                }
                              }
                              if (failures.length)
                                throw Error(failures.join("\n"));
                            });
                        }}
                      />
                    </div>
                  </section>
                )}
                {source?.directory && area === "library" && (
                  <details
                    className="ops-scan"
                    open={source.failed > 0 || undefined}
                  >
                    <summary>
                      {source.scanning
                        ? t("扫描中", "Scanning")
                        : t("上次扫描", "Last scan")}{" "}
                      · {source.imported} {t("已处理", "processed")} /{" "}
                      {source.unchanged} {t("未变化", "unchanged")} /{" "}
                      {source.failed} {t("失败", "failed")}
                    </summary>
                    {source.errors.map((err, i) => (
                      <p key={i}>{err}</p>
                    ))}
                    <button
                      disabled={busy || source.scanning}
                      onClick={() => directory("disconnect")}
                    >
                      {t(
                        "断开目录并保留比赛",
                        "Disconnect folder and keep matches",
                      )}
                    </button>
                  </details>
                )}
                <div className="ops-tablehead">
                  <h2>
                    {area === "queue"
                      ? t("处理记录", "Job history")
                      : t("比赛索引", "Match index")}
                  </h2>
                  <label>
                    <Icon name="search" />
                    <input
                      type="search"
                      value={search}
                      placeholder={t("文件名或地图", "Filename or map")}
                      aria-label={t("搜索", "Search")}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setLimit(30);
                      }}
                    />
                  </label>
                </div>
                <div className="ops-list">
                  {filtered.slice(0, limit).map((j) => (
                    <div className="ops-row" key={j.id}>
                      <Icon name={area === "queue" ? "stack" : "file"} />
                      <div>
                        <strong>{j.filename}</strong>
                        <small>
                          {j.map_name || "—"} ·{" "}
                          {new Date(j.created * 1000).toLocaleDateString(lang)}
                        </small>
                      </div>
                      <span className={"state state-" + j.status}>
                        {label(j.status, t)}
                      </span>
                      {["succeeded", "partial"].includes(j.status) ? (
                        <button onClick={() => select(j.id)}>
                          {t("复盘", "Review")} ↗
                        </button>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              api(
                                "/jobs/" +
                                  j.id +
                                  (["queued", "running"].includes(j.status)
                                    ? "/cancel"
                                    : "/retry"),
                                { method: "POST" },
                              ),
                            )
                          }
                        >
                          {["queued", "running"].includes(j.status)
                            ? t("取消", "Cancel")
                            : t("重试", "Retry")}
                        </button>
                      )}
                    </div>
                  ))}
                  {!filtered.length && (
                    <div className="ops-empty">
                      <Icon name={area === "queue" ? "stack" : "archive"} />
                      <h3>
                        {!loaded
                          ? t("正在读取", "Loading")
                          : search
                            ? t("没有匹配的记录", "No matching records")
                            : t("暂无记录", "No records yet")}
                      </h3>
                      <p>
                        {search
                          ? t(
                              "尝试其他文件名或地图。",
                              "Try a different filename or map.",
                            )
                          : t(
                              "导入录像后，可在这里查看进度并打开复盘。",
                              "Import a demo to follow its progress and open a review.",
                            )}
                      </p>
                    </div>
                  )}
                  {filtered.length > limit && (
                    <button onClick={() => setLimit((n) => n + 30)}>
                      {t("更多记录", "Load more")}
                    </button>
                  )}
                </div>
              </>
            )}
          </React.Suspense>
          <footer className="ops-foot">
            <span>
              <i />{" "}
              {syncError
                ? t("连接异常", "Connection error")
                : loaded
                  ? t("本地服务在线", "Local service online")
                  : t("连接中", "Connecting")}
            </span>
            <span>
              {loaded ? active : "—"} {t("项任务进行中", "active jobs")}
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}

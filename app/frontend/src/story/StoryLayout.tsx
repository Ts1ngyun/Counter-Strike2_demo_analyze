import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import Icon, { type IconName } from "../ui/Icon";
import type { Tab } from "../app/chrome";
import { Spinner } from "../ui/primitives";
import "./expedition.css";
import "./story.css";

const sections = [
  ["base", "复盘总部", "Headquarters", "target"],
  ["roster", "参赛阵容", "Roster", "users"],
  ["atlas", "地图图册", "Map atlas", "map"],
  ["films", "录像选集", "Demo shelf", "play"],
  ["overview", "比赛库", "Matches", "archive"],
  ["rounds", "回合日志", "Rounds", "clock"],
  ["methods", "分析手册", "Methods", "file"],
  ["analysis", "对局分析", "Analysis", "pulse"],
  ["replay", "回放", "Replay", "play"],
  ["label", "录像检验单", "Manifest", "file"],
  ["profiles", "玩家档案", "Archives", "stamp"],
  ["jobs", "任务队列", "Jobs", "stack"],
  ["notes", "复盘简报", "Notes", "info"],
  ["end", "索引", "Index", "list"],
] as const;

// A direct jump may initially encounter placeholders above its destination.
let cancelJump: (() => void) | undefined;
export function scrollToStory(id: string, detailId?: string) {
  cancelJump?.();
  let frame = 0;
  function align() {
    frame = 0;
    const chapter = document.getElementById("story-" + id);
    const detail = detailId && document.getElementById(detailId);
    const target = detail && chapter?.contains(detail) ? detail : chapter;
    if (target) target.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(align);
  }
  const observer = new ResizeObserver(schedule);
  observer.observe(document.body);
  const deadline = window.setTimeout(stop, 8000);
  const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(deadline);
    observer.disconnect();
    inputs.forEach((name) => window.removeEventListener(name, stop, true));
    cancelJump = undefined;
  }
  cancelJump = stop;
  inputs.forEach((name) =>
    window.addEventListener(name, stop, { passive: true, capture: true }),
  );
  schedule();
}

function currentChapter() {
  const marker = Math.min(innerHeight * 0.35, 210);
  const seen = sections.filter(
    ([id]) =>
      (document.getElementById("story-" + id)?.getBoundingClientRect().top ??
        Infinity) <= marker,
  );
  return seen.at(-1)?.[0] || "base";
}
export function correspondingModule(): Tab {
  switch (currentChapter()) {
    case "analysis":
    case "methods":
    case "rounds":
      return "analysis";
    case "replay":
      return "replay";
    case "profiles":
    case "label":
      return "profiles";
    case "jobs":
    case "notes":
      return "jobs";
    default:
      return "overview";
  }
}

export function useOnScreen(id: string, enabled: boolean) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = document.getElementById(id);
    if (!enabled || !el) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [id, enabled]);
  return visible;
}

export function StoryNav({
  onSettings,
  onJump,
}: {
  onSettings: () => void;
  onJump: (tab: Tab) => void;
}) {
  const { lang, t } = useI18n();
  const [current, setCurrent] = useState("base");
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      setCurrent(currentChapter());
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(document.body);
    measure();
    return () => {
      cancelJump?.();
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return (
    <aside className="survey-rail">
      <button
        className="survey-mark"
        onClick={() => scrollToStory("base")}
        aria-label="CS2 Demo Lab"
      >
        CS<span>/</span>2
      </button>
      <nav aria-label={lang === "zh" ? "长页章节" : "Page chapters"}>
        {sections.map(([id, cn, en, icon]) => (
          <button
            key={id}
            aria-current={current === id ? "location" : undefined}
            onClick={() =>
              ["overview", "analysis", "replay", "profiles", "jobs"].includes(
                id,
              )
                ? onJump(id as Tab)
                : scrollToStory(id)
            }
          >
            <Icon name={icon as IconName} size={16} />
            <span>{lang === "zh" ? cn : en}</span>
          </button>
        ))}
      </nav>
      <button
        className="survey-settings"
        onClick={onSettings}
        aria-label={t("common.settings")}
      >
        <Icon name="settings" size={18} />
        <span>{t("common.settings")}</span>
      </button>
    </aside>
  );
}

export function StoryChapter({
  id,
  continuous,
  hidden,
  eager,
  children,
}: {
  id: Tab;
  continuous: boolean;
  hidden?: boolean;
  eager?: boolean;
  children: React.ReactNode;
}) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const [visited, setVisited] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !continuous || eager || visited) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisited(true);
          observer.disconnect();
        }
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [continuous, eager, visited]);
  const item = sections.find(([key]) => key === id)!;
  return (
    <section
      ref={ref}
      hidden={hidden}
      id={"story-" + id}
      aria-label={lang === "zh" ? item[1] : item[2]}
      className={continuous ? "survey-tool" : "module-slot"}
    >
      <React.Suspense fallback={<Spinner label={t("common.loading")} />}>
        {!continuous || visited || eager ? (
          children
        ) : (
          <div className="survey-placeholder">
            <h2>{lang === "zh" ? item[1] : item[2]}</h2>
          </div>
        )}
      </React.Suspense>
    </section>
  );
}

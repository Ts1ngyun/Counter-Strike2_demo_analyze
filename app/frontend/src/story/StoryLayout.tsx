import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import Icon, { type IconName } from "../ui/Icon";
import type { Tab } from "../app/chrome";
import { Spinner } from "../ui/primitives";
import "./expedition.css";
import "./story.css";

const sections = [
  ["base", "复盘工作台", "Review desk", "target"],
  ["roster", "玩家表现", "Player form", "users"],
  ["films", "最近录像", "Recent demos", "play"],
  ["atlas", "地图图册", "Map atlas", "map"],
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
export function correspondingModule(active: Tab): Tab {
  const activeRect = document.getElementById('story-' + active)?.getBoundingClientRect();
  if (activeRect && activeRect.top < innerHeight && activeRect.bottom > 52) return active;
  // The reading marker can still be in the preceding chapter while the user
  // is already working on the map or timeline below it.
  let visibleChapter = currentChapter();
  let largest = 0;
  for (const [id] of sections) {
    const rect = document.getElementById('story-' + id)?.getBoundingClientRect();
    if (!rect) continue;
    const visible = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
    if (visible > largest) {
      largest = visible;
      visibleChapter = id;
    }
  }
  switch (visibleChapter) {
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
    const chapters = sections.map(([id]) => document.getElementById("story-" + id));
    let offsets: number[] = [];
    const update = () => {
      const marker = scrollY + Math.min(innerHeight * 0.35, 210);
      let index = offsets.length - 1;
      while (index > 0 && offsets[index] > marker) index--;
      setCurrent(sections[Math.max(0, index)][0]);
    };
    const measure = () => {
      offsets = chapters.map(el => el ? el.getBoundingClientRect().top + scrollY : Infinity);
      update();
    };
    const observer = new ResizeObserver(measure);
    chapters.forEach(el => el && observer.observe(el));
    observer.observe(document.body);
    measure();
    window.addEventListener("scroll", update, {passive:true});
    return () => {
      cancelJump?.();
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, []);
  function jump(id: string) {
    if (["overview", "analysis", "replay", "profiles", "jobs"].includes(id)) onJump(id as Tab);
    else scrollToStory(id);
  }
  return (
    <aside className="survey-rail">
      <button
        className="survey-mark"
        onClick={() => scrollToStory("base")}
        aria-label="CS2 Demo Lab"
      >
        CS<span>/</span>2
      </button>
      <select className="compact-navigation" value={current} aria-label={lang === 'zh' ? '长页章节' : 'Page chapters'} onChange={e=>jump(e.target.value)}>
        {sections.map(([id, cn, en])=><option key={id} value={id}>{lang === 'zh' ? cn : en}</option>)}
      </select>
      <nav aria-label={lang === "zh" ? "长页章节" : "Page chapters"}>
        {sections.map(([id, cn, en, icon]) => (
          <button
            key={id}
            aria-current={current === id ? "location" : undefined}
            onClick={() => jump(id)}
          >
            <Icon name={icon as IconName} size={16} />
            <span className="chapter-link-label">{lang === "zh" ? cn : en}{lang === "zh" && <small lang="en" aria-hidden="true">{en}</small>}</span>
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
  const [visited, setVisited] = useState(!continuous && !hidden);
  useEffect(() => {
    const el = ref.current;
    if (visited || eager || hidden || !el) return;
    if (!continuous) {
      setVisited(true);
      return;
    }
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
  }, [continuous, eager, visited, hidden]);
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
        {(!continuous && !hidden) || visited || eager ? (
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

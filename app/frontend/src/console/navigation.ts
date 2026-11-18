export type Translate = (zh: string, en: string) => string;
export function tools(
  view: string,
  job = "",
  extra: Record<string, string> = {},
) {
  return "?" + new URLSearchParams({ view, ...(job ? { job } : {}), ...extra });
}
export function label(status: string, t: Translate) {
  const names: Record<string, string> = {
    partial: "部分可用",
    succeeded: "已完成",
    running: "分析中",
    queued: "排队中",
    failed: "失败",
    cancelled: "已取消",
  };
  return t(names[status] || status, status);
}

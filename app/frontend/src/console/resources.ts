import { useEffect, useState } from "react";
import { api } from "../app/api";
import { type Metric, metricDisplay } from "../app/format";
export function useResource<T>(path: string) {
  const [record, setRecord] = useState<{
    path: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal })
      .then((data) => setRecord({ path, data }))
      .catch((e) => {
        if (!controller.signal.aborted) setRecord({ path, error: String(e) });
      });
    return () => controller.abort();
  }, [path]);
  return record?.path === path ? record : undefined;
}

export function metricCell(metric?: Metric) {
  if (metric?.value == null) return "—";
  const display = metricDisplay(metric);
  return display.text + display.suffix;
}

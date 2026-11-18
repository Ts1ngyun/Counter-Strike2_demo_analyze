import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import Console from "./console/Console";

const Tools = lazy(() => import("./DetailedTools"));
const query = new URLSearchParams(location.search);
const detail =
  ["view", "job", "module", "intro"].some((key) => query.has(key)) &&
  !query.has("desk");
createRoot(document.getElementById("root")!).render(
  detail ? (
    <Suspense fallback={<p>Loading…</p>}>
      <Tools />
    </Suspense>
  ) : (
    <Console />
  ),
);

<div align="center">

# CS2 Demo Evidence Lab

**An offline, evidence-first workspace for Counter-Strike 2 demo analysis, 2D/3D replay, and match review.**

**English** · [简体中文](README.zh-CN.md)

[![Version](https://img.shields.io/badge/version-2.0.0--alpha.3-f5c518?style=flat-square)](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS%20arm64%20(Dev)-2563eb?style=flat-square)](app/docs/MAC_DEVELOPMENT.md)
[![Python](https://img.shields.io/badge/Python-3.12-3776ab?style=flat-square&logo=python&logoColor=white)](app/requirements.lock)
[![Frontend](https://img.shields.io/badge/React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Three.js-111827?style=flat-square&logo=react&logoColor=61dafb)](app/frontend/package.json)
[![Offline](https://img.shields.io/badge/mode-100%25%20Local%20%26%20Offline-16a34a?style=flat-square)](#quick-start)
[![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC%20BY--NC%204.0-dc2626?style=flat-square)](LICENSE)

[Features](#key-features) · [Screenshots](#interface-preview) · [Quick Start](#quick-start) · [Workflow](#review-workflow) · [Limitations](#data-principles-storage-and-limitations) · [Development](#development-and-testing) · [Docs](#documentation) · [License](#license)

</div>

> [!NOTE]
> **v2.0.0-alpha.3 Preview ([`codex/v2-analytics`](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/tree/codex/v2-analytics))** — Windows x64 Web shell preview with prebuilt UI, 3D Theater, Rating Lab, and experimental `.dem` editing (`main` currently holds the `1.2.0` baseline; active v2 source lives on `codex/v2-analytics`). Windows hardware acceptance is still in progress. See the [v2 User Guide](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/USER_GUIDE.md), [Pre-package Review](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/PREPACKAGE_REVIEW.md), and [GitHub Releases](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases).

---

## Overview

**CS2 Demo Evidence Lab** turns raw Counter-Strike 2 `.dem` (`PBDEMS2`) recordings into verifiable player statistics, calibrated Rating breakdowns, reviewable combat & flash clips, spatial heatmaps, and synchronized 2D/3D tactical replays.

- **Evidence comes first:** Every metric retains its supporting tick and event records and explicitly separates **observed facts**, **estimates**, and **unavailable data**—missing observations stay unknown instead of silently becoming zeroes.
- **100% local & offline:** Powered by **Python / FastAPI / DuckDB / Polars / demoparser2** and **React / TypeScript / Vite / Three.js**. After initial dependency setup, all parsing, analysis, charts, radar maps, and exports run locally with no cloud account or uploads.
- **Bilingual UI & themes:** Includes full Chinese and English interfaces with layered metric explanations, four appearance themes (`Signal`, `Midnight`, `Sepia`, `Frost`), and responsive layouts for desktop and narrow windows.

---

## Interface Preview

<table>
  <tr>
    <td width="50%" align="center">
      <img src="app/frontend/tests/screenshots/report-1080p.jpg" alt="Match Report (Signal theme)" />
      <br /><sub><b>Match Report & Round Ledger</b> (Signal theme)</sub>
    </td>
    <td width="50%" align="center">
      <img src="app/frontend/tests/screenshots/analysis-768p.jpg" alt="Match Analysis (Sepia theme)" />
      <br /><sub><b>Player Analysis & Side Split</b> (Sepia theme)</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="app/frontend/tests/screenshots/replay-1440p.jpg" alt="2D Tactical Replay (Midnight theme, English UI)" />
      <br /><sub><b>Offline 2D Tactical Replay & Timeline</b> (Midnight theme, English UI)</sub>
    </td>
  </tr>
</table>

<sub>Screenshots highlight the rebuilt match report, analysis workspace, and 2D replay; v2.0.0-alpha.3 additionally introduces the 3D Theater, Clip Studio, Rating Lab, Economy Timeline, and point-cloud match switcher.</sub>

---

## Key Features

### 3D Theater, Clip Studio & Experimental Demo Editor
- **Synchronized 3D Theater (Three.js):** Shared match, round, tick, playback speed, and player context with 2D replay. Switch alive players (`[` / `]`), toggle Follow and First-Person (`V`), reset camera (`Home`), or enable the auto-director for 2-second event framing.
- **Studio Preview Controls:** Switch local skies (Studio, Dusk, Night, Black, Green Screen, or imported 2:1 panoramas), toggle HUD overlays/ground grids, apply Sandstone/Graphite/Blueprint materials when `.mesh` collision maps are present, and preview local weapon finishes and custom PNG stickers.
- **Clip Studio & Video Recording:** Mark clip In/Out points, loop segments, save and export highlight playlists as JSON, record silent **16:9** or **9:16** footage (up to 90s, 1080p short edge), and copy CS2 console commands (`playdemo`, `demo_gototick`, speed, HUD, skybox, viewmodel).
- **Experimental `.dem` Rewriter:** Write sky tint/toggle and up to **4 per-weapon rules** (finish ID, pattern template, wear, and 5 sticker slots) into an isolated `.dem` copy with SHA-256 original protection and read-back verification *(optional Rust tool)*.

### Rating Lab & Economy Timeline
- **Local Rating 3.0 Approximation (`lab-calibrated-1`):** Six-component breakdown (Kills, Damage, Survival, KAST, Multi-kill/Extra Kills, Pre-plant Swing) calibrated locally with a holdout MAE of **0.0767** across 20 full-map pro records, alongside same-match relative **Lab Rating 3** and community **Rating 2** estimates.
- **Economy Timeline:** Round-by-round freeze-end equipment values for both teams and individual players, with click-to-tick replay jumps.

### Analysis Modules

| Module | Status | What you can review |
| --- | :---: | --- |
| **Basic Match Stats** (`basic_stats`) | Active | Player & round stats, effective vs. raw ADR, KAST, opening duels, multi-kills, clutches, Rating Lab, and Round Swing. |
| **Player Ability** (`player_ability`) | Active | Side-aware (`Both` / `T` / `CT`) ability groups covering firepower, trading, opening duels, survival/clutch, sniping, and utility. |
| **Combat & Death Review** (`combat_review`) | Active | Event timelines, pre-combat player states, priority review tags, manual notes/conclusions, and direct replay jumps. |
| **Aim Change Around Duels** (`head_line`) | Active | Vertical pitch changes before kills, before deaths, and before the first shot in non-kill sequences (plus experimental geometry view). |
| **Counter-Strafe & First Shot** (`stop_shooting`) | Active | Movement-to-first-shot and low-speed shot readiness (34% max-speed reference), weapon-group filters, and per-shot evidence. |
| **Spray & Recoil Description** (`recoil_control`) | Active | Sampled aim trajectories, attack-input observations, and shot-to-damage associations without inventing an unsupported accuracy score. |
| **Flash Analysis** (`utility_analysis`) | Active | Per-flash enemy, teammate, and self blind records, game-recorded flash assists, post-flash kills, and replay links. |
| **Role Tendency** (`role_analysis`) | Active | Observed sniper and rifle shot shares based strictly on weapon fire events (does not infer tactical roles). |
| **Fun Stats** (`fun_stats`) | Active | Concise teammate-flash incident summary derived strictly from native blind events. |
| **Positioning Analysis** (`positioning_analysis`) | Planned | Reserved module interface; currently disabled. |

### 2D Tactical Replay, Heatmaps & Personal Archives
- **Offline 2D Replay & Spatial Heatmaps:** Bundled offline radar maps, world-coordinate mode, custom map calibration, tactical/utility/combat/economy layers, multi-floor Z slicing, bookmarks, notes, and map drawings. Inspect spatial heatmaps (`fire`, `death`, `throw`, `detonation`, `utility`) per match or aggregated across an archive.
- **Multi-Folder Library & Personal Archives:** Drag-and-drop batch `.dem` import or index local demo folders filtered by SteamID. Group multiple SteamIDs under one personal archive with isolated per-ID trends, duplicate-match protection, versioned historical snapshots, and CSV / JSON / offline HTML export.

---

## Quick Start

### Option A: Windows x64 Prebuilt Release *(Recommended)*

**Requirements:** **Python 3.12 (64-bit)** installed with `Add Python to PATH` enabled. **Node.js is not required**—the release ZIP ships with the prebuilt Web UI.

1. Download **`CS2-Demo-Lab-2.0.0-alpha.3-windows-x64.zip`** from [GitHub Releases](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases) *(do not use GitHub's auto-generated "Source code" archive unless you plan to build the frontend yourself)*.
2. Extract the full ZIP into a writable directory (keep `START.cmd` and `STOP.cmd` next to the `app/` folder).
3. Double-click **`START.cmd`**.
   - On first launch, it creates `app/.venv` and installs locked Python dependencies *(requires Internet access once)*.
   - Once ready, it opens an Edge or Chrome standalone app window (or falls back to your default browser at [http://127.0.0.1:8765](http://127.0.0.1:8765)).
4. Import `.dem` files (or connect local demo directories) and open a completed match to start reviewing.
5. Double-click **`STOP.cmd`** when finished to stop the background local server.

> [!TIP]
> After the initial dependency setup, demo parsing, analysis, bundled radar maps, and 2D/3D replay all work **completely offline**.

### Option B: Run from Source (Windows x64 & Apple Silicon Mac Dev)

> **Platform policy:** **Windows x64** is the supported end-user platform. **Apple Silicon Mac (`arm64`)** is supported as a development host only—see [Mac Development Guide](app/docs/MAC_DEVELOPMENT.md).

**Requirements:** Python **3.12** and Node.js **24 LTS**.

<details>
<summary><b>Windows x64 (Source Checkout)</b></summary>

```powershell
git clone -b codex/v2-analytics https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze.git
cd Counter-Strike2_demo_analyze
# First run installs Python & Node dependencies and builds the frontend
.\START.cmd
# Stop the local server
.\STOP.cmd
```

</details>

<details>
<summary><b>macOS Apple Silicon (Development Host Only)</b></summary>

```bash
git clone -b codex/v2-analytics https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze.git
cd Counter-Strike2_demo_analyze

# First-time setup (native arm64 Python 3.12 + Node.js 24 LTS)
bash app/dev-mac.sh setup

# Start local server at http://127.0.0.1:8765 (Ctrl+C to stop)
bash app/dev-mac.sh start

# Optional: run Vite HMR dev server in a second terminal
bash app/dev-mac.sh frontend
```

You can also double-click `DEV-MAC.command` after setup to start the local dev preview.

</details>

### Optional Add-ons

- **3D Map Collision Meshes (`.mesh`):** The release package omits map collision meshes to stay lightweight. Place compatible `AWMH-1` mesh files (e.g., `de_mirage.mesh`) into `app/data/replay-maps/`, or load one directly in the 3D replay UI. Radar and world-coordinate views work without meshes.
- **Experimental `.dem` File Rewriter:** Requires Git, Rust stable, and a native linker. Install once with Internet access from the `app/` directory:
  ```powershell
  # Windows (inside app/)
  .venv\Scripts\python.exe scripts\install_demo_writer.py
  ```
  ```bash
  # macOS dev (inside app/)
  .venv/bin/python scripts/install_demo_writer.py
  ```

---

## Review Workflow

1. **Import & Index:** Drop `.dem` files into the workbench or connect local demo folders and filter by SteamID.
2. **Read the Match:** Open the Match Report for rosters, round ledger, Economy Timeline, and Rating Lab (`Both` / `T` / `CT`).
3. **Inspect Evidence & Replay:** Drill into combat clips, aim windows, counter-strafing, flash records, or Swing events, then jump straight to the exact tick in synchronized **2D / 3D Replay** to loop moments, add bookmarks, or record clips in **Clip Studio**.
4. **Track Over Time:** Save one or more SteamIDs from the match to a **Personal Archive**. Each SteamID tracks its own trends without double-counting duplicate matches, while re-analyses preserve earlier snapshots.

---

## Data Principles, Storage, and Limitations

- **Evidence & unknown preservation:** Missing observations stay marked as unknown rather than being coerced to zero. Estimates, partial coverage, and small-sample warnings are labeled explicitly.
- **Knife rounds excluded:** Rounds containing only melee attacks and no firearm events (such as knife-for-sides rounds) are tagged as knife rounds and excluded from match statistics even if the server recorded a score.
- **Rating 3.0 approximation scope:** Fitted locally on 3 pro maps and evaluated on 2 holdout maps (20 full-map records, MAE `0.0767`; higher T/CT side-level error). Useful for match review and contribution breakdown, not a substitute for official HLTV rankings.
- **Descriptive aim & flash boundaries:** Smaller vertical aim spans do not prove optimal crosshair placement; aim trajectories are not bullet impacts. When native blind events are absent, state-derived flash records are labeled as estimates rather than full player-screen reconstructions.
- **Replay & `.dem` editing boundaries:** Bundled radar assets may differ from older/newer demo map versions, and 2D/3D replays do not reconstruct exact visibility, smoke occlusion, or full client rendering. The experimental `.dem` rewriter passes file-level read-back checks; Windows in-game visual verification is still pending.
- **Planned module:** `positioning_analysis` remains disabled with a reserved interface (`role_analysis` is active for weapon shot tendency only).
- **Local storage (`app/data/`):** Imported demos, Parquet fact caches, SQLite databases (`jobs.sqlite`, `profiles.sqlite`), and `demo-edits/` live under `app/data/` (excluded from Git). **Always stop the server before backing up or migrating `app/data/`** so SQLite WAL files stay consistent. Archived metric snapshots remain readable without the original job, while replay requires the corresponding parsed facts or original `.dem`.

---

## Development and Testing

```text
├── START.cmd / STOP.cmd / DEV-MAC.command   # Launchers
├── docs/v2/                                 # v2 architecture, user guide, rating study & validation
└── app/
    ├── backend/                             # FastAPI routers, DuckDB/Polars pipeline, analysis modules
    ├── frontend/                            # React 19 + TypeScript + Vite + Three.js Web UI
    ├── module_template/                     # Starter template for new analysis modules
    ├── scripts/                             # Packaging, calibration, golden-demo & writer installers
    ├── tests/                               # Backend pytest suite (460+ tests)
    ├── tools/demo_writer/                   # Pinned Rust demo rewriter patch & AGPL license
    └── docs/                                # Core technical docs, contracts & algorithm notes
```

### Run Tests & Build

**Windows (from repo root):**
```powershell
app\.venv\Scripts\python.exe -X utf8 -m pytest app\tests -q
node --test app\frontend\tests\replay-pose.mjs
npm.cmd run build --prefix app\frontend
```

**macOS Apple Silicon dev (from repo root):**
```bash
bash app/dev-mac.sh test
node --test app/frontend/tests/replay-pose.mjs
npm run build --prefix app/frontend
```

---

## Documentation

> Most detailed technical documentation is currently written in Chinese.

### v2 Preview Docs (`docs/v2/`)
- [v2 User Guide](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/USER_GUIDE.md) — Local review, Rating Lab, 3D Theater, Clip Studio, and `.dem` export
- [Pre-package Review & Rating Study Results](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/PREPACKAGE_REVIEW.md) — Holdout errors, performance benchmarks, and verification scope
- [v2 Data Pipeline & Architecture](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/ARCHITECTURE.md) — End-to-end flow from `.dem` to evidence and snapshots
- [Rating Study Methodology](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/RATING_STUDY.md) · [Roadmap](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/ROADMAP.md) · [Validation Report](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/VALIDATION_REPORT.md)

### Core Technical Docs (`app/docs/`)
- [Core User Guide](app/docs/README.md) · [Mac Development Workflow](app/docs/MAC_DEVELOPMENT.md)
- [Algorithms & Limitations](app/docs/ALGORITHMS.md) · [Data & Timing Contracts](app/docs/CONTRACTS.md)
- [2D Replay Behavior](app/docs/REPLAY.md) · [3D Coordinate Preview](app/docs/REPLAY_COORDINATE_PREVIEW.md)
- [Combat & Aim Review](app/docs/COMBAT_REVIEW.md) · [Match Highlights & Clutches](app/docs/STATIC_MATCH_HIGHLIGHTS.md)
- [Spatial Analysis API](app/docs/SPATIAL_API.md) · [Player Dashboard API](app/docs/PLAYER_DASHBOARD_API.md)
- [Archives & V3 Review Notes](app/docs/REVIEW_V3.md) · [Module Extension Guide](app/docs/EXTENDING.md)

---

## License

This project is licensed under the **[Creative Commons Attribution-NonCommercial 4.0 International License (CC BY-NC 4.0)](LICENSE)**.

- **Allowed:** Free to use, copy, modify, adapt, and redistribute for **non-commercial purposes** with attribution.
- **Not allowed:** Any **commercial use** without explicit permission from the author.

> Third-party assets and optional components listed below retain their own respective licenses.

---

## Third-Party Assets & Licenses

- **Radar maps:** Sourced from [Awpy-data](https://github.com/pnxenopoulos/awpy-data) / Valve Corporation. See [map asset notice](app/frontend/public/maps/NOTICE.txt) for provenance and copyright terms. No affiliation with or endorsement by Valve is claimed.
- **3D rendering:** Powered by Three.js ([MIT License](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/app/frontend/public/licenses/three.txt)).
- **Optional demo rewriter:** Pinned to upstream `nskinz-demo-rewriter`; patches and license terms are located in [`app/tools/demo_writer/`](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/app/tools/demo_writer/COPYING) (AGPL).
- **Fonts & dependencies:** Bundled fonts (HarmonyOS Sans SC, Saira, Caveat, Barlow Condensed) and third-party packages retain their respective licenses.

<div align="center">

# CS2 Demo Evidence Lab

**面向 Counter-Strike 2 的本地离线 Demo 分析、2D/3D 回放与比赛复盘工作台。**

**简体中文** · [English](README.en.md)

[![Version](https://img.shields.io/badge/版本-2.0.0--alpha.3-f5c518?style=flat-square)](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases)
[![Platform](https://img.shields.io/badge/平台-Windows%20x64%20%7C%20macOS%20arm64%20(开发)-2563eb?style=flat-square)](app/docs/MAC_DEVELOPMENT.md)
[![Python](https://img.shields.io/badge/Python-3.12-3776ab?style=flat-square&logo=python&logoColor=white)](app/requirements.lock)
[![Frontend](https://img.shields.io/badge/React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Three.js-111827?style=flat-square&logo=react&logoColor=61dafb)](app/frontend/package.json)
[![Offline](https://img.shields.io/badge/运行模式-100%25%20本地离线-16a34a?style=flat-square)](#快速开始)
[![License: CC BY-NC 4.0](https://img.shields.io/badge/协议-CC%20BY--NC%204.0%20非商用-dc2626?style=flat-square)](LICENSE)

[核心功能](#核心功能) · [界面预览](#界面预览) · [快速开始](#快速开始) · [复盘流程](#复盘流程) · [数据与限制](#数据原则存储与已知限制) · [开发与测试](#开发与测试) · [文档导航](#文档导航) · [许可协议](#许可协议)

</div>

> [!NOTE]
> **v2.0.0-alpha.3 预览版（[`codex/v2-analytics`](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/tree/codex/v2-analytics)）** — Windows x64 Web 独立窗口预览版，内置预构建前端、3D 放映室、Rating Lab 与实验性 `.dem` 文件编辑（当前 `main` 分支保留 `1.2.0` 稳定基线，最新源码位于 `codex/v2-analytics`）。Windows 真机验收仍在进行中。详见 [v2 使用指南](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/USER_GUIDE.md)、[封装前评估报告](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/PREPACKAGE_REVIEW.md) 与 [GitHub Releases](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases)。

---

## 项目简介

**CS2 Demo Evidence Lab** 可将原始 Counter-Strike 2 `.dem`（`PBDEMS2`）比赛录像转化为可溯源的玩家统计、本地校准的 Rating 贡献分解、可复查的交战与闪光片段、空间热力图，以及同步的 2D / 3D 战术回放。

- **证据优先：** 每项指标均保留对应的 tick 与事件证据，明确区分**观测事实**、**估计值**与**不可用/未知数据**，绝不把缺失观测静默补零。
- **完全本地离线：** 基于 **Python / FastAPI / DuckDB / Polars / demoparser2** 与 **React / TypeScript / Vite / Three.js** 构建。首次安装依赖后，解析、分析、图表、内置雷达与导出全部在本地完成，无需云账号，不上传录像。
- **中英双语界面与多主题：** 应用界面与指标说明完整支持中文 / 英文切换，提供四套主题（`Signal` 黑白黄、`Midnight` 深色、`Sepia` 纸色、`Frost` 冰蓝），并适配宽屏与窄窗口布局。

---

## 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="app/frontend/tests/screenshots/report-1080p.jpg" alt="比赛报告（Signal 主题）" />
      <br /><sub><b>比赛报告与回合账本</b>（Signal 主题）</sub>
    </td>
    <td width="50%" align="center">
      <img src="app/frontend/tests/screenshots/analysis-768p.jpg" alt="对局分析（Sepia 主题）" />
      <br /><sub><b>对局分析与阵营分侧</b>（Sepia 主题）</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="app/frontend/tests/screenshots/replay-1440p.jpg" alt="离线 2D 战术回放（Midnight 主题 · 英文界面）" />
      <br /><sub><b>离线 2D 战术回放与时间轴</b>（Midnight 主题 · 英文界面）</sub>
    </td>
  </tr>
</table>

<sub>以上截图展示重构后的比赛报告、对局分析与 2D 离线回放；v2.0.0-alpha.3 进一步新增了 3D 放映室、剪辑工作室、Rating Lab、经济时间轴与地图点云工作台。</sub>

---

## 核心功能

### 3D 放映室、剪辑工作室与实验性 Demo 编辑
- **同步 3D 放映室（Three.js）：** 与 2D 回放共享比赛、回合、tick、倍速与观察目标。支持 `[` / `]` 切换存活选手、`V` 切换跟随与第一人称、`Home` 复位当前镜头，以及自动导播（击杀/下包事件 2 秒自动切镜）。
- **剪辑工作室预览：** 支持切换天空（棚拍、暮色、夜幕、黑底、绿幕或本地 2:1 全景图）、控制画面标注与地面网格；加载 `.mesh` 碰撞地图后可切换砂岩、石墨与蓝图材质，并支持本地枪械涂装与透明 PNG 贴纸预览。
- **片段剪辑与本地录制：** 标记入点/出点、片段循环播放、导出集锦清单 JSON；支持录制无声 **16:9 横屏** 或 **9:16 竖屏** 视频（最长 90 秒，短边最高 1080p），并可一键复制 CS2 控制台指令（`playdemo`、`demo_gototick`、倍速、HUD、天空盒与持枪视角）。
- **实验性 `.dem` 文件重写：** 可将地图天空调色/关闭以及最多 **4 条不同枪型规则**（涂装 ID、图案模板、磨损与 5 个贴纸槽）写入独立 `.dem` 副本，全程保护原片 SHA-256 并逐条回读校验*（需另行安装可选 Rust 工具）*。

### Rating Lab 与经济时间轴
- **本地 Rating 3.0 近似值（`lab-calibrated-1`）：** 展示六项评分贡献分解（击杀、伤害、存活、KAST、多杀/额外击杀、下包前 Swing）；在两张留出职业地图（20 条整图记录）上的平均绝对误差（MAE）为 **0.0767**。同时保留同场相对指数 **Lab Rating 3** 与社区 **Rating 2** 估算。
- **开局经济时间轴：** 逐回合展示冻结结束时 T/CT 双方装备总值与个人装备值，点击任意回合直接跳转对应 tick。

### 核心分析模块

| 模块 | 状态 | 可查看内容 |
| --- | :---: | --- |
| **基础比赛统计** (`basic_stats`) | 已启用 | 玩家与回合统计、有效/原始 ADR、KAST、首杀首死、多杀、残局、Rating Lab 与 Round Swing。 |
| **能力明细与评分** (`player_ability`) | 已启用 | 按实际回合阵营重算（`双方` / `T` / `CT`）的火力、补枪、首杀、存活/残局、狙击与道具能力组。 |
| **交战与死亡复盘** (`combat_review`) | 已启用 | 事件时间线、交战前状态、复盘优先级标签、人工标注与备注，支持直接跳转回放。 |
| **交战瞄准变化** (`head_line`) | 已启用 | 击杀前、死亡前及非击杀交战首枪前的垂直瞄准变化窗口（另保留实验几何头线视图）。 |
| **急停与停步开枪** (`stop_shooting`) | 已启用 | 移动后首枪达标率与开枪低速达标率（34% 最大移速参考线），支持武器范围切换与逐枪证据。 |
| **连续射击与压枪** (`recoil_control`) | 已启用 | 视角轨迹采样、攻击输入观测与弹序-伤害事件关联，不虚构无依据的压枪准度分。 |
| **闪光弹分析** (`utility_analysis`) | 已启用 | 逐颗闪光的敌人、队友与自闪记录、游戏记录闪光助攻、闪后击杀关联及回放跳转。 |
| **人物定位分析** (`role_analysis`) | 已启用 | 基于真实枪械开火观测的狙击/步枪使用倾向（不推断战术职责）。 |
| **趣味统计** (`fun_stats`) | 已启用 | 严格基于原生致盲事件的“闪到队友”简明汇总。 |
| **选位分析** (`positioning_analysis`) | 规划中 | 已预留模块接口，当前保持禁用。 |

### 2D 战术回放、空间热力图与个人存档
- **离线 2D 回放与空间热力图：** 内置离线雷达底图、世界坐标模式与本地底图校准；支持战术/道具/交战/经济图层、多楼层 Z 轴切片、书签收藏、备注与画线。可按单场或个人存档查看射击、死亡、投掷、爆开与综合道具热力图。
- **多目录录像库与个人存档：** 支持拖放批量导入 `.dem`，或关联本地多个录像目录并按 SteamID 筛选。一个个人存档可收录多个 SteamID，各自保留独立指标与趋势，重复导入自动去重，重算保留历史快照，支持 CSV / JSON / 离线 HTML 导出。

---

## 快速开始

### 方式一：Windows x64 预构建发行包*（推荐）*

**环境要求：** 安装 **Python 3.12（64 位）** 并勾选 `Add Python to PATH`。**无需安装 Node.js**——发行包已内置构建好的前端。

1. 前往 [GitHub Releases](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/releases) 下载附件 **`CS2-Demo-Lab-2.0.0-alpha.3-windows-x64.zip`** *（请勿直接下载 GitHub 自动生成的 Source code 压缩包，后者需要自行构建前端）*。
2. 将压缩包完整解压到可写目录（保持最外层 `START.cmd`、`STOP.cmd` 与 `app/` 目录同级）。
3. 双击最外层的 **`START.cmd`**：
   - 首次运行会自动创建 `app/.venv` 并安装锁定版本的 Python 依赖*（仅首次需要联网）*。
   - 启动后优先打开 Edge 或 Chrome 独立应用窗口，也可在默认浏览器访问 [http://127.0.0.1:8765](http://127.0.0.1:8765)。
4. 导入 `.dem` 文件（或关联本地录像目录），等待分析完成后点击比赛即可复盘。
5. 使用完毕后双击 **`STOP.cmd`** 停止后台本地服务。

> [!TIP]
> 完成首次依赖安装后，录像解析、数据分析、内置雷达底图与 2D/3D 回放均可**完全离线使用**。

### 方式二：从源码运行（Windows x64 / Apple Silicon Mac 开发）

> **平台说明：** **Windows x64** 为正式支持的最终用户平台；**Apple Silicon Mac（`arm64`）** 仅作为开发环境支持，详见 [Mac 开发工作流](app/docs/MAC_DEVELOPMENT.md)。

**环境要求：** Python **3.12** 与 Node.js **24 LTS**。

<details>
<summary><b>Windows x64（源码启动）</b></summary>

```powershell
git clone -b codex/v2-analytics https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze.git
cd Counter-Strike2_demo_analyze
# 首次运行自动安装 Python / Node 依赖并构建前端
.\START.cmd
# 停止本地服务
.\STOP.cmd
```

</details>

<details>
<summary><b>macOS Apple Silicon（仅限开发环境）</b></summary>

```bash
git clone -b codex/v2-analytics https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze.git
cd Counter-Strike2_demo_analyze

# 首次初始化（原生 arm64 Python 3.12 + Node.js 24 LTS）
bash app/dev-mac.sh setup

# 启动本地开发服务：http://127.0.0.1:8765（Ctrl+C 停止）
bash app/dev-mac.sh start

# 可选：在第二个终端启动 Vite 前端热更新
bash app/dev-mac.sh frontend
```

初始化完成后，也可直接双击根目录的 `DEV-MAC.command` 启动预览。

</details>

### 可选扩展组件

- **3D 地图碰撞网格（`.mesh`）：** 为保持轻量，发行包未附带碰撞网格。可将兼容的 `AWMH-1` 格式文件（如 `de_mirage.mesh`）放入 `app/data/replay-maps/`，或在 3D 回放界面直接选择本地文件；无网格时仍可正常使用内置雷达或世界坐标模式。
- **实验性 `.dem` 文件重写器：** 需提前安装 Git、Rust stable 及本机链接工具，随后在 `app/` 目录联网构建一次：
  ```powershell
  # Windows（在 app/ 目录下执行）
  .venv\Scripts\python.exe scripts\install_demo_writer.py
  ```
  ```bash
  # macOS 开发环境（在 app/ 目录下执行）
  .venv/bin/python scripts/install_demo_writer.py
  ```

---

## 复盘流程

1. **导入与检索：** 拖放 `.dem` 录像进入工作台，或配置本地录像目录并按 SteamID 快速筛选个人比赛。
2. **全局定位：** 在比赛报告中查看阵容、回合账本、开局经济时间轴以及 Rating Lab（支持 `双方` / `T` / `CT` 切换）。
3. **证据溯源与回放：** 深入交战片段、瞄准变化、急停、闪光或 Swing 事件，一键跳转到同步的 **2D / 3D 回放**精确 tick，循环复看、添加书签，或在**剪辑工作室**导出片段视频与控制台指令。
4. **长期追踪：** 在**个人存档**中创建档案并勾选当前比赛的一个或多个 SteamID 保存。各 ID 指标与趋势完全独立，重复保存同一场不会重复计数，重算新结果时自动保留历史版本快照。

---

## 数据原则、存储与已知限制

- **保留证据与未知状态：** 缺失观测保持未知而不补零；估计值、覆盖不足与小样本均在界面明确标注。
- **拼刀回合自动排除：** 回合内仅有近战武器攻击且无任何枪械记录的回合（如开局拼刀选边）会标记为“拼刀回合”并从统计中排除，即使服务器为该回合计了分。
- **Rating 3.0 近似模型边界：** 基于 3 张职业比赛地图拟合、2 张留出地图评估（20 条整图记录 MAE `0.0767`，分侧误差更高）。适合用于个人复盘排序与贡献分解，不能替代 HLTV 官方跨赛事排名。
- **瞄准与闪光的解释边界：** 垂直瞄准角度变化小不等于预瞄正确，瞄准轨迹不是弹着点；原生致盲事件缺失时，基于状态变化推导的记录明确标注为估计值，不代表完整还原玩家画面。
- **回放与 `.dem` 编辑限制：** 雷达底图资源版本可能与特定录像存在差异，2D/3D 回放未重建精确可见性、烟雾遮挡与完整客户端材质动画；实验性 `.dem` 文件重写已通过文件层回读校验，Windows 游戏内实机显示仍待验收。
- **规划中模块：** `positioning_analysis`（选位分析）接口已预留，目前保持禁用；`role_analysis` 已启用，仅统计武器开火倾向。
- **本地数据目录（`app/data/`）：** 录像副本、Parquet 事实缓存、SQLite 数据库（`jobs.sqlite`、`profiles.sqlite`）与 `demo-edits/` 均存放在 `app/data/`（不提交至 Git）。**备份或升级迁移前请务必先停止服务**，以确保 SQLite WAL 与主库一致。归档的指标快照可脱离原任务独立阅读，重新观看回放仍需对应事实缓存或相同 SHA-256 的原片。

---

## 开发与测试

```text
├── START.cmd / STOP.cmd / DEV-MAC.command   # 启动与停止脚本
├── docs/v2/                                 # v2 架构、使用指南、Rating 研究与封装前评估
└── app/
    ├── backend/                             # FastAPI 路由、DuckDB/Polars 管道与分析模块
    ├── frontend/                            # React 19 + TypeScript + Vite + Three.js 前端
    ├── module_template/                     # 新增分析模块模板
    ├── scripts/                             # 打包、评分校准、基准验证与重写器安装脚本
    ├── tests/                               # 后端 pytest 测试集（460+ 项测试）
    ├── tools/demo_writer/                   # 固定版本的 Rust 重写器补丁与 AGPL 许可
    └── docs/                                # 核心技术文档、数据契约与算法说明
```

### 运行测试与构建

**Windows（在仓库根目录执行）：**
```powershell
app\.venv\Scripts\python.exe -X utf8 -m pytest app\tests -q
node --test app\frontend\tests\replay-pose.mjs
npm.cmd run build --prefix app\frontend
```

**macOS Apple Silicon 开发环境（在仓库根目录执行）：**
```bash
bash app/dev-mac.sh test
node --test app/frontend/tests/replay-pose.mjs
npm run build --prefix app/frontend
```

---

## 文档导航

### v2 预览版文档（`docs/v2/`）
- [v2 使用指南](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/USER_GUIDE.md) — 本地复盘、Rating Lab、3D 放映室、剪辑与 `.dem` 副本导出
- [封装前评估与误差报告](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/PREPACKAGE_REVIEW.md) — Rating 3.0 留出集误差、性能基准与验收清单
- [v2 数据流水线与架构](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/ARCHITECTURE.md) — 从 `.dem` 原片到证据与快照的端到端链路
- [Rating 研究方法](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/RATING_STUDY.md) · [路线图](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/ROADMAP.md) · [验证报告](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/docs/v2/VALIDATION_REPORT.md)

### 核心技术文档（`app/docs/`）
- [核心使用说明](app/docs/README.md) · [Mac 开发工作流](app/docs/MAC_DEVELOPMENT.md)
- [算法与限制说明](app/docs/ALGORITHMS.md) · [字段与时间契约](app/docs/CONTRACTS.md)
- [2D 回放说明](app/docs/REPLAY.md) · [3D 坐标与回放预览](app/docs/REPLAY_COORDINATE_PREVIEW.md)
- [交战与瞄准复盘](app/docs/COMBAT_REVIEW.md) · [外观、对位、多杀与残局](app/docs/STATIC_MATCH_HIGHLIGHTS.md)
- [空间分析 API](app/docs/SPATIAL_API.md) · [个人档案 API](app/docs/PLAYER_DASHBOARD_API.md)
- [存档与 V3 验收说明](app/docs/REVIEW_V3.md) · [模块扩展指南](app/docs/EXTENDING.md)

---

## 许可协议

本项目采用 **[知识共享 署名-非商业性使用 4.0 国际许可协议（CC BY-NC 4.0）](LICENSE)**。

- **允许：** 在保留署名的前提下，于**非商业用途**中自由使用、复制、修改、改编和分发。
- **禁止：** 未经作者明确授权，**禁止任何形式的商业用途**。

> 下文列出的第三方资源与可选组件仍遵循其各自的原始许可证。

---

## 第三方资源与许可

- **离线雷达底图：** 来源于 [Awpy-data](https://github.com/pnxenopoulos/awpy-data) / Valve Corporation，来源与版权条款见 [地图资源声明](app/frontend/public/maps/NOTICE.txt)。本项目与 Valve 无隶属或背书关系。
- **3D 渲染引擎：** 基于 Three.js（[MIT 许可证](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/app/frontend/public/licenses/three.txt)）。
- **可选 Demo 重写器：** 固定使用上游 `nskinz-demo-rewriter` 提交，补丁与许可文件位于 [`app/tools/demo_writer/`](https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze/blob/codex/v2-analytics/app/tools/demo_writer/COPYING)（AGPL 许可）。
- **字体与第三方依赖：** 随附字体（HarmonyOS Sans SC、Saira、Caveat、Barlow Condensed）及所有依赖包均遵循其各自许可证。

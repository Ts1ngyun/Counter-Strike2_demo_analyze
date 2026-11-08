# DS 全面重构交接 / 2026-11-02

## 设计方向：证据档案（EVIDENCE ARCHIVE）

真实 CS2 比赛不是仪表盘玩具，而是一份可以逐项核对的档案。视觉从“研究台”转为“现场档案 + 战术工作台”：

- 纸张、石墨、单一深青信号色；所有强调只用于当前位置、主要动作和可点击的数据。
- 直角数据块、1px 技术线、切角按钮、黑色标题带、编号、坐标刻度和注册十字；不用圆角卡片堆叠。
- Saira 用于拉丁标题、编号和数字，HarmonyOS Sans 用于中文；保留许可和本地字体。
- 玻璃只用于设置/浮层，静态渐变、实色背景，无实时模糊；动效短、机械，减少动态时全部停止。
- 每页有自己的构图，不共用同一张模板页头。

## 六页构图

1. 比赛库 / MATCH DOSSIER：左侧档案索引与导入台，右侧大幅地图版、比分、双方阵容、回合账本、模块索引。地图 PNG 是视觉锚点。
2. 比赛分析 / PLAYER LAB：顶部研究对象大标题与模块脊，左侧队伍/回合索引，中部仪表盘与指标板，底部证据台账。筛选不占满首屏。
3. 个人档案 / PERSONAL RECORD：杂志式封面（大名字、Rating、档案与 SteamID），右侧趋势/枪械/指标/比赛四个版面；保存与批量收录独立成条。
4. 地图复盘 / SPATIAL WORKSPACE：地图占主画面，全宽深色空间工作区，控制条悬浮在顶部，右侧读数，事件明细在下。底图、热力和落点同一投影。
5. 2D 回放 / TIMELINE THEATRE：深色剧场，中央舞台，顶部场次标题，时间轴交通台、玩家名单、事件与书签。真实 tick，不生成轨迹。
6. 任务队列 / PIPELINE：运行中/需处理/历史三条流水线，票据显示文件名、阶段、失败原因与操作；下方汇总、存储、检查器。

## 文件分工（单写者）

- 主整合：app/frontend/src/app/App.tsx、chrome.tsx、chrome.css、theme/tokens.css、theme/appearance.tsx、styles/base.css、styles/lab.css、styles/app.css、index.html、main.tsx。
- 比赛库：src/views/Overview.tsx、overview.css、src/app/BatchImport.tsx、batch-import.css。
- 分析：src/views/Analysis.tsx、analysis.css、MatchHighlights.tsx、match-highlights.css、CombatReview.css、FlashReview.css、EvidenceDetail.tsx、explain/explain.css。
- 档案：src/Profiles.tsx、Profiles.css、PlayerDashboard.tsx、PlayerDashboard.css、ArchiveBatch.tsx、ui/RatingEstimate.tsx。
- 地图：src/MapAnalysis.tsx、MapAnalysis.css。
- 回放：src/Replay.tsx、Replay.css（只改外观/页头，不改 tick 与证据逻辑）。
- 队列：src/views/Jobs.tsx、jobs.css。
- 启动页：entrance/Entrance.tsx、entrance.css（保留跳过）。
- 后端不改；只有真实回归缺陷才最小修复并记录。

## 公共接口/契约

- Tab、URL query view/job/module/player/round/scope 不变。
- /api/matches 是比赛身份；/api/jobs 是分析任务。相同 hash 不得重复成多场比赛；matches.id 继续作为 active job 入口。
- BatchImport 必须常驻挂载，切换页面只 hidden，不卸载上传队列。
- 指标 null 显示“暂无数据”，真实 0 显示 0；DPR 越低越好；覆盖/版本/部分可用不隐藏。
- 所有按钮、筛选、导出、证据、回放、档案保存/批量、地图图层和设置行为保持。
- 主题风格名“默认”；风格、配色、明暗分开保存，兼容旧 demo-lab.appearance.v2 键。

## 验收

- 回归矩阵 35 项逐项过；真实 job e1085e981edb466d8e4c5759ff5fd36f。
- 生产 build、现有前端 smoke、后端 pytest。
- 1440 / 1366 / 768 / 390 浏览器截图；明暗、自定义、减少动态、空/失败、地图底图、回放、导出、切页上传。
- 截图与记录写入 deliverables/ds-redesign-20261102。

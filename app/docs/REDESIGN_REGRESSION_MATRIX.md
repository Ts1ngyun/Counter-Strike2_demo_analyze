# 全面前端重构：功能保留与回归矩阵

审计日期：2026-11-02。此文件是源代码静态审计结果与后续验收清单，并非已执行的 UI 验证报告。范围为 `frontend/src`、前端 smoke 脚本、后端路由与测试；未读取秘密、原始 demo、运行数据库或用户档案。未在工作区和已检查的祖先目录发现 `AGENTS.md`，`rg --files -g AGENTS.md` 也未发现项目内指令文件。

## 应用结构与不可丢失的状态

- 实际入口为 `frontend/src/main.tsx → entrance/EntryApp.tsx → app/App.tsx`。入口封面第一次进入后保持工作区挂载，重看封面使用 `hidden` 和 `inert`，不能因此中断后台上传。
- 六个主页面为 `overview` 比赛库、`analysis` 比赛分析、`profiles` 个人档案、`maps` 地图复盘、`replay` 2D 回放、`jobs` 任务队列。路由由 React state 和 URL query 驱动，并非 React Router。
- URL 保留 `job/view/module/player/round/scope`，用 `history.replaceState` 同步；`intro=off` 可直接进入工作区。刷新深链接后应恢复当前比赛和分析范围。
- `App.tsx` 负责模块目录、3 秒任务/比赛列表轮询、当前任务、结果请求、配置、地图筛选、跨页玩家/回合选择和回放定位。隐藏文档时跳过轮询；终态 `partial/succeeded` 才获取结果。切换任务不得让旧异步结果覆盖新比赛。
- 比赛列表来自 `/matches`（同内容文件归一），任务历史来自 `/jobs`（多次分析）。不得把不同分析版本误做多场比赛；当前历史版本即使不在筛选列表中仍要可识别。
- 上传器 `app/BatchImport.tsx` 当前作为 `Overview.importPanel` 在比赛库条件分支内挂载；其卸载清理会 abort 传输。这是现有风险：切页会中断上传，重构应提升到路由外持久挂载，仅按页面隐藏。`Analysis`、`Replay` 按 active job 设置 key，切换比赛要重置内部状态。
- `frontend/src/MapAnalysis.tsx` 是当前主页面使用的实现；同时存在 `views/MapAnalysis.tsx`。主题当前入口为 `theme/appearance.tsx`，也存在旧的 `appearance.tsx`。重构前沿实际 import 链确认，避免只改旧实现。

## 逐项回归矩阵

每行状态均为“待重构后验收”。用合成 fixtures 或已有授权报告执行，不要求读取原始 demo。涉及写入的档案/书签/标注验证应使用独立测试档案；本地副本删除流程只检查对话框与隔离测试数据。

| 编号 / 入口 | 关键组件 | 必须保留的行为与回归步骤 | API / 现有覆盖 |
| --- | --- | --- | --- |
| N01 入口封面 | `Entrance`, `EntryApp` | 正常进入、`intro=off` 直达、页脚重看启动页；返回工作区焦点落在 main，上传和当前任务继续 | `test_release_package.py` 校验入口资产，不代替浏览器验证 |
| N02 主导航 / 深链接 | `Sidebar`, `TopBar`, `MobileTabs`, `App` | 六页均可达；活动项准确；刷新带 job/module/player/round/scope 的链接保持语义；地图筛选改变当前任务时选合法候选；历史分析版本仍显示 | `App.tsx` query/state；当前移动导航显式排除 replay，仍应有可达回放入口 |
| L01 比赛库列表 | `views/Overview.tsx` | 文件名/地图搜索，状态筛选，地图筛选，卡片/列表布局，按创建日期分组，选择比赛与空列表；同 demo 多分析只占一场；当前选择与报告一致 | `GET /matches`, `/jobs`; `test_match_identity.py`, `test_job_reuse.py` |
| L02 比赛卷宗 | `Overview` | 地图、比赛状态、回合脉络、双方阵容、玩家数据、模块状态与快捷入口；点击玩家进分析，点击回合进单回合；累计双方总比分不能改成某队比分；不完整回合标识保留 | `/jobs/{id}/result`; `test_backend_round_revision.py`, `test_match_identity.py` |
| L03 导出 | `App`, `Overview` | JSON + 证据、指标 CSV、离线 HTML 三种导出始终可达，针对当前 job；不能误导出上一次结果 | `GET /jobs/{id}/export/{json,csv,html}` |
| U01 文件选择 / 拖放 | `app/BatchImport.tsx`, `app/api.ts` | multiple `.dem` 选择与拖放，空文件/非 dem 跳过并提示，其余继续；模块未加载时给出反馈；可连续选择相同文件 | `POST /upload`; `upload-smoke.mjs`, `batch-smoke.mjs`, `test_api.py` |
| U02 独立串行上传 | `BatchImport` | 多文件仅一个 active transport；逐文件进度、入队中、复用提示、后台任务状态；首文件失败不影响后续；添加文件时冻结 modules/parameters/players/duplicate policy，后改配置不改变已排队项 | `uploadDemo` XHR progress; `batch-smoke.mjs` |
| U03 取消 / 重试 | `BatchImport`, `App` | 等待上传可取消，上传中 abort；失败/取消上传可单独重试；上传完成后取消分析与重试分析是独立操作；重试仍用添加时配置；跨页上传继续；清空导入记录仅无 pending 时可用 | `POST /jobs/{id}/cancel`, `/retry`; `upload-smoke.mjs`, `batch-smoke.mjs`, `test_job_reuse.py` |
| U04 去重与重算 | `BatchImport`, `ParamsDialog` | 默认相同内容/配置复用任务；“重新分析已有文件”显式创建新分析；普通重试沿原配置，配置重算沿新配置；创建任务后当前任务与结果加载更新 | `/upload duplicate_policy=reuse/reanalyze`, `/retry`; `test_job_reuse.py` 覆盖并发合并、版本/提取身份变化和不可用结果 |
| J01 队列状态 | `views/Jobs.tsx`, `App` | queued/running/partial/succeeded/failed/cancelled 均有正确文案与动作；运行阶段、detail、错误展开；运行取消、终态重试、可用结果查看；局部失败不堵其他文件 | `/jobs`, `/cancel`, `/retry`; `test_job_reuse.py`, `test_match_identity.py` |
| J02 多场汇总 | `Jobs` | 仅可用任务可勾选，移除和清空；同 hash 只计一次；合并总分子/总分母；不同版本/参数/范围隔离；中位数和分位数不直接平均；表格分页及说明入口 | `POST /aggregate`; `test_api.py::test_batch_uses_total_numerator_and_denominator` |
| J03 存储与检查 | `Jobs` | 队列/汇总/本地存储/数据检查四分区；存储用量、删除应用内原始副本确认弹层；结果与事实复查保留；inspect table/tick 查询、busy/错误/空值 | `/storage`, `DELETE /uploads/{digest}`, `/jobs/{id}/inspect/{table}`；不得在真实用户副本上做删除验收 |
| C01 分析配置 | `ParamsDialog` | 模块启停（规划中禁用）、每模块恢复默认、schema 数值边界、SteamID 多值、全空模块不可提交；当前版本说明、创建新任务及缓存复用提示 | `/modules`, `/retry`; `test_algorithms.py` registry/配置/版本缓存测试 |
| A01 分析模块 | `views/Analysis.tsx` | 动态 manifest 驱动模块入口与 planned/unsupported/failed 状态；基础、交战、瞄准、急停、连续射击、闪光、趣味统计均保留；不可用不能做零值/伪示例 | `/modules`, `/result`; `test_module_scenarios.py`, `test_revision_v2.py`, `test_fun_stats.py` |
| A02 玩家与范围 | `Analysis` | 玩家 chips、全员表、全场/单回合，基础/交战/闪光允许单回合；其他模块切回全场；单回合值从 round-stats 请求且不与全场混用；切比赛后清理无效玩家/回合 | `/jobs/{id}/round-stats?round_id=...`; `test_backend_round_revision.py` |
| A03 证据筛选与分页 | `Analysis` | 武器、武器范围、分析视图、阵营、姿态、距离、证据判定、指标证据联动；筛选 chips/清空；证据总数、页码；判定筛选只影响明细，不能暗改上方统计 | `/jobs/{id}/evidence/{module}`；`test_revision_v2.py::test_evidence_scope_before_pagination` |
| A04 证据详情与算法解释 | `views/EvidenceDetail.tsx`, `explain/MetricExplain.tsx`, `dictionary.ts` | 逐项定义、单位/口径、质量/覆盖、分子分母/未知/排除、参数/算法版本；可聚焦问号、hover/点击固定、关闭、窄屏定位；轨迹/几何图和原始证据；点击证据回放携带 tick/round/player/job | evidence/result 与模块定义；`test_algorithms.py`, `test_revision_v2.py`, `test_module_scenarios.py` |
| A05 交战复盘 | `CombatReview.tsx` | 优先片段、10 条分页、事实标签、前后阶段/伤害关联；人工结论、收藏、本地备注保存后刷新保留；切算法版本不能串标注；回放定位 | `GET/PUT /jobs/{id}/combat-annotations`; `test_combat_review.py` |
| A06 闪光与对局细看 | `FlashReview.tsx`, `views/MatchHighlights.tsx` | 逐颗引爆筛选、敌/友/自己/未知、游戏闪助、闪后击杀关联、详情回放；对位/多杀/残局切换与计数。游戏闪助不等于窗口关联；几何估计不等于可见或命中判定 | `test_flash_analysis.py`, `test_fun_stats.py`, `test_match_highlights.py` |
| P01 档案创建和收录 | `Profiles.tsx` | 新建/选择、名称备注修改、导出 JSON；当前比赛多 SteamID 勾选保存；结果必须属于当前 job；同场同 ID 幂等，不同 ID 分开统计；重算再保存保留 revision | `/profiles`, `PATCH /profiles/{id}`, `POST /profiles/{id}/entries`, `/export/json`; `test_profiles.py` |
| P02 批量收录 | `ArchiveBatch.tsx` | 多场/多 ID 选择、上限 100 场/64 ID、逐项成功/失败、失败继续、存储去重；保存后刷新档案与 dashboard | `POST /profiles/{id}/batch-entries`; `test_player_dashboard.py::test_batch_failure_continues_uniqueness_and_snapshot_persists` |
| P03 个人 dashboard | `PlayerDashboard.tsx` | SteamID、地图、T/CT、保存日期筛选/清除；概览/枪械/全部指标/比赛记录；趋势点键盘与点击打开源任务；多杀、枪械分类与份额、metric color 开关；日期按保存时间 | `/profiles/{id}/players/{pid}/dashboard`; `test_player_dashboard.py` |
| P04 补全与历史 | `Profiles`, `PlayerDashboard` | 旧档案枪械/空间快照补全逐场失败隔离；趋势按玩家/版本/参数/范围分开，缺失点断线；情形片段回放；打开原任务；移出趋势/隐藏恢复；快照历史版本、书签/标注快照、完整 JSON 导出 | `/entries/{entry}/refresh`, GET/PATCH `/entries/{entry}`; `test_profiles.py`, `test_profiles_independent_review.py`, `test_player_dashboard.py` |
| M01 空间来源 / 筛选 | 根 `MapAnalysis.tsx` | 当前 demo 或档案、玩家、地图/算法分组；五图层（射击/死亡/投掷/爆开/合并）；阵营/回合、按回合归一化、热力/点位、楼层/Z、缩放及高级筛选；改条件重置分页 | `/jobs/{id}/spatial`, `/profiles/{id}/spatial`; `test_spatial.py` |
| M02 地图与事件 | `MapAnalysis` | 离线雷达/世界坐标/回放本地校准、楼层切换；底图缺失有世界坐标回退；Y 翻转、固定 bounds 和 Z 边界一致；分页每页 150 不改变全量网格；点位/明细回放带原 job | `test_spatial.py` 覆盖精确原坐标、投掷/引爆身份、版本分组、分页与归一化 |
| R01 播放与定位 | `Replay.tsx` | 回合、关注玩家、名称显示、雷达/世界/自定义、楼层；播放/暂停、±1 tick、0.25–4 倍速、tick 输入与时间轴；事件类型/标记跳转；HP/武器/朝向/阵亡；无状态不造轨迹 | `/jobs/{id}/replay/meta`, `/frames`; `test_replay.py` |
| R02 精确暂停与外部跳转 | `Replay`, `App.openReplay` | 播放预览采样与暂停精准 tick 区分；停止拖动后请求 step=1；相同 tick 再跳也生效（nonce）；从跨比赛档案/地图进入必须先切 job，再带 round/player/tick；快速切 job 不受旧响应污染 | `/frames?round_id=...&start=tick&end=tick&step=1`; `test_replay.py`；异步竞态需浏览器验收 |
| R03 收藏 / 绘图 | `Replay` | 保存标题/备注/当前 tick/玩家/回合/世界坐标画线；撤销；同 hash 重跑共享书签；移除与恢复；40 条/4000 点上限提示；跨 job 保存响应不写入新页 | GET/POST `/bookmarks`, DELETE `/{bookmark}`, POST `/{bookmark}/restore`; `test_replay.py` |
| R04 底图校准 | `Replay`, `MapAnalysis` | 本地 PNG/JPEG/WebP（≤2 MiB）；世界边界合法校验、splitZ、保存浏览器并刷新恢复；无配额给出错误；地图页复用同 map key；不得加入远程图片依赖 | localStorage `cs2-replay-map:{map_name}` |
| T01 明暗和自定义配色 | `theme/appearance.tsx`, `AppearancePanel` | light/dark/system、预设色、自定义明暗分别保存、合法 hex、实时预览、保存/放弃、对比度提示/自动修正、恢复自定义及全部默认；关闭弹层撤销未保存 preview | 浏览器偏好；需检查浅暗两套完整页面 |
| T02 背景 / 阅读偏好 | `theme/Background.tsx`, `AppearancePanel` | 本地背景上传、图片强度、柔化写入像素、应用/清除/刷新恢复；density/motion；全部覆盖率、样本、方法、质量、技术信息、模块状态开关均有效；estimated/unavailable 信息不得隐藏 | 本地持久化；键盘弹层、reduce motion、窄屏验收 |
| E01 Rating 估算 | `ui/RatingEstimate.tsx`, `Analysis`, `PlayerDashboard` | 明示社区估算及来源、本地 KAST/记录 ADR/游戏助攻口径；唯一六输入、缺失/非有限/重复/零回合不计算；KAST fraction 乘 100；跨场按参与回合权重、不同口径不混合 | `rating-check.mjs`; backend `test_experimental_scores.py` 是另一套 Round Swing，不能混作此估算 |
| E02 指标表现颜色 | `ui/metricAssessment.ts` | 有方向指标、足够样本/参考、同范围且完整派生值才评估；估计/覆盖不足/未知/样本不足/并列保持 neutral；历史比较与比赛比较区分，颜色开关持久化 | `metric-assessment-smoke.mjs`; 不得把颜色做全局玩家评级 |
| X01 加载/错误/可访问性 | `ui/primitives.tsx`, 所有页 | 空结果、模块未载入、任务失败/取消、部分成功、API 失败/重试；表格横向滚动、焦点可见、Esc 关闭/焦点回还、skip link、触控可达、低动效；绝不能白屏或以 mock 填未知 | `npm run build` 仅编译；需要实际浏览器截图与交互检查 |

## 计算与解释保护线

1. 指标展示沿用 `app/format.ts`、metric definitions、`dictionary.ts`、`MetricExplain`。保留 `null`、coverage、quality、numerator/denominator、unknown/excluded、scope、algorithm version。未知不补零，估计不改叫观测事实。
2. 基础数据仅按正式完整回合/实际参与口径；K/D 不是百分比；伤害、伤害事件、子弹、开火事件不是同一分母。单回合比例不能平均为全场比例。
3. 瞄准几何未知可见性、距离/姿态假设和排除规则仍须可读；连续射击视角轨迹不能称压枪准确率；闪光游戏 assist 与闪后关联分开。
4. Rating 回归保持公式：`impact = 2.13*KPR + 0.42*(assists/rounds) - 0.41`；`rating = .0073*(KAST*100) + .3591*KPR - .5329*DPR + .2372*impact + .0032*ADR + .1587`。它不是官方 HLTV 评分。Round Swing 下包前估算是独立实验指标，保留自身解释及证据。
5. 档案 snapshot 是持久研究记录；算法/实现身份、参数、武器范围与 SteamID 不同要分组，不得因视觉汇总而混为一条曲线。武器/空间补全不应破坏已存在的快照。

## 后续验证方式

在 `app/frontend` 执行 `npm run build` 与四个脚本：`node scripts/upload-smoke.mjs`、`node scripts/batch-smoke.mjs`、`node scripts/rating-check.mjs`、`node scripts/metric-assessment-smoke.mjs`。它们不依赖原始 demo；两个 upload 脚本使用假 XHR/合成文件和 hook harness。若修改组件接口，先保证同等行为断言仍覆盖配置快照、取消与失败隔离，再调整 harness。

后端纯 fixtures 回归重点是 `test_job_reuse.py`、`test_match_identity.py`、`test_profiles.py`、`test_profiles_independent_review.py`、`test_player_dashboard.py`、`test_replay.py`、`test_spatial.py`、`test_backend_round_revision.py`、`test_flash_analysis.py`、`test_fun_stats.py`、`test_match_highlights.py`、`test_combat_review.py`、`test_revision_v2.py`、`test_experimental_scores.py`。测试 runner、依赖与可写临时目录以主任务环境为准；本审计未运行这些测试。

浏览器验收至少覆盖 1440 桌面、768 平板、390 手机；浅色、暗色与自定义色；无比赛/可用比赛/partial/运行/失败；所有六个页面和两种弹层。必须真实检查“导入中切页→重看入口→回工作区”“档案跨 job 回放→精确 tick”“新旧 job 快速切换→结果不串页”“证据说明在视口边缘与窄屏可读”。截图不能替代取消/重试/保存/恢复的交互验证。

## 重构架构建议

- 首轮以 theme tokens、共享 primitives、chrome、页级布局和 CSS 为边界，保留已有数据获取/计算/去重/缓存协议；先减少混乱的视觉层级，再决定是否抽离业务 hooks。
- 用统一的视觉层级表达“比赛→玩家→范围→指标→证据→回放”，每个主页面保留独立工作区，避免新首页吞掉地图/档案/队列入口。
- 将上传器提升到路由外常驻，同时维持入口覆盖层保留工作区的设计；不把结果依赖 `key`、AbortController、请求世代检查或 focus nonce 当成无关实现细节删除。
- 统一按钮、字段、弹层、tabs、质量标签、数据卡与表格的表现方式，保留它们的 HTML label、aria 名称、键盘事件与原有回调。特定用途 canvas/SVG 的坐标换算继续在原组件内。
- 当前请求入口既有 `app/api.ts` 又有页面局部 fetch wrapper。此次视觉重构不宜顺手合并其副作用与生命周期；若随后统一，作为单独变更验证 abort、错误 detail、同 job 结果保护及写入目标。
- 设计可以压缩默认技术噪音，但每项算法解释、质量边界与高级数据工具都必须在明确入口内可达；“更简洁”不能减少真实功能。

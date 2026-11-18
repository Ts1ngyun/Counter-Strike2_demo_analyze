# 前端工作台重建验收

2026-11-18。基线为 main 的 c738a5a，版本 1.1.1。该基线已含离线 3D 坐标预览。前端使用现有本地 API 和随包字体、地图资源。Windows 启动方式与数据目录沿用原有约定。

## 第一轮交付（de82d9e）

| 入口 | 操作与结果 |
| --- | --- |
| 比赛库 | 默认直接打开工作台。左侧拖放或选择多份录像，右侧按文件名、地图或状态查找比赛。点击记录切换到全宽报告，返回列表保留筛选。导入队列跨页保留。 |
| 比赛报告 | 查看录像比分、双方阵容、计入与排除回合、模块状态。玩家行、回合和模块通往对应分析。保留报告导出。 |
| 对局分析 | 左栏定位章节，玩家、单回合和 Both/T/CT 集中在同一筛选区。原有指标、样本与公式说明、证据入口继续使用真实结果。 |
| 离线回放 | 2D、热力图和实验 3D 共用比赛上下文。2D 时间轴下方提供证据，以及可展开的事件与片段收藏。实验预览显示采样坐标与 tick；地图网格尚未接入。 |
| 档案集 | 分开查看玩家趋势、管理收录与快照。保留单场和批量收录、重复收录识别、隐藏与恢复、历史版本和原任务定位。 |
| 任务队列 | 处理运行中、失败、已取消和部分可用任务。支持重试、跨场汇总、存储管理、按任务/表/tick 检查。切换检查条件撤销前一请求。 |
| 设置 | 顶部齿轮打开主题、语言、显示和关于。默认直接进入工作台，页脚和设置可重看原启动页。 |

## 第一轮实测

- 独立 clone、Python 3.12 虚拟环境、Node 24，真实本地 FastAPI 实例和隔离的临时数据目录。TypeScript 和 Vite 生产构建通过。后端完整测试 325 passed，有一项 Starlette/httpx 弃用提示。Vite 提示主 JS 块压缩前约 525 kB。
- [demoparser 上游 Mirage 测试录像](https://github.com/LaihoE/demoparser/blob/aafa6079f5c53efa036189b5e6fe0aa350523d87/src/parser/test_demo.dem)，SHA-256 为 `84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2`。浏览器上传、等待分析、打开部分可用报告、从阵容进入玩家、换人、切单回合和三种阵营均已执行。手动滚动后跨过一次任务轮询，页面位置稳定。
- 无效文件与上传失败的重试入口已检查。真实任务取消后重试生成可用结果。档案创建、同一玩家重复收录、打开快照及趋势已执行。设置中切换主题、语言、查看关于及 Escape 关闭已执行。
- 真实坐标预览、直接打开 3D 深链接、切换热力图和 2D 已执行。点击证据定位到了回合 r002 的 tick 12085，随后更换模块清除旧详情。
- Chromium 分别以四种尺寸、四个主题、两种语言访问五个主页面，同时检查空库和带数据的页面。测得文档宽度均等于视口宽度。下表是有数据页面的实机截屏。

| 视口 | 场景 |
| --- | --- |
| 1920 × 1080 | [黑白黄，中文比赛报告](../frontend/tests/screenshots/report-1080p.jpg) |
| 2560 × 1440 | [深色，英文 2D 回放](../frontend/tests/screenshots/replay-1440p.jpg) |
| 1366 × 768 | [纸色，中文玩家分析](../frontend/tests/screenshots/analysis-768p.jpg) |
| 400 × 820 | [冰蓝，英文档案](../frontend/tests/screenshots/archive-narrow.jpg) |

## 第一轮覆盖边界

本次没有新增 API 契约需求。以上浏览器验收使用一个公开 Mirage 样本，覆盖的是指定操作路径。多地图差异、长批次导入、所有指标的双语逐项审校、历史档案迁移和 Windows x64 全新安装仍待验收。已有后端公式和分析规则沿用基线。

## 第二轮交付 · 2026-11-18

本轮从前端 PR #18 的 de82d9e 出发，使用 main@c738a5a 的后端。以下为当前行为。

| 入口 | 本轮新增或调整 |
| --- | --- |
| 主页 | 首次打开显示复盘室。可直接多选本地录像并交给工作台的导入队列。按真实比赛清单显示最近四场，从真实任务列表统计排队、运行、部分可用与失败。空库给出第一步，读取失败可重试。流程入口可直接进入对应功能。 |
| 继续复盘 | 记住本浏览器上次查看的比赛及分析或回放视图。原任务存在时，恢复 URL 中的玩家、回合及回放模式和 tick。同录像重算后的新任务按比赛打开。未有访问记录时推荐最近可用比赛。 |
| 启动偏好 | 主页复选框可设为下次直接进入工作台。工作台左上品牌、页脚和关于页可返回主页，已有深链接直接进入目标。回主页保留上传队列并暂停播放。 |
| 比赛库 | 在原有搜索、地图和状态筛选上增加多词组合搜索、最早或最新排序、部分可用/失败/取消筛选、本地星标和只看收藏。关键词、排序、状态与收藏视图可跨刷新恢复；清空筛选保留星标。星标按录像哈希记录。当前比赛摘要直接通往玩家分析和回放。 |
| 对局分析 | 章节导航支持检索，Enter 前往首个匹配，Escape 清空。页面仍可手动滚动。原有指标解释、回放证据、实验 3D 和档案快照继续使用既有接口。 |

### 构建与加载

第一轮静态入口同时导入工作台、分析、队列、档案和回放。第二轮让主页独立加载，工作台与四个业务页面按需下载。没有添加生产依赖。比赛库按日期分组改为单次遍历，移除逐行回查序号。工作台有运行任务时每 3 秒刷新，空闲时每 15 秒刷新；上传、取消、重试和重新显示工作台可立即刷新。隐藏文档时停止轮询，回到主页后由主页读取概况。

| 指标 | de82d9e | 本轮生产构建 |
| --- | ---: | ---: |
| 主页首次 JS（未压缩） | 525.47 kB | 227.86 kB |
| 直达比赛库首次 JS（未压缩，含入口） | 525.47 kB | 396.67 kB |
| 最大 JS 块 gzip | 171.59 kB | 74.09 kB |
| 导航开始至主页 h1 挂载，中位数 | 25 ms | 14 ms |
| 导航开始至比赛库列表容器挂载，中位数 | 19 ms | 21 ms |
| 空闲 7.2 秒内再次请求 /api/jobs | 2 次 | 0 次 |

计时在同一台 Mac、同一 Chromium、相同本机 HTTP 静态服务及 FastAPI 数据下完成。两个提交分别生产构建，每个入口各新建五次浏览器上下文，由 MutationObserver 记录首次 DOM 挂载时间。此指标不含等待分析结果和字体绘制。直达比赛库多一次按需加载，实测中位数增加 2 ms。生产构建已消除上一轮 500 kB 提示。

### 浏览器验收

本轮读取上次隔离实例保留的真实 Mirage 分析结果，没有重新解析原始录像。通过主页文件选择器提交不合法的 .dem，验证交接、后端拒绝与工作台重试入口；上一轮的有效录像解析记录单独保留。其他实测包括：

- 从主页打开最近比赛，使用章节筛选、Enter 定位、Escape 清除，返回主页继续上一次复盘。
- 收藏比赛、只看收藏、组合搜索、排序、刷新恢复、无匹配状态、重置后保留收藏。修改启动偏好后访问根地址直接打开工作台。
- 通过键盘打开档案，浏览真实快照与玩家趋势。3D 深链接可用，返回 2D 后点击证据定位到 r002 的 tick 12085。浏览器独立回归脚本还检查回主页再恢复 3D 面板和 tick。
- 用浏览器拦截单独模拟空库和服务失败，验证首次引导与重试恢复。常规尺寸及主题检查全部使用本地后端。四个尺寸各访问五个工作台页面，页面宽度均等于视口宽度。
- TypeScript、Vite 生产构建和 325 项后端测试通过，后端保留一项 Starlette/httpx 弃用提示。

可复运行的浏览器回归位于 [review-workspace.cjs](../frontend/tests/review-workspace.cjs)。使用独立 Playwright 安装，设置 REVIEW_TEST_ORIGIN 指向含有已分析比赛的本地实例；可用 REVIEW_CHROMIUM 指定 Chromium 路径。无需向发布包安装浏览器。

### 同数据截图

| 视口 / 主题 / 语言 | 完整主页 | 带数据比赛库 |
| --- | --- | --- |
| 1920×1080 / 黑白黄 / 中文 | [改前](../frontend/tests/screenshots/second-pass/previous-home-1920-full.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-home-1920-full.jpg) | [改前](../frontend/tests/screenshots/second-pass/previous-library-1920.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-library-1920.jpg) |
| 2560×1440 / 深色 / 英文 | [改前](../frontend/tests/screenshots/second-pass/previous-home-2560-full.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-home-2560-full.jpg) | [改前](../frontend/tests/screenshots/second-pass/previous-library-2560.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-library-2560.jpg) |
| 1366×768 / 纸色 / 中文 | [改前](../frontend/tests/screenshots/second-pass/previous-home-1366-full.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-home-1366-full.jpg) | [改前](../frontend/tests/screenshots/second-pass/previous-library-1366.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-library-1366.jpg) |
| 400×820 / 冰蓝 / 英文 | [改前](../frontend/tests/screenshots/second-pass/previous-home-400-full.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-home-400-full.jpg) | [改前](../frontend/tests/screenshots/second-pass/previous-library-400.jpg) · [改后](../frontend/tests/screenshots/second-pass/rebuild-library-400.jpg) |

另附 [1366 宽首屏](../frontend/tests/screenshots/second-pass/rebuild-home-1366.jpg) 和 [400 宽首屏](../frontend/tests/screenshots/second-pass/rebuild-home-400.jpg)。

Windows x64 全新安装、长批次、其他地图及与后端 PR #17 合并后的组合验收仍待执行。本轮没有新增 API 契约要求。

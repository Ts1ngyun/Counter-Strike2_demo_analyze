# 比赛身份与玩家界面验收 · 2026-11-01

## 实现

主项目为根目录 `app`，最外层 START.cmd 仍调用该目录的 start.ps1，端口 8765。DeepSeek 交付目录与旧版 ZIP 未覆盖。

上传以 4 MiB 分块计算 SHA-256。文件名和路径不参与身份计算。`matches.match_key` 主键约束内容身份；`match_jobs.job_id` 主键连接分析版本。新增任务的触发器与任务写入处于同一事务。比赛库使用 `/api/matches`，任务队列继续使用 `/api/jobs`。配置、模块版本及事实提取版本决定结果是否可复用；显式重新分析可创建新任务。没有可信 SHA-256 的记录按任务 ID 隔离，并显示“文件身份待核实”。

当前库原来有 32 个任务：30 个属于同一份 Anubis，2 个属于 21 字节的 truncated-test.dem。两份文件均重新流式计算哈希并核对。迁移生成 2 个文件身份、32 条任务关联，比赛库显示 1 场有效比赛。失败文件保留重试入口。没有删除任何任务、报告或档案。

个人存档原有 `(profile_id, demo_hash, player_id)` 唯一约束继续生效。迁移前后逐表比对：jobs 32、module_runs 134、job_import_identity 1、profiles 1、entries 2、revisions 10 的记录内容完全一致。档案中的枪械、空间快照仍各为 1 场。新索引不改写原来的任务 ID 和快照引用。

主题名称简化为默认风格与青色、黄色、橙色、蓝色、紫色、青绿色、粉色、自定义配色；旧偏好 ID 保留。设置面板明暗两套背景均不透明且无 backdrop-filter。

玩家按首个完整正式回合的阵容固定分队；缺少阵容的旧报告保留未知分组。普通 5v5 两队各一行，移动端各行可横向滚动。移除 CT/T 角标，保留昵称完整提示、按钮键盘操作及焦点样式。

玩家页以文字身份区、突出评分和主指标、对位、多杀、细节证据组织。保留单回合、列表/卡片、档案、地图和导出。未增加不受接口支持的筛选项。

## Rating 的公式和限制

HLTV 的官方说明未公开完整可复现公式，不能宣称官方 Rating 2.0/2.1：
https://www.hltv.org/news/20695/introducing-rating-20
https://www.hltv.org/news/40051/introducing-rating-21

采用 Dave 的社区回归估算：
https://dave.xn--tckwe/posts/reverse-engineering-hltv-rating/

```
APR = assists / participated_rounds
ImpactEstimate = 2.13*KPR + 0.42*APR - 0.41
RatingEstimate = 0.0073*KAST_percent + 0.3591*KPR - 0.5329*DPR
               + 0.2372*ImpactEstimate + 0.0032*ADR + 0.1587
```

界面始终写“Rating 2.0 估算”，问号提供来源及差异。Impact 只作为内部中间量。
本地 KAST 使用设定的补枪窗口，ADR 使用现有 adr_raw（可能包含过量伤害），助攻来自游戏事件；评分可能偏高，不能与 HLTV 分数直接对齐。公式常数来自上述回归，不用于填补缺失输入。缺失、重名歧义、版本不兼容或档案输入覆盖比赛不一致时不显示分数。

档案采用同口径总分子/总回合，各计数求和；由于公式是仿射式，等价于按参与回合加权的单场评分。验算 20 回合与 10 回合的组合已通过。真实 NiKo 数据 22/12/8、20 回合、KAST 85%、原始 ADR 154.25，估算 1.85；档案与本场一致。

## 验证记录

- 后端 pytest：273 passed。包含并发首次建库、并发不同版本、未知身份隔离、索引回填、上传中断清理与重试、结果复用和存档测试。
- TypeScript 类型检查和 Vite 生产构建通过。JS gzip 148.93 kB，CSS gzip 23.98 kB。
- `frontend/scripts/rating-check.mjs`：输入缺失、歧义、真实值与回合加权断言通过。
- `scripts/verify_real_import.py`：使用真实 295,296,092 字节录像，隔离临时数据库，原名、改名、两路并发、显式重新分析共 5 次流式上传，只生成 1 个身份、2 个任务；无残留 .part。此项验证上传/任务创建，不启动第二次完整解析。
- 浏览器实际检查：1280×720 桌面、405×598 窄屏；两队按钮与快速切换，明暗设置面板、减少动态效果、档案 Rating 与单场数、空搜索、失败文件、卡片切换、地图事件落点与放大。地图明细分页 150 行，没有横向页面溢出，采集的浏览器错误日志为空。
- 设置面板实测亮色 rgb(251,250,246)、暗色 rgb(25,29,30)，opacity=1，backdrop-filter=none；减少动态效果时 animation-name=none。
- 本机 5 次 API 请求测量（包含 PowerShell HTTP 开销）：matches 136.5/7.1/4.9/3.9/3.4 ms，32 个 jobs 7.7/6.8/5.5/5.3/5.5 ms，真实个人档案 125.3/111.2/113.8/115.0/124.1 ms。不是 FPS 或大规模容量测试。
- 优化了未变化轮询的重渲染、设置弹窗随轮询重复抢焦点；减少动态效果同时作用于证据滚动。沿用静态玻璃与短促进入反馈，未引入逐帧背景模糊。

## 参考与验收边界

使用已安装 endfield-ui skill，以当前 DeepSeek 研究台为基础；用户要求的圆角、静态玻璃与指标红绿语义优先。Hallmark 参考其 microinteractions 文档：
https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/references/microinteractions.md

用户给定 HLTV frozen 统计页已尝试访问，但页面读取受阻/超时，未完成该页的像素对照，不能称为复刻验收。本地界面已完成实际浏览器检查。
未模拟操作系统级减少动态效果切换；已验证应用设置关闭动画，系统 media query 路径存在。未做低端 GPU、数千场比赛或持续批量解析压测，不宣称所有设备无卡顿。

## 备份与回退

本次迁移前 SQLite 一致性备份位于项目根目录：
`deliverables/data-before-match-index-20261101/jobs.sqlite`
`deliverables/data-before-match-index-20261101/profiles.sqlite`

首次自动创建索引还会尝试保存 `app/data/migrations/before-match-index.sqlite`。本机本次迁移以以上手动一致性备份为准。

回退时先 STOP.cmd，备份当前 data，再恢复旧应用及迁移前数据库。恢复数据库会回到备份时间点；如需保留后来新增的数据，不要直接覆盖，可在保留 jobs/profiles 的前提下回退应用并移除 register_match 触发器及 match_jobs、matches 两张派生索引表。报告和空间快照文件没有被迁移删除。

截图保存在根目录 `deliverables/revision-20261101/`。本轮没有推送 GitHub。

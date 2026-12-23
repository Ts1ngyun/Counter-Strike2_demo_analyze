# v2.0.0-alpha.1 验收记录

2026-12-01，Apple Silicon 工作站。本次交付为本地预览。历史发布基线、数据来源与独立实验见 DECISIONS、RESEARCH_LOG 及 INDEPENDENT_REVIEW。

| 验证项 | 实测结果 |
|---|---|
| 原版自动化基线 | 从标签导出源码，361 项通过 |
| 当前自动化回归 | 含两项真实录像 CLI 集成的完整 pytest，406 项通过，1 条既有 TestClient 弃用提醒。Node 回放姿态用例单独执行 |
| 原片端到端 | 启用真实黄金用例，从 CLI 建独立任务并解析两份已校验 SHA-256 的原片，独立复算两场 280 个评分值；另用职业 Mirage 验证 23 个计分回合、230 笔个人装备、46 笔团队合计 |
| 默认模块入口 | Mirage 冷缓存，9 个已启用模块全部产生结果，总用时 12.39 秒，采样峰值 RSS 838 MiB。部分机械和能力模块返回 partial。录像结果保存缺失原因。Nuke 默认模块冷缓存用时 4.6 秒 |
| 前端 | Node 24，TypeScript 无输出检查及 Vite 7.3.8 生产构建通过。按需加载的 3D 分块约 593 kB，有大小提醒 |
| 真浏览器 | 1920×1080、2560×1440、3440×1440、1280×720、760×800、390×844。评分切换、旧报告、证据跳转、2D/3D 与片段循环、任务搜索和历史版本选择已操作；截图和 WebM 存于本地交付目录 |
| 性能对照 | 基础统计模块冷应用缓存交错三次，Mirage 中位 3.494→2.130 秒。旧版本漏首局。固定旧 facts 重跑模块三次，1.938→0.400 秒，所比 190 项数值的哈希一致。两组测量输入范围不同 |
| API | 同报告真实 HTTP 默认 18,857,088 B / 409.1 ms，紧凑预览 9,922,149 B / 176.7 ms。原始导出、按局明细仍独立可读 |
| 存储 | 真实分析数据的隔离档案副本迁移、备份受阻后恢复、并发打开、任务库损坏旧备份保留均经独立复核 |
| 研究 | 经验概率表、Logistic、装备条件模型在两场样本上可复现；第三场职业 Mirage 单图的 10 条官方评分与本地选手逐一配对。Lab MAE 0.1412、Spearman 0.8207。冻结概率模型原先纳入 22 局，修复后另报 23 局。没有跨赛事评级精度结论 |
| 依赖 | npm 审计、44 项锁定 Python 包的 PyPI 公告复验；Windows x64 CPython 3.12 锁定 wheel 可解析 |
| 持续集成 | 新增 macOS 15 / Windows 2022 的测试构建，限时、限路径，可手动启用 golden。远端运行待验 |

另对 212 MiB 职业 Mirage 的命令扫描进行了三组成对复测。229,234 个命令的七列值一致。分批写 Parquet 后，峰值进程 RSS 中位数从 322.9 降至 245.9 MiB，耗时从 0.283 增至 0.314 秒。该测量只覆盖容器扫描。

两个预览 ZIP 使用源码、预构建 Web UI 和逐文件 SHA-256 清单。在 Mac 干净目录通过从 ZIP 安装依赖、启动、上传 Nuke、独立复算和停止服务。Windows 包以相同检查器验证完整性，真机运行仍待验。构建命令见 app/scripts/package_source.py。

## 重跑

在 app 目录使用锁定依赖。以下命令需要使用者选择的、位于源码树以外的私有目录。可省略 --fetch 仅核对已有样本。

```sh
.venv/bin/python scripts/golden_demos.py "$CS2_GOLDEN_DIR" --fetch
CS2_DATA_DIR="$(mktemp -d)" CS2_GOLDEN_DIR="$CS2_GOLDEN_DIR" .venv/bin/python -m pytest -q tests
(cd frontend && npm ci && npm run build && node --test tests/replay-pose.mjs && PLAYWRIGHT_SKIP_BROWSER_GC=1 npm exec -- playwright install chromium)
.venv/bin/python scripts/browser_golden.py "$CS2_GOLDEN_DIR/mirage.dem"
```

Windows x64 实机启停、卸载、125%/150% DPI 和硬件 3D 仍待验收。现有底图来源记录在 app/frontend/public/maps/NOTICE.txt，公开再分发许可待核实。本次媒体仅作本地复盘证据。职业与普通比赛分布、跨补丁误差、伤害及闪光协同归因需要更大授权样本。

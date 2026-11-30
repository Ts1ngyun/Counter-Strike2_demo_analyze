# 60 分钟优化冲刺

工作树 `codex/v2-analytics`，起点 `5c099d9`。时间均为 2026-12-01 UTC+8。首次任务附件写入 03:00:30。以 03:01:06 实测工程时钟为计时基线。目标验收时刻 04:01:06。

| 实测时间 | 操作和证据 |
| --- | --- |
| 03:01 | 原预览 19430 健康，三路独立并行启动。监督从固定基线另起 19461。 |
| 03:04 | Edge 中打开真实职业 Mirage，获取改前 2D/3D 截图；在第二个录像回合的 tick 15000 取五次 HTTP 读数。 |
| 03:07 | 完成个人存档轻量聚合接口和紧凑帧契约。监督复现旧证据链接刷新后错跳、丢倍速。 |

开发验收服务 19463 使用研究数据的独立副本。正式发布及用户原始录像不参与实验写入。截图、操作录像和测量在工作树相邻的 `CS2DemoLab-v2-artifacts/sprint-60`，开发样本副本在 `private-study/sprint-preview`。
| 03:09–03:14 | 2D/3D 共用有来源的状态、位置/镜头恢复与质量设置。独立对照 68,010 个采样行、5,074 个旧事件与 23 个真实首死。 |
| 03:14–03:23 | 修复 WebGL 上下文丢失仍播放的问题。新增三回合等任意连续正式回合的分侧汇总、首死复核、长期趋势和研究集冻结。首轮集成流程在比赛表处中断。 |
| 约 03:23–03:44 | 子任务用量上限中断。此段未计作主动开发。 |
| 03:44–03:51 | 主开发者接手，修复范围表类型、重复 React key、缓存和大型结果传输。恢复隔离服务，重走从目录选片到 2D/3D、书签刷新、档案保存与重开，完整操作录像已留存。 |
| 03:51–03:57 | 真实录像全量回归 421 项通过；类型检查、生产构建、实际区间循环和跨回合恢复通过。独立复算冻结保留图，增加六候选研究结果视图，持久化研究输入。 |

## 交付状态

- 本地 v2 开发分支，版本 2.0.0-alpha.2。v1.3.0 标签与主分支保留。构建包位于相邻产物目录的 sprint-60/builds，原始录像、碰撞网格、私有参考和用户数据库均排除。
- 当前预览 http://127.0.0.1:19463/ 。完整职业 Mirage 作业 57cbf2f10f524ea4b900ca95e3685005，包含分侧、个人诊断和实测回放。预览数据保存在 private-study/sprint-preview，已保存 Angelka 与 vicu 的真实快照。使用原有本机碰撞地图时，从环境变量 CS2_REPLAY_MAP_DIR 读取。
- 本机证据入口为相邻 CS2DemoLab-v2-artifacts/sprint-60/index.html，含前后截图和完整流程录像。参数、留出实验及分析队列提交记录保存在 Git。独立验收与主开发者后续复验分别记在 [监督报告](SPRINT_60_QA.md)。
- 当前回放支持战术、道具、密度与事件图层，局部放大和分层底图、双方实测坐标、七种镜头、三档渲染分辨率、循环区间、可恢复的本机备注。空间热力使用整局采样。烟雾体积、遮挡可见性与实际客户端动画尚无可靠还原。客户端显存没有直接测量。
- 武器、队名在长热身后才出现的解析情况已有回归覆盖。首死卡使用死亡前一 tick 的队友位置、冻结结束装备、击杀及补枪证据。在同一真实比赛上，combat_review 模块三次交替运行的中位用时从 1.505 秒降至 1.079 秒，采样进程峰值 RSS 约 507 MB 降至 174 MB。
- 研究候选尚未作为线上玩家评分。正式验证需新增不同赛事的完整比赛，补充冻结结束缺失时的样本处理和下包后模型的独立概率校准。跨设备 Windows x64、GPU 驱动、DPI、全屏与安装流程待真机覆盖。已有三套固定实验和基于真实 Demo 的本地复现入口。

## 接续命令

从本工作树根目录执行。各路径相对本工作树。

```sh
export PATH="$HOME/.local/bin:$PATH"
study="../CS2DemoLab-v2-artifacts/sprint-60/research"
app/.venv/bin/python app/scripts/rating_experiment.py test-frozen "$study/reserved.json" "$study/reserved.csv" docs/v2/research/rating-study-frozen-v2.json
(cd app && CS2_GOLDEN_DIR="$(cd ../../CS2DemoLab-v2-artifacts/private-study/demos && pwd)" .venv/bin/python -m pytest -q)
(cd app/frontend && npm run build && node --test tests/replay-pose.mjs)
```

离线研究的开发及保留清单已改为持久目录。事实与结果原件在 private-study/sprint-research，四场额外样本录像与参考 CSV 在 sprint-60/research。不要将私有目录提交或打入软件包。浏览器回归脚本读取 REVIEW_TEST_ORIGIN 和 REVIEW_JOB。会创建书签的测试使用隔离实例。

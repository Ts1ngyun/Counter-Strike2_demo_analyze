# 继续开发

从独立工作树 CS2DemoLab-v2 的 codex/v2-analytics 继续。v1.3.0 标签的解引用结果是 0999a7b。原工作树有未跟踪内容。历史 PR #19 与发布分支分叉，参见 DECISIONS。当前预览未发布到远端。

- 先运行 git status、git log v1.3.0..HEAD。基线场次恢复 0a8d7ac、名单恢复 5d11dc7、六维评分 ab8d70f、跨场权重 abbe540、证据/回放 714ea0b、真实复算 ba2bf00、档案备份 84b0c14、概率/经济研究及后续变更见 git log。
- app/.venv 和 app/frontend/node_modules 是本地开发依赖。未来机器按 USER_GUIDE 安装。日常测试用新的 CS2_DATA_DIR。三份原片和最新分析库保存在同级 CS2DemoLab-v2-artifacts/private-study 中；该目录也保留经人工核对的十行参考 CSV 与 compare 输出。两份开发样本可按 VALIDATION_REPORT 重建；不能把历史工作站路径当作 CI 依赖。
- 用户操作录像和截图存于与工作树同级的 CS2DemoLab-v2-artifacts/ui，构建包在其 packages 子目录。历史视频里的数值属于当时任务快照。
- 真实样本包括 Mirage 九局、Nuke 两局和 ESL Impact 职业 Mirage 二十三局。第三场保留预登记 22 局主结果与修复后 23 局次要分析。研究报告给出了源提交、数据哈希、取样、参数、验证、未改善的实验。补充带可靠匹配的独立赛事和同一 SteamID 的长期数据后再评价精度；当前开发集已多次查看，不得作为最终测试。
- 本地基础数据、公平对枪与同场相对指数可继续使用。依次打开 BACKLOG 中的真实 Windows 及长期档案门禁、扩充数据集、经济修正和更完整的事件归因。未完成项不要修改为通过，也不要更改既有标签。

在工作树根目录重开这次的三个已分析报告，可运行如下命令。正常使用结束后在服务终端按 Ctrl+C。

```sh
CS2_DATA_DIR="$(cd ../CS2DemoLab-v2-artifacts/private-study/analysis && pwd)" bash -c 'cd app && exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 19430'
```

2026-12-01 alpha.2 冲刺记录见 [SPRINT_STATE.md](SPRINT_STATE.md)，包含服务端口、独立数据、模型复算、验收证据与剩余限制。


2026-12-12 当前进度见[封装前评估](PREPACKAGE_REVIEW.md)。前端、3D 放映室、文件副本和本地评分均已更新。验证截图和日志保存在旁边的 CS2DemoLab-v2-artifacts/prepackage-review，校准清单位于 private-study/dec12。下一步是 Windows 和 CS2 实机验收。本轮没有生成新的安装包。

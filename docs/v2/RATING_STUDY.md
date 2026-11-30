# 外部参考评分对照实验

使用本地 Python 3.12 环境，在 app 目录运行。先从应用导出完整 JSON。以下路径均由操作者指定。参考表含 SteamID，请保存在个人研究目录。

```sh
.venv/bin/python scripts/rating_study.py prepare private-refs.csv match1.json match2.json match3.json
.venv/bin/python scripts/rating_study.py validate private-refs.csv match1.json match2.json match3.json > validation.json
```

每个 CSV 行唯一标识一份录像 SHA-256、SteamID 和 both/T/CT。只填写合法获得、人工核实同地图及同范围的评分。填写 reference_version（参考评分修订版本）以及 reference_map_rounds（从参考来源独立核对的整图局数）。导出的逐局计分必须从 0 连续增加到该局数，截断片段不能配完整地图评分。不同参考评分修订版本分开实验。保存来源、比赛 ID、赛事 ID 和实际比赛日期。每场必须属于唯一赛事，多个地图或不同录像视角使用相同比赛 ID。训练集、验证集、测试集按日期先后分别标为 train、validation、test，各集合须有互不重叠的日期和赛事。来源、重复行、匹配、分组或日期检查失败会终止。空白标签跳过，应用评分不充当参考标签。未知角色、经济或武器分组可留空。

实验对照为导出报告的 Rating 2.0 估算、同场六维相对指数、五项基础统计岭回归、加入下包前理论 Swing 的岭回归。名单见脚本 RAW。训练集计算均值及总体标准差，常量列尺度取 1。未惩罚截距为训练标签均值，权重为 (ZᵀZ + αI)⁻¹Zᵀ(y−ȳ)。根据验证 MAE 在 0.1、1、10 中选择 α。各模型独立报告可用行数，同一模型的分组结果含 n。比较不同覆盖范围时请限定共同可用样本。分侧和整场行共享比赛，行级误差不构成独立比赛数量。

预注册模型与分组后，固定版本和 CSV 哈希，最后一次将 validate 改为 test。该动作给出留出集表现，禁止据此反复调参。输出包含输入哈希、参数、MAE、RMSE、含并列名次的 Spearman、Pearson、绝对误差阈值占比和分组误差。常数或单行组无法求相关系数，输出 null。两份开发录像没有外部标签。第三场职业 Mirage 获得 10 条单图参考值。仅对已存在的模型进行描述性比较时使用 compare 动作，可不填写 split。该动作不拟合模型，保留比赛组数、输入摘要与配对误差。研究实测见 research/EXTERNAL_VALIDATION.md。

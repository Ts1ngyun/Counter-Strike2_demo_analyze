# 第三场冻结验证

## 评分前登记

代码和模型固定为提交 48fd874 中的 `lab-phase-alive-v1` 与 `lab-phase-alive-logistic-v1`。主要指标为等回合加权 Brier，次要指标为 Log Loss、固定十分箱 ECE，常数对照为训练集 CT 先验和 0.5。沿用现有每五秒、只取判定前的完整阵容快照规则。全量输出四个模型；即使结果较差也不替换样本或更改参数。验证只用已保存参数，不在第三场重新训练。该单图只能提供一个独立比赛分组的外部观察。

公开的 demofile-net 仓库在固定提交 11452744f0aa870e355796f218a13a321648e8c0 的 demos/download.sh 指向版本化 ZIP。按 ZIP 目录中两支参赛队均具名且文件名明确 BO 地图序号的成员，预选压缩后最小的一场，即 navi-javelins-vs-9-pandas-fearless-m1-mirage.dem（压缩 178455060 字节，原文件 221934142 字节）。此时未读取其录像、比分、统计或标签。使用标准 HTTP Range 读取这一公开 ZIP 的所需字节并核验 ZIP CRC；本地研究使用，不再分发录像。MIT 许可针对上游代码，录像另行授权状态未知。[公开测试数据下载脚本](https://github.com/saul/demofile-net/blob/11452744f0aa870e355796f218a13a321648e8c0/demos/download.sh)

若文件不可解析、阵容不符合入选条件或没有有效回合，记录缺失并停止评分。独立核对赛事、地图、比分、阵容和 Rating 版本后才接收官方参考分。只接受公开可读的原始出处。

## 一次外部验证结果

取得完整成员，校验 CRC 和长度后，SHA-256 为 `0dbf057b8615f83eae5dc65890c1bbaa1d12406837c521d0d1504fe1bb6f16cb`。服务器 patch 13963。2023-10-19 ESL Impact League Season 4 Europe，NAVI Javelins 13–10 9 Pandas Fearless，第一图 Mirage。原始录像逐笔敌杀的十名球员 K/D 全部与官方单图 Both 表一致，录像昵称的大小写与末尾连字符按实际别名匹配。手工核对 10 条单图 Rating 3.0，原始选手级标签仅存本地 CSV，用于配对核查。相同双方不同年份和不同地图有多次交手；单用名称搜索会误配到使用旧版评分的比赛。[赛事赛程、地图及比分](https://www.hltv.org/matches/2367082/navi-javelins-vs-9-pandas-fearless-esl-impact-league-season-4-europe) [官方单图评分](https://www.hltv.org/stats/matches/mapstatsid/164693/navi-javelins-vs-9-pandas-fearless)

预先冻结的旧回合提取只看见 R2–R23。首个 round_start 位于 tick 5798、此前已有一轮实际战斗；原始 R1 有 freeze_end 1240 和 round_end 5478。依据预登记规则，主要分析只纳入已分类的 22 回合，429 个快照（另有 1 个快照未满足条件）。报告没有回填或重跑主样本。录像实际全图为 23 回合；22 回合的选手指标不应对照官方全图 Rating。

| 冻结模型 | Brier | Log loss | ECE |
|---|---:|---:|---:|
| Logistic | 0.1964 | 0.5780 | 0.1306 |
| 经验表 | 0.2422 | 0.6816 | 0.1208 |
| 训练集先验 | 0.2397 | 0.6751 | 0.0909 |
| 固定 50% | 0.2500 | 0.6931 | 0.1364 |

冻结 Logistic 在本次外部观察的 Brier 和 Log loss 较低。分箱误差高于训练集先验。单图误差有明显的比赛内相关性，此结果不支持对地区、赛事类型、新图或当前版本的总体精度宣称。此次外部数据早于开发样本，不能作为面向未来的时间外验证。[冻结参数及分箱详情](external-match.json)

复现主分析需用 48fd874 的回合提取实现生成该录像的事实缓存，然后在 app 目录运行下列命令。校验器拒绝重复比赛组、重复录像和模型摘要不匹配。

```sh
.venv/bin/python scripts/validate_frozen_probability.py \
  ../docs/v2/research/win-probability-pilot.json "$EXTERNAL_FACTS" ESL-S4-EU-2367082
```

其他候选中，CS2DemoKit 只包含已经用于开发的 Nuke。demoinfocs 的测试仓库包含大量旧版 CS:GO 回放和已损坏样本。OpenCS2 有带 CC BY 4.0 数据卡的 CS2 录像与元数据；部分表中的 rating 是数据处理方计算值，需要独立核对来源，页面中的 SteamID 数字还须避免在 JavaScript 浮点解析中丢失精度。[OpenCS2 数据卡](https://huggingface.co/datasets/blanchon/opencs2_dataset_demo)

## 修复回合边界后的次要分析

提交 bcae42e 后从同一原片重新生成缓存。R1 的 freeze_end、round_end、0→1 比分变化使正式回合可恢复，左端的 round_start 仍未观测。此轮验证经过首次结果检查，应与上方已冻结的主要分析分开报告。23 回合共纳入 443 个有效快照；仍有一个快照未满足阵容条件。使用原参数且不重新拟合时，Logistic 的 Brier/Log loss/ECE 为 0.1901/0.5640/0.1348，经验表为 0.2341/0.6636/0.1053，常数训练先验为 0.2325/0.6596/0.0751。结果另存。[全图次要分析与可靠性分箱](external-full-map-secondary.json)

在完整 23 局上重算 basic_stats 与 player_ability，逐人配对官方单图 Both 评分，10/10 有效。此处是一次同图、同选手的描述性误差对照。未回归新权重、未拆分同一比赛中的玩家做训练和测试。

| 指标 | 样本数 | MAE | RMSE | Pearson | Spearman | 绝对误差 ≤0.05 | 绝对误差 ≤0.10 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Lab Rating 同场六维 | 10 | 0.1412 | 0.1734 | 0.8659 | 0.8207 | 10% | 50% |
| Rating 2 估算 | 10 | 0.1218 | 0.1389 | 0.8533 | 0.6261 | 20% | 30% |

本图中 Lab 相对指数的排序相关更高，绝对误差更大。十人共享同一场比赛，因此有效比赛组数为 1；不能推算未来赛事或职业之外的人群精度。官方参考值展示到两位小数且会随后续修订改变。复算时用地图页面 Both 表、检查十人原始 K/D 及比分，再通过 `rating_study.performance` 对普通结果导出中的 `basic_stats.lab_rating_3_raw`、`player_ability.rating_estimate` 与按 Demo 哈希、SteamID、side 配对的参考列计算。在至少另有两个不同赛事及日期顺序适宜的参考组前，无法执行不泄漏的有监督训练、验证、最终测试三划分。

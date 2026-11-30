# Rating 与回合概率研究记录

## 已核对的公开依据

- 2025-08 发布版给出六个分项。击杀、伤害与生存考虑双方个人装备、地图和阵营；多杀与 KAST 还涉及对手全队装备。Swing 涉及伤害份额、补枪及闪光助攻。这些说明不足以还原完整实现。[HLTV 发布说明](https://www.hltv.org/news/42485/introducing-rating-30)
- 2025-10 调整提高击杀子分权重、降低 Swing 权重，调整伤害归因和回合终点分配。参考标签应记录评分修订日期。[HLTV 调整公告](https://www.hltv.org/news/43047/rating-30-adjustments-go-live)
- 2026-10 更新引入拆弹可行时间窗、限制负向击杀 Swing，更新标定总体。已开始拆弹时不能仅用 5/10 秒阈值判断。Lab 将被抑制的模型差值保留在残差中，以便复算。[HLTV 精度更新](https://www.hltv.org/news/45596/rating-30-receives-small-accuracy-improvements)
- 2026-11 Advanced Stats 明确区分预期与实际对枪胜率、角色参考总体、局间及图间分布。页面应分开表示原始量、经济预期和标准化指数。[HLTV Advanced Stats](https://www.hltv.org/news/45885/introducing-the-advanced-stats-tab)
- ESTA 是 CS:GO 的公开轨迹数据集，提供比赛快照和树模型基准，仓库标注 CC BY-SA 4.0。游戏版本和职业比赛场景存在分布差异，本次实验未训练其数据。[数据集与许可证](https://github.com/pnxenopoulos/esta) [原始论文](https://arxiv.org/abs/2209.09861)
- Awpy 另提供基于 KumoTabular、PyTorch 和版本化模型资产的可选预测。当前项目保持原解析器和本地 CPU 推理。尚未实测该模型在 Windows 或 Mac 的性能、验证模型权重许可及缓存体积。[Awpy 推理说明](https://awpy.readthedocs.io/en/latest/win-prob.html) [Awpy 源码及许可](https://github.com/pnxenopoulos/awpy)

## Lab Rating 3 描述性基线

`lab-relative-v1` 从 basic_stats 的整场和分侧记录取 KPR、未封顶原始 ADR、生存率、本地 KAST、多杀回合率和下包前理论 Swing。对每个输入独立在同场同范围取已完整观测的玩家，按参与回合数加权计算均值 μ 与总体标准差 σ。子分为 1 + 0.2 × (x − μ) / σ，常数维度为 1，参考玩家不足两名或本人的输入缺失时返回 null。六维均可算时等权平均。0.2 是预先选定的显示尺度。每个结果保留输入、参考总体、版本及证据。新指数允许短样本负值。

这一基线用于解释同场相对差异。原始 ADR 可能包含过量伤害；理论 Swing 只描述下包前人数变动。六维系数未经外部参考评分拟合。选手跨场平均只表示相对各自场内参照的表现，无法直接比较不同赛事绝对难度。

## Lab 回合胜率实验

`lab-phase-alive-v1` 对每个已判定正式回合，在 freeze end 和其后每五秒取 tick，严格排除 round end 及之后的快照；要求原始状态中每侧五名唯一可辨识参与者。计算 CT/T 存活数及当时是否已经下包。状态和标签在拟合函数中分开传入。未完整观测阵容的快照记录在排除计数。每个回合对损失函数和训练计数合计贡献一个单位，避免较长回合主导模型。

以 CT 获胜为正类。全局先验为 (胜回合数+1)/(总回合数+2)。阶段、阶段×人数单元依次用 (加权胜数+4×父级概率)/(加权总数+4) 平滑，空单元自然退回。T 胜率取补数。回合已有判定时用实际结果作为终点，整场计分过程中不把终点标签作为实时输入。唯一敌杀且前后存活数吻合时，将非负攻击方概率变化给击杀者，并对受害者记相反值。不能区分同 tick 多个事件时保留整体变化；时间、下包、决定胜负的同 tick 事件和模型负跳变留在 CT 残差。完整炸弹时间、拆弹器、正在拆弹信息未写入目前的事实缓存，因此实测下包后归因保留缺失。当前归因尚未拆分伤害、闪光与补枪。

### 复现实验

运行正常分析先生成两个录像的 fact cache。以下命令在 app 目录执行，FACT_MIRAGE 和 FACT_NUKE 分别指含 demos.json 的缓存目录。相同上层比赛或赛事务必使用同一个分组。一份 Demo 哈希不能出现两次。ledger 输出包含玩家标识，仅本地保存。计算参数、数据哈希、排除计数及可靠性曲线均在 [实验报告](research/win-probability-pilot.json)。

```sh
.venv/bin/python scripts/round_probability_study.py \
  --train sample-mirage "$FACT_MIRAGE" --validation sample-nuke "$FACT_NUKE" \
  --ledger /tmp/nuke-local-ledger.json > /tmp/local-wp-study.json
```

样本为两个不同项目的解析器测试录像，来自固定源提交。仓库标注 MIT；录像的独立再分发授权未核实，源码中只记录来源和聚合结果。[Mirage 样本](https://github.com/LaihoE/demoparser/blob/aafa6079f5c53efa036189b5e6fe0aa350523d87/src/parser/test_demo.dem) [Nuke 样本](https://github.com/CS2OpenDev/CS2DemoKit/blob/3e76807db14bc8406268626f23e2b5da7f8223b2/tests/assets/sample-de_nuke.dem)

| 开发验证分组 | Brier | Log loss | ECE |
|---|---:|---:|---:|
| Nuke，全阶段 | 0.3087 | 0.8266 | 0.2709 |
| 固定训练集先验，全阶段 | 0.3017 | 0.8089 | 0.2273 |
| 下包前 | 0.3292 | 0.8712 | 0.3145 |
| 五五开理论模型，下包前 | 0.2151 | 0.6206 | 0.1660 |
| 下包后 | 0.0638 | 0.2909 | 0.2524 |
| 任一方余 ≤2 人 | 0.2077 | 0.5999 | 0.0746 |

Mirage 训练 9 回合、131 快照，Nuke 开发验证 2 回合、20 快照。验证账本 32 行，其中 7 条敌杀分得正向贡献，4 条非正向模型变化保留为残差，1 条下包后的击杀缺少拆弹窗口信息。每行有已观测 Δ 时均核对 CT 玩家贡献 + 残差 = Δ。全阶段结果弱于常数先验，模型保持离线研究状态。该实验没有独立最终测试集。两局无法推断跨地图或跨版本泛化性；可靠性图是描述性统计。尚需更多独立比赛、事件分组与时间外测试，再比较 Logistic 和树模型、加入装备与计时特征、检验经济分层误差。

## 经济条件与对枪胜率试验

`lab-firearm-equipment-v1` 对照同一组 Mirage 训练、Nuke 开发验证，在所属正式回合只选对敌枪械死亡、击杀双方上一 tick 均可识别并存活的事件。条件概率的样本空间是已发生的枪械击杀；接触但无人死亡的交战未被采样。按原始录像 SHA-256 匹配缓存，再从 demoparser2 读取 CCSPlayerPawn.m_unCurrentEquipmentValue。每笔证据同时保存两人 freeze end 与死亡前一 tick 的装备值、两侧在场存活者装备总额、tick 与事件 ID；团队任一成员数据缺失时不计算该侧总值。装备变化可能来自消耗、掉落、换枪等多个原因。

把双方当前个人装备值各分为 0–999、1000–2999、≥3000 三档，仅用于将样本分组。每个有序 CT/T 单元格估计 CT 枪械击杀概率 p=(CT 胜数+8×先验)/(样本数+8)，全局先验=(CT 胜数+1)/(总数+2)。在事件发生后根据胜方阵营取其事前预测概率 q，实验击杀权重为 2×(1−q)。两侧对枪难度相同时权重为 1。这个乘数尚未对总 KPR 做均值保持变换。初始经济快照与团队总额只用于复核，并未作为特征。保存的 patch 标识区分不同时期，完整武器清单、价格变更表、购买意图和半起/强起仍待验证。

| 验证集 (14 次对敌枪械击杀) | Brier | Log loss | ECE |
|---|---:|---:|---:|
| 装备单元模型 | 0.2809 | 0.7600 | 0.1360 |
| 训练集 CT 先验 | 0.2682 | 0.7309 | 0.1349 |
| 等概率基线 | 0.2500 | 0.6931 | 0.0000 |

Mirage 的 64 个参与回合死亡事件中，61 个进入训练，1 个非对敌枪械击杀、2 个在有效时间窗以外。Nuke 的 14 个事件均可计算；3 个回退到全局先验。开局到死前至少一方装备价值变化的样本为 31/61 和 7/14。75 次对枪均有两侧完整团队总额。验证权重范围 0.564–1.436。模型未优于基线，暂不接入生产评分。14 个事件来自两个回合且高度相关，ECE 仅描述本次样本。[参数与分箱报告](research/economy-pilot.json)

```sh
.venv/bin/python scripts/economy_study.py \
  --train sample-mirage "$DEMO_MIRAGE" "$FACT_MIRAGE" \
  --validation sample-nuke "$DEMO_NUKE" "$FACT_NUKE" \
  --ledger /tmp/private-duels.json > /tmp/economy-study.json
```

### 拆弹窗口的原始录像证据

胜率脚本增加可选 `--validation-demo DEMO_HASH DEMO`（配合 `--ledger`）。程序先复核文件 SHA-256，再读击杀前一 tick 的存活 CT、拆弹器及正在拆弹标记。存在明确的真值即证明至少有一名 CT 有包或正在拆弹；缺员、重复或缺失值时无法证实否定。计时仅接受埋包 tick 之前已观察到的唯一有效 mp_c4timer 配置值，并取埋包和击杀前后 tick 的服务器 game_time 上下界，避免在 5/10 秒临界点伪造 subtick 精度。当剩余时间上界已不足适用的最短拆弹时间且无人正在拆弹时，击杀归因归零；剩余时间下界足够或已观察到拆弹进行中时，沿用正常击杀规则；其余情况为未知。已观察到炸弹爆炸的未来时间不作为预测输入。

Nuke 的两次下包后死亡可从原始录像读到上一 tick 的存活 CT 均无拆弹器、无人正在拆弹。两份样本均未在 server_cvar 中返回 mp_c4timer。Nuke tick 13264 的计时器与击杀归因因此保留未知；tick 13564 与回合判定同 tick，变化留在终点残差。复跑 32 行账本仍逐行守恒。定时充足、跨阈值、定时不足和正在拆弹条件另外用边界测试覆盖。

# 第三场冻结验证

## 评分前登记

代码和模型固定为提交 48fd874 中的 `lab-phase-alive-v1` 与 `lab-phase-alive-logistic-v1`。主要指标为等回合加权 Brier，次要指标为 Log Loss、固定十分箱 ECE，常数对照为训练集 CT 先验和 0.5。沿用现有每五秒、只取判定前的完整阵容快照规则。全量输出四个模型；即使结果较差也不替换样本或更改参数。验证只用已保存参数，不在第三场重新训练。该单图只能提供一个独立比赛分组的外部观察。

公开的 demofile-net 仓库在固定提交 11452744f0aa870e355796f218a13a321648e8c0 的 demos/download.sh 指向版本化 ZIP。按 ZIP 目录中两支参赛队均具名且文件名明确 BO 地图序号的成员，预选压缩后最小的一场，即 navi-javelins-vs-9-pandas-fearless-m1-mirage.dem（压缩 178455060 字节，原文件 221934142 字节）。此时未读取其录像、比分、统计或标签。使用标准 HTTP Range 读取这一公开 ZIP 的所需字节并核验 ZIP CRC；本地研究使用，不再分发录像。MIT 许可针对上游代码，录像另行授权状态未知。[公开测试数据下载脚本](https://github.com/saul/demofile-net/blob/11452744f0aa870e355796f218a13a321648e8c0/demos/download.sh)

若文件不可解析、阵容不符合入选条件或没有有效回合，记录缺失并停止评分。独立核对赛事、地图、比分、阵容和 Rating 版本后才接收官方参考分。只接受公开可读的原始出处。

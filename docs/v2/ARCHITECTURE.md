# 从原片到评分证据

1. FastAPI 接受本机上传，使用内容 SHA-256 去重。jobs.sqlite 保存任务、状态及比赛关联。单独工作进程在按内容加锁后解析。
2. adapter 校验 PBDEMS2 命令，demoparser2 解出事件与 tick 采样，发布 Parquet facts。版本、解析器、适配器代码哈希和字段集决定复用。score_after_total 变化与冻结、回合结束证据共同决定计分资格。记录到正式回合冻结结束至获胜事件且比分结算 +1 时，开局缺失 round_start 的片段可恢复；source_start 保持缺失。稀疏读取每个冻结结束 tick 的当前装备价值，T/CT 只在五人完整时合计。players 表融合可验证的冻结结束名单。
3. DuckDB 按界限读取 facts。features/build 派生 shots、bursts、engagements、movement。每个模块声明能力、原始字段、特征、版本与 schema。基础统计使用前一 tick 生命和唯一受伤事件校验有效伤害。回合结算后至下一开始前的死亡和伤害按项目记分规则计入。
4. 模块缓存保存结果和事件证据。round_id 指录制片段，展示局数取可验证记分板。玩家以十进制字符串 SteamID 标识，分侧按该回合实际阵营。时间定位统一使用 demo tick，未观察到 subtick 时不排序。
5. 服务只读投影旧报告。分页 evidence 可按 kind、玩家、阵营、回合查询。React 工作台通过 job、round、tick、player 定位 2D/3D。profiles.sqlite 保存独立快照及版本，归档和原任务生命周期分离。
6. 研究工具与普通解析分离。应用默认展示 lab-relative-v1 描述指数及理论下包前 Swing。离线校准和参考评分导入不阻塞回放，未通过留出验证的模型不进入生产分数。

模块审计入口为 basic_stats、player_ability、combat_review、fun_stats、role_analysis、positioning_analysis、head_line、stop_shooting、recoil_control、utility_analysis。几何可见性、客户端输入、精确烟雾与武器补丁基线仍受上游观测限制。

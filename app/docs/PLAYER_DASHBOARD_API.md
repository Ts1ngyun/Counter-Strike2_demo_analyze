# 个人档案 Dashboard API

接口使用本机应用的 `/api` 路径。SteamID 始终为十进制字符串，不能先转成 JavaScript Number。档案快照保存在 `profiles.sqlite`，不会因任务结果或事实缓存被清理而删除。

## 读取某位玩家的累计数据

`GET /api/profiles/{profile_id}/players/{player_id}/dashboard`

可选查询参数：

| 参数 | 类型 | 含义 |
| --- | --- | --- |
| `map_name` | string | 精确地图名；省略表示全部地图 |
| `side` | `T` 或 `CT` | 省略表示两个阵营；分别对应 team 2、3 |
| `saved_after` | number | 保存时间下界，Unix 秒，包含边界 |
| `saved_before` | number | 保存时间上界，Unix 秒，包含边界 |
| `weapon_category` | `firearm` / `all` / `utility` / `melee` / `other` | 武器表分类；默认 `firearm`，不影响比赛与其他指标统计 |

无效武器分类返回 422。

日期是**存档保存时间**，不是比赛日期。更新快照会更新保存时间。无效阵营、非有限时间戳、负时间戳或起点晚于终点返回 422。不存在的档案返回 404。未收录该 ID 或筛选结果为空时返回 200 和空集合。

响应结构：

```json
{
  "player_id": "76561198000000000",
  "filters": {"map_name": null, "side": null, "saved_after": null, "saved_before": null, "date_basis": "saved", "weapon_category": "firearm"},
  "summary": {
    "match_count": 2, "rounds": 30, "kills": 24, "deaths": 20,
    "kpr": 0.8, "dpr": 0.6666666667, "kd": 1.2,
    "needs_refresh_count": 1,
    "weapon_snapshot_match_count": 2,
    "spatial_snapshot_match_count": 1
  },
  "metrics": [],
  "matches": [],
  "trends": [],
  "weapons": [],
  "multikills": {
    "rounds": {"0": 15, "1": 8, "2": 5, "3": 2},
    "total_rounds": 30, "multi_kill_rounds": 7, "multi_kill_rate": 0.2333333333
  },
  "side_unsupported_modules": [],
  "limitations": []
}
```

`summary` 的回合与基础数值来自完整正式回合的参与证据。KPR、DPR、K/D 分别为总击杀/参与回合、总死亡/参与回合、总击杀/总死亡。零分母返回 null。缺少参与证据或基础指标兼容键冲突时，累计基础数值与多杀汇总返回 null，仍保留逐场数据和分版本指标。空结果的总计是 0，零分母比率是 null。

同一档案、同一 demo_hash、同一 SteamID 只计当前保存版本一次，隐藏条目不参与统计。阵营筛选只使用明确带有所选 team 的指标，不将全场数值冒充阵营数值。不支持的模块列在 `side_unsupported_modules`。已确认没有所选阵营参与回合的比赛不进入本次结果。

### metrics

每项为一个兼容指标组：`key`、`module_id`、`metric_id`、`title`、`scope`、`unit`、`algorithm_version`、`parameter_snapshot`、`aggregation`、`value`、`numerator`、`denominator`、`eligible_count`、`evaluated_count`、`unknown_count`、`coverage`、`unavailable_matches`、`match_count`、`points`。

兼容键包含玩家/范围、算法版本、参数、解析器/归一化/代码及依赖身份。不同键不能混合。`ratio_of_sums` 使用总分子/总分母，`sum` 累加；中位数、分位数和其他不可直接合并的指标只保留 points，不平均。存在有分母但数值未知的样本时，不把缺失分子当成零。

`points` 按保存时间升序，含条目身份、地图、保存时间、逐场 value、numerator、denominator、coverage 和 quality。数值不可用时为 null。

### matches 和 trends

`matches` 的条目字段：`id`、`demo_hash`、`job_id`、`saved`、`revision`、`map_name`、`player_name`、`patch_version`、`needs_refresh`、`needs_analytics_refresh`、`needs_spatial_refresh`。

`job_id` 指向最近关联任务，任务缓存可能已经清理。已保存快照仍可用现有 `GET /api/profiles/{profile_id}/entries/{entry_id}` 读取，历史版本可加 `?revision=1`。

`trends` 按保存时间升序，字段为 `entry_id`、`demo_hash`、`saved`、`map_name`、`rounds`、`kills`、`deaths`、`kpr`、`dpr`、`kd`、`compatibility_key`。缺少参与证据时基础字段为 null。绘图应在 null 或 compatibility_key 改变时断线。未知兼容身份使用 demo 隔离的 `unknown:` 键。

### weapons 和 multikills

武器项：`weapon`、`label`、`category`、`damage_status`、`raw_damage_known`、`unattributed_family_damage`、`fire_events`、`kills`、`hs_kills`、`raw_damage`、`kill_share`、`fire_share`、`hs_kill_pct`、`accuracy`。武器名转为小写并移除 `weapon_` 前缀。

只读取完整参与回合中 `in_live_round=true` 的去重事件；击杀和伤害还必须被基础模块的参与规则接纳。`fire_events` 是开火事件数，不是实际弹丸数；`raw_damage` 为事件记录伤害，未保证过量伤害封顶。默认仅显示枪械，刀和投掷物不进入枪械使用占比分母；选择 all、utility、melee 或 other 可查看对应事件。两种 share 分别按**当前分类表内**总击杀和总开火事件计算，`hs_kill_pct` 按爆头击杀/武器击杀计算。`accuracy` 始终 null，不以 hurt/fire 伪造命中率。

伤害事件中的 `m4a1` 与 `hkp2000` 可能只记录武器基类。只有攻击者同 tick 的唯一开火武器与同 tick 唯一持枪状态一致，且属于相同武器家族时，才归属到 M4A4/M4A1-S 或 P2000/USP-S；不使用最近事件、距离、全场惯用武器或盲目别名合并。每次家族归属的事件 ID、tick、原始名、开火名、状态名和方法保存在 analytics.weapon_attributions 中。

缺少或冲突的证据返回 `ambiguous:m4a1` 或 `ambiguous:hkp2000` 行，label 明示“伤害未归属”，`damage_status=ambiguous`，raw_damage 为该家族未归属的记录伤害。受影响的具体型号行 `damage_status=partial`，`raw_damage=null`；`raw_damage_known` 仅为已确认归属的伤害，`unattributed_family_damage` 给出该家族的未归属总量（说明字段，不应跨型号相加）。完整归属的行 `damage_status=complete`。

analytics 快照当前 schema 为 **2**。旧 schema 1 仍保留基础指标，但不作为可信武器表数据，needs_analytics_refresh=true；刷新会生成 schema 2 修订并保留历史。

武器表只含武器快照就绪的比赛。覆盖场数见 `weapon_snapshot_match_count`；缺失情况也在 limitations 中披露。没有就绪武器快照时返回空数组，不能将它解读为所有比赛均为零。

`multikills.rounds` 的键是每回合对敌击杀数，值为回合数；不存在的桶在数据完整时表示零。多杀定义为至少两次对敌击杀，5 次以上的展示分组可由客户端合并。数据不完整或兼容性冲突时 rounds 与汇总值为 null。

## 保存与批量保存

原有 `POST /api/profiles/{profile_id}/entries` 保持请求 `{ "job_id": "...", "player_ids": ["..."] }` 和响应兼容。保存时同时生成当前选中玩家的 analytics、spatial 快照；原始事实路径与其他玩家高频状态不会写入快照。

`POST /api/profiles/{profile_id}/batch-entries`

```json
{"job_ids": ["job-a", "job-b"], "player_ids": ["76561198000000000"]}
```

job_ids 上限 100，player_ids 上限 64。任务 ID 和玩家 ID 分别去重。每个任务保存保持原有原子性：该任务有不存在的玩家时整项失败；其他任务继续。

```json
{
  "jobs": [
    {"job_id": "job-a", "status": "saved", "entries": [{"player_id": "76561198000000000", "id": "entry-id", "action": "saved", "revision": 1}], "message": "..."},
    {"job_id": "job-b", "status": "failed", "status_code": 410, "error": "任务结果文件已不存在"}
  ],
  "saved_count": 1, "failed_count": 1
}
```

已保存同内容返回 `action: already_saved`，不增加比赛计数或历史修订；内容变化时为 `updated`，历史快照保留。`saved_count` 统计成功处理的任务，包含 already_saved。

## 补全旧快照

`POST /api/profiles/{profile_id}/entries/{entry_id}/refresh`，无请求体。

从条目关联的保留任务和事实缓存生成新的 analytics/spatial 数据。各部分独立恢复，不能读取的新部分不会覆盖已保存的就绪部分。至少有一部分产生就绪的新数据时保存修订，响应与普通保存接口一致。

没有可补全的新数据返回 409；任务不存在、结果缺失等状态保留原有 404/410。不能从缓存补全时，需要重新分析原 demo 并再次保存选中 ID。刷新可能只补全一部分，调用后应重新读取 dashboard 检查 `needs_refresh`。

## 上传重复文件策略

`POST /api/upload` multipart 新增 `duplicate_policy`，默认 `reuse`；显式重算使用 `reanalyze`。无效值返回 422。响应新增 `reused_job`，原有 `duplicate` 表示应用已有相同文件内容，两个字段含义不同。

复用要求相同 demo 内容、规范配置及当前模块和提取身份。已完成结果还会校验指标算法版本、解析器、归一化和提取代码签名；缺失或无效结果不会复用。活动任务必须有匹配的导入身份，旧的无身份活动任务不作为候选。并发重复导入通过数据库事务合并。

显式 reanalyze 与既有 `/api/jobs/{job_id}/retry` 每次创建一个新任务，不被默认复用策略吞掉。重复上传不删除既有任务、历史结果或档案。

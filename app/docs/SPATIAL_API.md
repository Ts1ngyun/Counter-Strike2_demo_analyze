# 地图分析 API

地图分析提供个人在完整正式回合中的射击、死亡、道具投掷与原生爆开/起燃记录。所有接口都是本地只读 GET 请求；不会生成弹道、按最近距离配对道具，或重建玩家画面。

## 接口与数据来源

`GET /api/jobs/{job_id}/spatial` 从已完成任务的事实缓存构建所选玩家的空间视图。`player_id` 必须属于任务；省略时选择任务玩家列表中的第一位。任务或事实不可用时，返回相应 HTTP 错误或 `status: "needs_refresh"`，不会用虚构位置填补。

`GET /api/profiles/{profile_id}/spatial` 读取个人存档中可见条目的持久空间快照。它只合并一个 SteamID 和一个兼容分组。省略 `player_id` 时选择最近可见存档条目所属的第一位玩家；省略 `group` 时选择该玩家最近的可用分组。返回的 `players`、`groups` 用于构建选择器。隐藏条目不参与统计。玩家不属于存档或显式分组不属于玩家时返回 HTTP 422；存档不存在时返回 HTTP 404。

保存玩家到个人存档时，空间快照一并保存；保存完成后，即使原任务事实缓存被清理，聚合仍可使用。点击事件打开 2D 回放仍需要原任务及其事实缓存。旧存档没有空间快照时需要重新分析并重新保存，不会自动把缺失解释为零。

示例：

```text
/api/jobs/JOB_ID/spatial?player_id=STEAM_ID&layer=fire&side=3&normalize=true
/api/profiles/PROFILE_ID/spatial?player_id=STEAM_ID&group=GROUP_ID&layer=utility&z_min=0&offset=150&limit=150
```

## 查询参数

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `player_id` | 默认首位玩家 | 十进制 SteamID 字符串；每次只统计一位玩家 |
| `group` | 最近可用组 | 仅个人存档接口支持；使用响应 `groups[].group` 的不透明标识 |
| `layer` | `fire` | `fire` 射击、`death` 本人死亡、`throw` 本人投掷、`detonation` 爆开/起燃、`utility` 合并投掷与爆开/起燃 |
| `side` | 空字符串 | 空字符串为全部阵营；`2` 为 T；`3` 为 CT |
| `round_id` | 空字符串 | 空字符串为全部完整参战回合；指定时筛选该编号，在多场中匹配相同回合编号 |
| `z_min` | 无 | 世界 Z 下限，包含边界 |
| `z_max` | 无 | 世界 Z 上限，不包含边界；同时指定时须大于下限 |
| `bins` | `40` | 每边网格数，范围 8–80，最多 6400 个非空网格 |
| `normalize` | `false` | `true` 时每格值为 `count × 100 / round_count` |
| `offset` | `0` | 事件明细分页起点，范围 0–1000000 |
| `limit` | `150` | 明细页大小，范围 1–300 |
| `x_min`, `x_max`, `y_min`, `y_max` | 自动 | 可选地图矩形世界边界；必须四个一起提供，且各轴最大值大于最小值 |

所有坐标参数必须为有限数值。非法图层、阵营、数值范围或不完整边界返回 HTTP 422。前端的上下楼层选择器只是使用已知楼层分界设置 Z 上下限；API 不根据地图名称猜测楼层。

## 统计与位置口径

只保留 `complete=true` 回合的 `live_tick` 至 `end_tick`，包含两端，不统计热身、冻结时间及不完整回合。参战回合通过 live tick 的玩家状态、有效阵营和存活状态确认。API 只展示这些已确认参战回合中的记录。

射击点来自射击者，死亡点来自死者，投掷点来自投掷者的**事件同 tick** 玩家状态 `X/Y/Z`。该状态是 tick 末观测，不能解释为枪口或子 tick 精确位置。同 tick 缺失时不使用最近 tick 或插值。原生爆开/起燃使用事件自身的 `x/y/z`，不使用玩家位置代替。

爆开/起燃层支持已采集的 `flashbang_detonate`、`hegrenade_detonate`、`smokegrenade_detonate`、`inferno_startburn` 和 `decoy_detonate`；旧事实若包含 `molotov_detonate` 也可读取。`inferno_startburn` 表示燃烧起点，不表示弹体撞击点或完整燃烧覆盖区域。投掷和爆开不建立推算连线，不能从该接口获得飞行轨迹。

`round_count` 是所选阵营/回合条件下的已确认参战回合总数。选择楼层、Z 范围或裁剪地图边界**不会缩小该分母**。例如 2 场共 20 个符合条件的参战回合，某网格 5 条记录，其每百回合值为 25。分母不可用时归一化值为 `null`，不会用零除或伪造分母。

爆开类型缺失可能是旧缓存未请求该事件，而不是实际未发生。应同时检查返回的 `inventories` 中 `requested`、`available`、`returned`、`counts`、`extraction_complete`（旧缓存可能完全没有清单）。

## `ready` 响应

| 字段 | 含义 |
| --- | --- |
| `status` | `ready`；不可用快照则为 `needs_refresh` 并提供 `reason`；没有可见玩家条目的存档为 `empty` |
| `map_name`, `patch_version`, `group` | 地图、游戏版本与兼容分组标识 |
| `bounds` | 实际使用的 `{xMin,xMax,yMin,yMax}`；未指定时根据全部筛选后的已定位点构造带边距的正方形，无点时使用默认世界坐标范围 |
| `bins`, `cells` | 网格分辨率和非空格数组；每格 `{x,y,count,value}`，x/y 为从左上角起的零基网格索引 |
| `total` | 筛选后全部已定位事件数，包含边界外事件 |
| `clipped` | 在 `total` 中、但位于地图边界外的事件数；不进入网格 |
| `round_count`, `normalized`, `unit` | 分母、是否归一化与当前单位 |
| `events` | 当前页事件，每条包含 `layer,tick,round_id,x,y,z,team,weapon,event_id,job_id,player_id` |
| `offset`, `limit`, `has_more` | 当前明细分页状态 |
| `source_count` | 当前兼容组内参与聚合的可用快照数，不随图层/楼层筛选变化 |
| `unavailable_sources` | 传入该次聚合但不可用的快照数；个人存档中的旧快照另见 `legacy_sources` |
| `missing_positions_unfiltered` | 当前图层在整个选定来源组中缺失有效位置的事件数，**未套用阵营、回合、Z 条件**；联合道具层为投掷与爆开缺失之和 |
| `rounds` | 可选的完整参战回合编号集合 |
| `players` | 当前任务或存档中的可选玩家 |
| `inventories`, `limitations` | 来源事件清单与统计限制 |

个人存档接口还返回 `groups`（`group,map_name,patch_version,demos`）、`player_id` 与 `legacy_sources`。`groups[].demos` 是该玩家相应分组的可见来源数；`legacy_sources` 是该玩家缺失/不可用空间快照的可见条目数。空存档返回 `empty` 和空玩家/分组数组；只有旧快照时返回可选玩家元数据与 `needs_refresh` 状态。

网格汇总**所有符合条件的已定位记录**，不受 `offset`/`limit` 影响。事件页也保留边界外记录，方便检查；点图只绘制当前页中位于地图内的点。满足 `sum(cells[].count) + clipped == total`。因此不能把当前事件页数量当作热力图总样本量。

单个玩家、单场快照最多接收 100000 条候选事件。超过上限时整份快照标记不可用并说明原因，不会把截断数据标记为完整。浏览器只收到网格与最多 300 条事件，不收到完整状态表或全部空间事件。

## 兼容性、坐标与离线底图

同一存档中的相同 demo 哈希、SteamID 只有一个当前条目，重算保留历史修订。空间分组还要求相同的空间格式版本、地图名、游戏 patch、parser 标识、normalization 版本和 extraction adapter 代码签名。缺少 patch、normalization 或 adapter 身份时按 demo 哈希隔离；不同分组不会合并。修改 parser 事件提取代码会通过 adapter 源码哈希产生新的事实缓存身份。

世界坐标规则：X 向右、Y 向上、Z 向上。图片坐标将 Y 翻转：`u=(X-xMin)/(xMax-xMin)`，`v=(yMax-Y)/(yMax-yMin)`。边界上的点进入相应边缘网格，边界外点计入 `clipped`。

前端复用 `frontend/public/maps/map_data.json` 和 PNG 雷达资源，以及回放页保存在当前浏览器的本地校准。离线资源来自固定的 Awpy-data 发布，原始地图图像/overview 归 Valve；资源清单在同目录 `manifest.json`。按地图名选择底图不能证明它与 demo 的地图几何版本完全匹配，不支持的地图或丢失图片会明确显示世界坐标网格。楼层选择仅在资源有高度分界时出现；其他地图可手动筛选 Z。底图不提供碰撞、视线、墙体遮挡、烟雾或弹体模拟。

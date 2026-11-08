# 启动页

入口是本地 React 页面，与现有 FastAPI / React 工作台一起运行。无需联网、图片生成服务或额外前端框架。

## 使用行为

- 每次新加载网页先显示启动页；约 1.4 秒的入场动画后保持静止，点击“进入分析”或按 Esc 进入工作台。没有强制倒计时。
- “跳过”立即进入；主按钮通过约 420 毫秒淡出进入。系统启用减少动态效果时，动画与过渡停用，进入立即完成。
- 工作台页脚可“重看启动页”。进入过的 App 保持挂载，只隐藏且设为 inert，已有上传队列、筛选和组件状态保留。
- 重新加载整个网页仍会终止未完成的浏览器上传，已创建的后端分析任务继续执行。这与普通刷新行为相同。
- 开发时可用 `/?intro=off` 直接进入工作台。其他查询参数（如 job/view/player）保留，进入后仍按原应用处理。
- 人物加载失败不会锁住入口；跳过按钮始终可操作。全页无自动播放音频、循环视频或外部请求。

## 文件边界

| 文件 | 用途 |
| --- | --- |
| `frontend/src/entrance/Entrance.tsx` | 独立视觉组件，只有 `onEnter: () => void` 回调，不请求业务 API |
| `frontend/src/entrance/entrance.css` | 全部样式以 entrance 命名空间限定；字体、动画、混合效果与响应式排版 |
| `frontend/src/entrance/EntryApp.tsx` | 入口/工作台生命周期与焦点管理 |
| `frontend/src/main.tsx` | 原 App 挂载改为 EntryApp |
| `frontend/src/app/App.tsx` | 新增可选 onShowEntrance 属性和页脚“重看启动页”按钮 |
| `frontend/public/entrance/characters.png` | 透明人物图，941×1672，RGBA PNG |
| `frontend/public/entrance/street.png` | 独立街景背景，1672×941，RGB PNG |
| `frontend/public/fonts/caveat/` | 本地手写字体和 SIL OFL 1.1 原始许可 |

生成素材约为9:16/16:9，不将941×1672标为原生1080×1920。原图保留，排版使用 object-fit / cover，不二次破坏人物透明边缘。

## 视觉分层（从底到顶）

1. 银灰空白画布与低对比街景底层。
2. 装饰性等高线 SVG、方向渐隐的点阵；不是从 demo 推算的真实等高线。
3. 圆角磨砂面板：渐变半透明填色、边缘高光和内阴影，无 backdrop-filter 实时背景模糊。
4. 上方暖金圆、下方蓝灰圆，反向渐变；multiply 混合。
5. 人物复制层：放大、灰度、5px 静态高斯模糊、低透明度与 multiply 混合。
6. 横向两端对齐的「反恐精英」大标题（这四字的繁简写法相同）、Caveat 手写 CounterStrike。
7. 左下 CT / 右上 T 原始透明人物层；保持人物轮廓分离。人物只做一次 opacity/transform 入场。
8. 左侧短文案、右侧 DEMO ANALYZER、磨砂入口卡片与按钮、细节标识。

主题采用独立浅银灰海报色，不修改工作台已保存的明暗/自定义主题。进入后仍使用原来的主题。窄屏重排为纵向海报，保留可见主按钮；短屏可滚动，不截断操作。

## 字体与素材

Caveat 为 Pablo Impallari / Caveat Project Authors 的手写字体，SIL Open Font License 1.1 允许随软件嵌入和分发，保留原许可及署名，不单独出售字体。本包保存未修改字体。

- 官方仓库：https://github.com/googlefonts/caveat
- 分发来源：https://github.com/google/fonts/tree/main/ofl/caveat
- 许可文件：`frontend/public/fonts/caveat/OFL.txt`
- 中文沿用项目 HarmonyOS Sans，原许可位于 `frontend/public/fonts/harmonyos/LICENSE.txt`。
- 两张 PNG 为本对话生成素材；Counter-Strike 名称和角色形象不属于字体 OFL 授权，页面不声称是 Valve 官方产品。

## 验收

执行前端生产构建并在实际页面检查：进入按钮、Esc、重看、状态保留、1440×900 和390×844排版；Caveat 加载成功，人物 PNG 透明正常，无入口实时 backdrop-filter。改动不涉及统计公式、API、数据库或归档格式。

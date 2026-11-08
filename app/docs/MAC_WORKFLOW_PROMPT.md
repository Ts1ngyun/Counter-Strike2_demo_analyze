# Mac 接续开发 Prompt

复制以下内容给 Mac 上的编码 Agent：

---

请接续开发 CS2 Demo Lab，仓库是 https://github.com/Ts1ngyun/Counter-Strike2_demo_analyze ，起点为 v1.1.0。当前电脑是 Apple Silicon Mac，仅作为开发环境；最终软件只支持 Windows x64，不要把 macOS 客户端发行当作开发目标。

先检查工作目录、Git 状态和仓库说明，保留未提交修改。阅读 README.zh-CN.md、app/docs/MAC_DEVELOPMENT.md 和现有算法文档。若是解压的开发包，先通过 gh 登录并克隆仓库，再将需要保留的本地修改有选择地迁入；不要把整个目录直接覆盖到主分支。

环境使用原生 arm64 Python 3.12 与 Node.js 24 LTS。不要搬用 Windows 的 .venv 或 node_modules。运行：

```bash
bash app/dev-mac.sh setup
bash app/dev-mac.sh start
```

浏览器访问 http://127.0.0.1:8765。后端在终端前台运行，Ctrl+C 停止。在第二个终端运行 `bash app/dev-mac.sh frontend`，使用 Vite 输出的地址热更新前端。若端口已占用，先识别已有进程，不能随意杀进程。Mac 无须安装 CS2；没有真实 .dem 时不要伪造分析结果来证明功能通过。

核心位置：
- app/backend：FastAPI、录像解析、分析模块、任务调度和存档。
- app/frontend/src/app/App.tsx：页面状态与导航。
- app/frontend/src/views/Analysis.tsx：对局分析。模块点击定位与滚动高亮必须分离，禁止恢复 section 更新 → 自动滚动的循环。
- app/frontend/src/entrance：启动页；app/frontend/src/styles/responsive.css：最后加载的全屏和窄窗口布局规则。
- app/data：用户录像、分析缓存、档案，禁止提交、打包或无授权删除。
- app/VERSION：发行版本，不能为了升级 UI 就修改算法缓存版本。

保留现有四主题、中英切换、阵营切换、档案集、离线回放、折叠式细节、拼刀回合排除规则，以及未知数据不能伪装成零的原则。界面继续使用黑白亮黄的工业风格，正常中文语序，避免空泛文案。没有具体新需求时，先建立可运行开发环境并给出项目状态，不自行大改业务或重写架构。

每次改动后运行 `bash app/dev-mac.sh test` 和 `cd app/frontend && npm run build`；涉及 UI 时查看真实浏览器截图，验证 1920×1080、2560×1440、1366×768 及窄窗口布局和导航。说明实测范围，不能把依赖可安装当作 Mac 实机通过。

所有运行代码须继续兼容 Windows：使用 pathlib，正确处理空格/中文路径、子进程和 UTF-8；保留 START.cmd、STOP.cmd 与 PowerShell 安装脚本。只在 Windows 上完成最终安装和运行验收，包括真实录像导入、分析、档案、回放、退出重启与旧数据保留。Mac 上生成的虚拟环境不能用于 Windows 打包。

未经新授权不要推送、合并或发布下一版本。完成后交付改动清单、测试结果、尚待 Windows 验收的项目和明确的启动步骤。

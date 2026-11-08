# 1.1.0

- 整合本地 UI 更新：四主题、中英切换、对局分析、档案集和离线回放。
- 修复对局分析模块导航反复滚动，适配启动页和全屏/窄窗口布局。
- 保留并整合 GitHub PR #2 的拼刀回合排除与可空回合时间字段修复；旧结果需重新分析才应用新规则。
- 增加 Apple Silicon Mac 的开发脚本和接续工作流，最终用户平台仍为 Windows x64。
- Windows Release 内置前端构建结果，首次安装 Python 依赖需要联网；日常运行无需 Node.js。

## 下载选择

`CS2-Demo-Lab-1.1.0-windows-x64.zip`：Windows 运行发行包（源码与预构建 UI），要求 Python 3.12 x64，不是免安装 EXE。完整解压后运行 START.cmd；用 STOP.cmd 退出。

`CS2-Demo-Lab-1.1.0-macos-arm64-dev.zip`：M 系列 Mac 开发工作区，要求原生 arm64 Python 3.12、Node.js 24。运行 `bash app/dev-mac.sh setup`，再运行 `bash app/dev-mac.sh start`。它不是正式 Mac 客户端。

两包均含源码、预构建 UI 和必要开发资料，不含 .dem、用户档案、数据库、缓存、.venv 或 node_modules。每包附 SHA-256 校验文件。

## 验证范围

- Windows：310 项后端测试通过；TypeScript/Vite 构建通过；批量导入队列检查通过。
- 独立临时目录验证服务启动、1.1.0 健康检查、前端响应及正常退出。
- UI 此前已检查 1080p、2K、超宽屏、笔记本和窄窗口适配及模块导航。
- 已核对 44 个锁定 Python 包均提供 Python 3.12 / macOS 14 arm64 兼容 wheel，shell 语法检查通过。这不等同于 Mac 实机运行验收；需在目标 Mac 完成首次安装及测试。
- 本次没有重新完整解析真实录像，也未在全新 Windows 系统上测试依赖安装；现有录像与档案未被改动。

升级前先停止旧服务并备份 app/data。不要覆盖运行中的数据库；不要将 Windows 的虚拟环境复制到 Mac。

Mac 后续开发请阅读 [开发流程](MAC_DEVELOPMENT.md) 和 [可直接复制给 Agent 的 Prompt](MAC_WORKFLOW_PROMPT.md)。

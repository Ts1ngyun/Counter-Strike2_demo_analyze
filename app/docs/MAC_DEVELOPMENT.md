# Mac development → Windows release

The supported end-user platform is Windows x64. The macOS arm64 archive is a development workspace, not a supported Mac client or an executable application. CS2 does not need to be installed for editing code or previewing the UI. Real analysis requires a locally supplied `.dem` recording.

## Apple Silicon setup

Use native arm64 Python **3.12** and Node.js **24 LTS**. Do not copy a Windows `.venv`, `node_modules`, process IDs or caches. Extract this archive to a writable directory, such as `~/Projects/cs2-demo-lab`.

```bash
cd ~/Projects/cs2-demo-lab
bash app/dev-mac.sh setup
bash app/dev-mac.sh start
```

Open http://127.0.0.1:8765. Keep the terminal open; Ctrl+C stops the development server and its workers. First setup needs Internet access. Python can be selected with `PYTHON=/absolute/path/to/python3.12 bash app/dev-mac.sh setup`.

For frontend hot reload, keep the backend running and use a second terminal:

```bash
bash app/dev-mac.sh frontend
```

Use the local address printed by Vite. Its `/api` proxy targets port 8765. Run `bash app/dev-mac.sh test` and `cd app/frontend && npm run build` before handoff. The production preview serves `frontend/dist`; rebuild it to see source changes there.

## Architecture and data

- `app/backend`: FastAPI routes, demo parsing, analysis and local storage.
- `app/frontend/src`: React/TypeScript UI; `views/Analysis.tsx` owns module navigation; `styles/responsive.css` owns final viewport overrides; `entrance/` owns the cover.
- `app/data/`: local recordings, caches, jobs, archives. Never commit or package it.
- `app/VERSION`: distribution version, independent from algorithm/cache versions in the backend.

Do not remove Windows `.cmd`/PowerShell launchers or introduce macOS-only paths into application code. Use pathlib, portable subprocess handling and UTF-8. Keep scroll tracking passive: only a navigation click or initial deep link may trigger scrolling.

## Windows acceptance gate

Mac build/test success does not replace Windows validation. Before publishing a user release, validate a clean Windows x64 installation, START/STOP launchers, import of a real demo, re-analysis, archives, offline replay, and 1080p/2K/narrow-window navigation. Back up local data before migrating existing records. Do not mark macOS as end-user supported based on this development package.

The 1.1.0 Mac workflow was prepared on Windows; native Mac execution must be verified on the destination machine. The locked demo parser publishes macOS arm64 wheels: https://pypi.org/project/demoparser2/0.42.0/

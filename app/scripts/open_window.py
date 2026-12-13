"""Launch the local review desk in an installed Chromium app window on Windows."""
import os
from pathlib import Path
import subprocess

URL = 'http://127.0.0.1:8765/'


def launch(env, start, fallback):
    for product, executable in [('Microsoft/Edge', 'msedge.exe'), ('Google/Chrome', 'chrome.exe')]:
        for root in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
            if not env.get(root):
                continue
            browser = Path(env[root]) / product / 'Application' / executable
            if browser.is_file():
                try:
                    start([str(browser), '--app=' + URL, '--window-size=1440,900'])
                    return
                except OSError:
                    continue
    fallback(URL)


if __name__ == '__main__':
    launch(os.environ, subprocess.Popen, os.startfile)

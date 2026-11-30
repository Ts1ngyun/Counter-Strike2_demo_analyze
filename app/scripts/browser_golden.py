"""Run real browser regressions on an isolated localhost service and verified Mirage."""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen

from golden_demos import FIXTURES, verify

APP = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mirage',type=Path)
    args = parser.parse_args()
    demo = args.mirage.resolve()
    verify(demo,FIXTURES['mirage'][0])
    with tempfile.TemporaryDirectory() as directory:
        env = {**os.environ,'CS2_DATA_DIR':directory,'PYTHONUTF8':'1'}
        run = subprocess.run([sys.executable,'-m','backend.cli',str(demo)],cwd=APP,env=env,
                             check=True,capture_output=True,encoding="utf-8",timeout=240)
        job = json.loads(run.stdout.strip().splitlines()[-1])
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port = sock.getsockname()[1]
        origin = f'http://127.0.0.1:{port}'
        env.update(REVIEW_TEST_ORIGIN=origin,REVIEW_JOB=job['id'])
        server = subprocess.Popen([sys.executable,'-m','uvicorn','backend.main:app',
                                   '--host','127.0.0.1','--port',str(port),'--log-level','warning'],cwd=APP,env=env)
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local test server exited before readiness')
                try:
                    with urlopen(origin+'/api/health', timeout=1) as response:
                        if json.load(response)['ok']:
                            break
                except URLError:
                    time.sleep(.1)
            else:
                raise TimeoutError('Local browser test service did not start')
            for suite in ('continuous-workspace','review-workspace','rating-workspace','economy-timeline'):
                subprocess.run(['node',f'tests/{suite}.cjs'],cwd=APP/'frontend',env=env,check=True,timeout=180)
        finally:
            server.terminate()
            try:
                server.wait(timeout=15)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == '__main__':
    main()

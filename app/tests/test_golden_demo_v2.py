"""Opt-in integration against hashed upstream recordings, with isolated job storage."""
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest
from scripts.golden_demos import FIXTURES, verify

APP = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize('name', sorted(FIXTURES))
def test_real_recording_end_to_end(tmp_path, name):
    directory = os.environ.get('CS2_GOLDEN_DIR')
    if not directory:
        pytest.skip('Set CS2_GOLDEN_DIR to the verified private sample directory')
    path = Path(directory).resolve()/(name+'.dem')
    verify(path,FIXTURES[name][0])
    proc = subprocess.run([sys.executable,'-m','backend.cli',str(path),'--modules','basic_stats'],
                          cwd=APP,env={**os.environ,'CS2_DATA_DIR':str(tmp_path),'PYTHONUTF8':'1'},
                          encoding="utf-8",capture_output=True,check=True,timeout=180)
    job = json.loads(proc.stdout.strip().splitlines()[-1])
    report = json.loads(Path(job['result']).read_text(encoding='utf8'))
    assert len(report['players']) == 10
    assert report['modules']['basic_stats']['status'] in ('partial','succeeded')
    subprocess.run([sys.executable,str(APP.parent/'docs/v2/audit/verify_real.py'),str(path),job['result']],
                   check=True,timeout=120)

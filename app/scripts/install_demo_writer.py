"""Build the pinned offline Demo editor. Requires Git and a stable Rust toolchain."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

APP = Path(__file__).resolve().parents[1]
REVISION = '042c622d8691e5bee585adceb4c825b88ff94d78'
SUFFIX = '.exe' if os.name == 'nt' else ''


def install():
    for command in ('git', 'cargo'):
        if not shutil.which(command):
            raise SystemExit(f'Missing {command}. Install Git and Rust stable, then rerun this script.')
    assets = APP / 'tools' / 'demo_writer'
    destination = APP / 'data' / 'tools'
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination) as tmp:
        repo = Path(tmp)
        def run(*args):
            subprocess.run(args, cwd=repo, check=True)
        run('git', 'init', '-q')
        run('git', 'fetch', '--depth=1', 'https://github.com/Lyan-edit/CS2-nskinz.git', REVISION)
        run('git', '-c', 'core.autocrlf=false', 'checkout', '-q', '--detach', REVISION)
        crate = repo / 'tools' / 'nskinz-demo-rewriter'
        run('git', 'apply', str(assets / 'standalone.patch'))
        shutil.copyfile(assets / 'lab_sky.rs', crate / 'src' / 'lab_sky.rs')
        run('cargo', 'build', '--locked', '--release', '--bin', 'nskinz-demo-rewriter',
            '--manifest-path', str(crate / 'Cargo.toml'), '--target-dir', str(repo / 'build'))
        (repo / 'build' / 'release' / ('nskinz-demo-rewriter' + SUFFIX)).replace(destination / ('demo-file-writer' + SUFFIX))
    print(destination / ('demo-file-writer' + SUFFIX))


if __name__ == '__main__':
    install()

"""Local, content-deduplicated roster index. Only explicit selections become jobs."""
from importlib.metadata import version
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import threading

from ..core import jobs
from ..core.common import APP, hash_file, read_json, save
from ..core.registry import discover


def pick_directory():
    if sys.platform == 'win32':
        script = """
        Add-Type -AssemblyName System.Windows.Forms
        [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        $dialog.Description = 'Select your CS2 demo folder'
        $dialog.ShowNewFolderButton = $false
        if ($dialog.ShowDialog() -eq 'OK') { [Console]::Write($dialog.SelectedPath) }
        $dialog.Dispose()
        """
        cmd = ['powershell.exe', '-NoProfile', '-STA', '-Command', script]
    elif sys.platform == 'darwin':
        script = 'try\nreturn POSIX path of (choose folder with prompt "CS2 Demo Lab")\non error number -128\nreturn ""\nend try'
        cmd = ['/usr/bin/osascript', '-e', script]
    else:
        raise ValueError('此平台没有系统目录选择器')
    return subprocess.run(cmd, capture_output=True, check=True, encoding='utf-8').stdout.rstrip('\r\n')


class InvalidDemo(ValueError):
    """A format error identified by this version of the native parser."""


PARSER_VERSION = version('demoparser2')


def read_roster(path):
    # Some malformed demos abort inside the native parser. Isolate this from the server.
    proc = subprocess.run([sys.executable, '-X', 'utf8', '-m', 'backend.services.demo_roster', str(path)],
                          cwd=APP, capture_output=True, encoding='utf-8', errors='replace', timeout=180)
    if proc.returncode:
        detail = (proc.stderr.strip().splitlines() or ['Roster unavailable'])[-1][:240]
        if detail.startswith('DemoParser.Exception:'):
            raise InvalidDemo(detail)
        raise ValueError(detail)
    return json.loads(proc.stdout)


def stamp(path):
    info = path.stat()
    if not stat.S_ISREG(info.st_mode) or not 16 <= info.st_size <= 8 * 1024**3:
        raise ValueError('录像大小或类型无效')
    return [info.st_size, info.st_mtime_ns, info.st_ctime_ns]


class DemoCatalog:
    def __init__(self, data):
        self.data = data.resolve()
        self.path = self.data / 'demo-catalog.json'
        self.state = read_json(self.path) if self.path.exists() else {'roots': [], 'files': {}}
        self.lock = threading.RLock()
        self.picker = threading.Lock()
        self.worker = None
        self.stop = threading.Event()
        self.errors = []
        self.scanning = False

    def change_roots(self, paths, remove=False):
        with self.lock:
            if self.scanning:
                raise ValueError('正在扫描目录')
            roots = list(self.state['roots'])
            for raw in paths:
                if remove:
                    if raw in roots:
                        roots.remove(raw)
                    continue
                path = Path(raw)
                if not path.is_absolute() or not path.is_dir():
                    raise ValueError('请选择存在的绝对目录：' + raw)
                path = path.resolve()
                if path.is_relative_to(self.data):
                    raise ValueError('请选择应用数据目录以外的文件夹')
                if path not in map(Path, roots):
                    roots.append(str(path))
            files = {key: row for key, row in self.state['files'].items()
                     if any(Path(key).is_relative_to(root) for root in roots)}
            self.publish(roots, files)
            self.refresh()

    def publish(self, roots, files):
        state = {'roots': roots, 'files': files}
        save(self.path, state)
        self.state = state

    def refresh(self):
        with self.lock:
            if self.scanning or not self.state['roots'] or self.stop.is_set():
                return
            self.scanning = True
            self.errors = []
            self.worker = threading.Thread(target=self.scan, daemon=True)
            self.worker.start()

    def close(self):
        self.stop.set()
        if self.worker:
            self.worker.join()

    def scan(self):
        files = {}
        errors = []
        unavailable = []

        def inaccessible(error):
            errors.append(str(error))
            if error.filename:
                unavailable.append(Path(error.filename))

        roots, old = self.state['roots'], self.state['files']
        known = {r['hash']: r['players'] for r in old.values() if r.get('hash') and not r.get('error')}
        try:
            for root in roots:
                for parent, dirs, names in os.walk(root, onerror=inaccessible):
                    base = Path(parent)
                    dirs[:] = [d for d in dirs if not (base/d).is_symlink() and not (base/d).is_junction()
                               and (base/d) != self.data]
                    for name in names:
                        if self.stop.is_set():
                            return
                        path = base / name
                        key = str(path)
                        if path.suffix.lower() != '.dem' or path.is_symlink() or key in files:
                            continue
                        row = {'players': {}, 'error': '', 'hash': ''}
                        try:
                            if path.resolve() != path or path.is_relative_to(self.data):
                                continue
                            signature = stamp(path)
                            cached = old.get(key, {})
                            reusable = not cached.get('error') or cached.get('invalid_at') == PARSER_VERSION
                            if cached.get('stamp') == signature and reusable:
                                files[key] = {k: v for k, v in cached.items() if k != 'offline'}
                                continue
                            row['stamp'] = signature
                            with path.open('rb') as stream:
                                if stream.read(8) != b'PBDEMS2\0':
                                    raise InvalidDemo('无效的 CS2 录像头')
                            digest = hash_file(path)
                            row['hash'] = digest
                            if digest not in known:
                                known[digest] = read_roster(path)
                            row['players'] = known[digest]
                        except InvalidDemo as error:
                            row.update(error=str(error), invalid_at=PARSER_VERSION)
                        except (OSError, ValueError, subprocess.SubprocessError) as error:
                            row['error'] = str(error)
                        if row['hash']:
                            try:
                                if stamp(path) != row['stamp']:
                                    raise ValueError('扫描时录像已变化，请更新')
                            except (OSError, ValueError) as error:
                                row.update(hash='', players={}, error=str(error))
                                known.pop(digest, None)
                        files[key] = row
            # A disconnected disk is not evidence of deletion. Retain its cache
            # while excluding its paths from selection and player counts.
            for key, row in old.items():
                if key not in files and any(Path(key).is_relative_to(folder) for folder in unavailable):
                    files[key] = {**row, 'offline': True}
            with self.lock:
                self.publish(roots, files)
        except Exception as error:
            errors.append(str(error))
        finally:
            with self.lock:
                self.errors = errors
                self.scanning = False

    def summary(self):
        with self.lock:
            files = list(self.state['files'].values())
            demos = {row['hash'] for row in files if row.get('hash') and not row.get('offline') and not row.get('error')}
            errors = len(self.errors) + sum(bool(row.get('error')) for row in files if not row.get('offline'))
            result = {'roots': len(self.state['roots']), 'demos': len(demos), 'errors': errors,
                      'scanning': self.scanning, 'pending': None}
        if result['scanning'] or errors or any(row.get('offline') for row in files):
            return result
        if demos:
            with jobs.connect() as con:
                for (digest,) in con.execute("SELECT DISTINCT demo_hash FROM jobs WHERE status IN ('succeeded','partial') AND result IS NOT NULL"):
                    demos.discard(digest)
        result['pending'] = len(demos)
        return result

    def status(self):
        with self.lock:
            rows = {}
            errors = list(self.errors)
            for path, row in self.state['files'].items():
                if row.get('offline'):
                    continue
                if row['error']:
                    errors.append(f"{path} · {row['error']}")
                    continue
                digest = row['hash']
                if digest:
                    item = rows.setdefault(digest, {'id': digest, 'paths': [], 'players': {},
                                                   'size': row['stamp'][0]})
                    item['paths'].append(path)
                    item['players'].update(row['players'])
            players = {}
            for row in rows.values():
                row['paths'].sort()
                for pid, name in row['players'].items():
                    player = players.setdefault(pid, {'id': pid, 'name': name, 'count': 0})
                    player['count'] += 1
            return {'roots': self.state['roots'], 'scanning': self.scanning, 'errors': errors,
                    'demos': sorted(rows.values(), key=lambda r: (Path(r['paths'][0]).name.casefold(), r['id'])),
                    'players': sorted(players.values(), key=lambda p: (-p['count'], p['id']))}

    def enqueue(self, digest, config):
        with self.lock:
            state = self.state
        candidates = [Path(path) for path, row in state['files'].items()
                      if digest and row['hash'] == digest and not row['error'] and not row.get('offline')]
        if not candidates:
            raise ValueError('索引中找不到该录像，请更新目录')
        uploads = self.data / 'uploads'
        uploads.mkdir(parents=True, exist_ok=True)
        for path in candidates:
            try:
                if path.resolve(strict=True) != path or path.is_relative_to(self.data):
                    continue
                if stamp(path) != state['files'][str(path)]['stamp']:
                    continue
                with tempfile.NamedTemporaryFile(dir=uploads, suffix='.part', delete=False) as tmp:
                    staging = Path(tmp.name)
                try:
                    hasher = hashlib.sha256()
                    with path.open('rb') as source, staging.open('wb') as dest:
                        while chunk := source.read(4 * 1024**2):
                            hasher.update(chunk)
                            dest.write(chunk)
                            if dest.tell() > state['files'][str(path)]['stamp'][0]:
                                break
                    if hasher.hexdigest() != digest:
                        continue
                    target = uploads / (digest + '.dem')
                    if not target.exists():
                        staging.replace(target)
                finally:
                    staging.unlink(missing_ok=True)
            except FileNotFoundError:
                continue
            manifests = discover()
            versions = {mid: manifests[mid]['version'] for mid in config['modules']}
            job, reused = jobs.create_or_reuse(digest, path.name, target, config, versions)
            return {'id': job['id'], 'reused': reused}
        raise ValueError('录像已移动或改变，请更新目录后重新选择')

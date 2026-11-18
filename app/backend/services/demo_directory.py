"""Incremental imports from a directory explicitly selected on the host."""
import hashlib
import os
import sqlite3
import stat
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from ..core import jobs
from ..core.pipeline import validated_config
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


class DemoDirectory:
    def __init__(self, data):
        self.data = data
        self.index = data / 'demo-directory.sqlite'
        self.lock = threading.Lock()
        self.chooser = threading.Lock()
        self.worker = None
        self.stop = threading.Event()
        self.report = {'scanning': False, 'imported': 0, 'unchanged': 0, 'failed': 0, 'errors': []}

    def directory(self):
        if not self.index.exists():
            return ''
        with sqlite3.connect(self.index) as db:
            row = db.execute('SELECT path FROM source WHERE id=1').fetchone()
            return row[0] if row else ''

    def status(self):
        with self.lock:
            return {'directory': self.directory(), **self.report, 'errors': list(self.report['errors'])}

    def start(self, directory=None):
        with self.lock:
            if self.worker and self.worker.is_alive():
                if directory is not None:
                    raise ValueError('扫描中，请稍后更换目录')
                return
            if directory is not None:
                path = Path(directory).resolve(strict=True)
                if not path.is_dir() or path.is_relative_to(self.data.resolve()):
                    raise ValueError('请选择应用数据目录以外的录像文件夹')
                self.data.mkdir(parents=True, exist_ok=True)
                with sqlite3.connect(self.index) as db:
                    db.execute('CREATE TABLE IF NOT EXISTS source(id INTEGER PRIMARY KEY,path TEXT)')
                    db.execute('CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,size INTEGER,mtime INTEGER)')
                    db.execute('INSERT OR REPLACE INTO source VALUES(1,?)', (str(path),))
            root = self.directory()
            if not root or self.stop.is_set():
                return
            self.report.update(scanning=True, imported=0, unchanged=0, failed=0, errors=[])
            self.worker = threading.Thread(target=self.scan, args=(Path(root),), daemon=True)
            self.worker.start()

    def choose(self):
        if not self.chooser.acquire(blocking=False):
            raise ValueError('目录选择器已打开')
        try:
            path = pick_directory()
            if path:
                self.start(path)
        finally:
            self.chooser.release()

    def disconnect(self):
        with self.lock:
            if self.worker and self.worker.is_alive():
                raise ValueError('请等当前扫描结束后断开目录')
            if self.index.exists():
                with sqlite3.connect(self.index) as db:
                    db.execute('DELETE FROM source')
            self.report.update(scanning=False, imported=0, unchanged=0, failed=0, errors=[])

    def close(self):
        self.stop.set()
        if self.worker:
            self.worker.join()

    def failure(self, error):
        with self.lock:
            self.report['failed'] += 1
            if len(self.report['errors']) < 5:
                self.report['errors'].append(str(error))

    def scan(self, root):
        try:
            config = validated_config({})
            manifests = discover()
            versions = {key: manifests[key]['version'] for key in config['modules']}
            with sqlite3.connect(self.index) as db:
                for parent, dirs, names in os.walk(root, onerror=self.failure):
                    if self.stop.is_set():
                        return
                    base = Path(parent)
                    dirs[:] = [d for d in dirs if not (base/d).is_symlink()
                               and not (base/d).is_junction() and (base/d) != self.data]
                    for name in names:
                        if self.stop.is_set():
                            return
                        path = base / name
                        if path.suffix.lower() != '.dem' or path.is_symlink():
                            continue
                        try:
                            info = path.stat()
                            if not stat.S_ISREG(info.st_mode):
                                continue
                            stamp = (info.st_size, info.st_mtime_ns)
                            old = db.execute('SELECT size,mtime FROM files WHERE path=?', (str(path),)).fetchone()
                            if old == stamp:
                                field = 'unchanged'
                            else:
                                self.ingest(path, stamp, config, versions)
                                db.execute('INSERT OR REPLACE INTO files VALUES(?,?,?)', (str(path), *stamp))
                                db.commit()
                                field = 'imported'
                            with self.lock:
                                self.report[field] += 1
                        except InterruptedError:
                            if self.stop.is_set():
                                return
                            self.failure(name + '：录像仍在写入')
                        except Exception as error:
                            self.failure(f'{name}：{error}')
        except Exception as error:
            self.failure(error)
        finally:
            with self.lock:
                self.report['scanning'] = False

    def ingest(self, path, stamp, config, versions):
        uploads = self.data / 'uploads'
        uploads.mkdir(parents=True, exist_ok=True)
        if not 16 <= stamp[0] <= 8 * 1024**3:
            raise ValueError('文件大小超出范围')
        digest = hashlib.sha256()
        with tempfile.NamedTemporaryFile(dir=uploads, suffix='.part', delete=False) as temp:
            staging = Path(temp.name)
        try:
            with path.open('rb') as source, staging.open('wb') as dest:
                if source.read(8) != b'PBDEMS2\0':
                    raise ValueError('无效的 CS2 录像头')
                source.seek(0)
                while chunk := source.read(4 * 1024**2):
                    if self.stop.is_set() or source.tell() > stamp[0]:
                        raise InterruptedError()
                    digest.update(chunk)
                    dest.write(chunk)
            after = path.stat()
            if (after.st_size, after.st_mtime_ns) != stamp or staging.stat().st_size != stamp[0]:
                raise InterruptedError()
            key = digest.hexdigest()
            target = uploads / (key + '.dem')
            if not target.exists():
                staging.replace(target)
            jobs.create_or_reuse(key, path.name, target, config, versions)
        finally:
            staging.unlink(missing_ok=True)

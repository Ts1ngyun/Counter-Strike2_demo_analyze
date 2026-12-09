"""Produce an independently playable Source 2 recording from a verified source copy."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from threading import Lock
from typing import Annotated

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..core import jobs
from ..core.common import APP, DATA, fingerprint

router = APIRouter(prefix='/api/jobs')
_writer_lock = Lock()
WRITER = APP / 'data' / 'tools' / ('demo-file-writer.exe' if os.name == 'nt' else 'demo-file-writer')
GUNS = {1, 2, 3, 4, 7, 8, 9, 10, 11, 13, 14, 16, 17, 19, 23, 24, 25, 26, 27, 28,
        29, 30, 32, 33, 34, 35, 36, 38, 39, 40, 60, 61, 63, 64}
Kit = Annotated[int, Field(ge=0, le=65535)]


class GunEdit(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    steam_id: str = Field(pattern=r'^[1-9][0-9]{16}$')
    definition: int
    paint: Kit = 0
    seed: int = Field(default=0, ge=0, le=1000)
    wear: float = Field(default=0.01, ge=0.0000001, le=1)
    stickers: list[Kit] = Field(min_length=5, max_length=5)

    @model_validator(mode='after')
    def valid_weapon(self):
        if self.definition not in GUNS or not (self.paint or any(self.stickers)):
            raise ValueError('选择枪型并填写涂装或贴纸 ID')
        return self


class DemoEdit(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    sky: str | None = Field(default=None, pattern=r'^(off|[0-9a-fA-F]{6})$')
    weapon: GunEdit | None = None

    @model_validator(mode='after')
    def has_change(self):
        if not self.sky and not self.weapon:
            raise ValueError('请选择至少一项文件修改')
        return self


def run_writer(args, report=None):
    try:
        proc = subprocess.run([str(WRITER), *map(str, args)], capture_output=True, timeout=900)
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(408, '文件重写超时，请尝试较短的录像。') from exc
    except OSError as exc:
        raise HTTPException(503, '无法启动本机文件重写器，请重新安装。') from exc
    try:
        details = json.loads(report.read_bytes() if report else proc.stdout)
    except (OSError, ValueError):
        details = {}
    if proc.returncode or not details or details.get('ok') is False:
        reason = details.get('error') or proc.stderr.decode(errors='replace')[-600:]
        if 'no writable CEnvSky' in reason:
            reason = '录像中没有可写的天空实体。'
        elif 'panicked' in reason:
            reason = '重写器无法解码此版本的录像。'
        raise HTTPException(422, '文件重写或回读失败。' + str(reason)[:350])
    return details


def copy_verified(source, destination, expected):
    digest = hashlib.sha256()
    with source.open('rb') as src, destination.open('xb') as dst:
        for block in iter(lambda: src.read(4 << 20), b''):
            dst.write(block)
            digest.update(block)
    if digest.hexdigest() != expected:
        raise HTTPException(409, '源录像与分析时的 SHA-256 不一致，请重新导入。')


def generate(stage, source, expected, edit):
    current = stage / 'source.dem'
    copy_verified(source, current, expected)
    stats = {'weapons': 0, 'stickers': 0, 'sky_snapshots': 0, 'active_tick': None}
    if gun := edit.weapon:
        output = stage / 'loadout.dem'
        request = stage / 'request.json'
        response = stage / 'response.json'
        item = dict(definition_index=gun.definition, paint_kit=gun.paint, wear=gun.wear,
                    pattern_seed=gun.seed, stickers=gun.stickers, team='any')
        request.write_text(json.dumps(dict(schema_version=2, input_dem=str(current), output_dem=str(output),
            passes=[dict(steam_id64=gun.steam_id, items=[item])])), encoding='utf-8')
        result = run_writer(['--request', request, '--response', response], response)
        stats.update(weapons=result['weapon_count'], stickers=result['sticker_slot_count'])
        if (gun.paint and not stats['weapons']) or (any(gun.stickers) and
                (not stats['stickers'] or result['missing_sticker_slot_count'])):
            raise HTTPException(422, '未能为该选手和枪型完整写入所选外观。')
        ticks = [row['first_active_tick'] for row in result['resolved_sticker_placements']
                 if row['first_active_tick'] >= 0]
        stats['active_tick'] = min(ticks, default=None)
        current.unlink()
        current = output
    if edit.sky:
        output = stage / 'sky.dem'
        stats['sky_snapshots'] = run_writer(['--sky', current, output, edit.sky])['sky_snapshots']
        if not stats['sky_snapshots']:
            raise HTTPException(422, '没有通过回读的天空快照。')
        current.unlink()
        current = output
    return current, stats


@router.post('/{jid}/demo-edits')
def export_demo(jid: str, edit: DemoEdit):
    job = jobs.get(jid)
    if not job:
        raise HTTPException(404, '任务不存在')
    if not WRITER.is_file():
        raise HTTPException(503, '请在 app 目录运行 python scripts/install_demo_writer.py 安装文件重写器。')
    source = Path(job.get('source') or '')
    if not source.is_file():
        raise HTTPException(409, '缺少原始 .dem，请重新导入录像。')
    if not _writer_lock.acquire(blocking=False):
        raise HTTPException(409, '另一份录像正在导出，请稍后再试。')
    try:
        root = DATA / 'demo-edits' / jid
        root.mkdir(parents=True, exist_ok=True)
        key = fingerprint({'version': 1, 'source': job['demo_hash'], 'edit': edit.model_dump()})
        name = 'edited-' + key[:12] + '.dem'
        folder = root / key
        if not folder.exists():
            # Publish the file and its matching verification receipt together.
            with tempfile.TemporaryDirectory(dir=root) as temp:
                stage = Path(temp)
                artifact, stats = generate(stage, source, job['demo_hash'], edit)
                publish = stage / 'publish'
                publish.mkdir()
                artifact.replace(publish / name)
                (publish / 'receipt.json').write_text(json.dumps(stats), encoding='utf-8')
                publish.rename(folder)
        return {**json.loads((folder / 'receipt.json').read_bytes()), 'filename': name,
                'url': f'/api/jobs/{jid}/demo-edits/{key}'}
    except OSError as exc:
        raise HTTPException(507, '导出无法完成，请检查源文件、可用空间和目录权限。') from exc
    finally:
        _writer_lock.release()


@router.get('/{jid}/demo-edits/{key}')
def download_demo(jid: str, key: str):
    if not re.fullmatch('[a-f0-9]{32}', jid) or not re.fullmatch('[a-f0-9]{64}', key):
        raise HTTPException(404)
    name = 'edited-' + key[:12] + '.dem'
    path = DATA / 'demo-edits' / jid / key / name
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, filename=name, media_type='application/octet-stream')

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
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from ..core import jobs
from ..core.common import APP, DATA, fingerprint, hash_file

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


MAX_RULES = 4


class DemoEdit(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    sky: str | None = Field(default=None, pattern=r'^(off|[0-9a-fA-F]{6})$')
    weapon: GunEdit | None = None  # Original single-rule requests remain valid.
    weapons: list[GunEdit] = Field(default_factory=list, max_length=MAX_RULES)

    @property
    def rules(self):
        return [self.weapon] if self.weapon else self.weapons

    @model_validator(mode='after')
    def has_change(self):
        if self.weapon and self.weapons:
            raise ValueError('请只提交一种装备设置格式')
        # Dropped entities can be picked up by another player. Never let a
        # later rule replace an earlier rule on the same entity.
        if len({gun.definition for gun in self.rules}) != len(self.rules):
            raise ValueError('同一份副本中每种枪型只能设置一次')
        if not self.sky and not self.rules:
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
    if not isinstance(details, dict):
        details = {}
    if proc.returncode or not details or details.get('ok') is False:
        reason = str(details.get('error') or proc.stderr.decode(errors='replace')[-600:])
        if 'no writable CEnvSky' in reason:
            reason = '录像中没有可写的天空实体。'
        elif 'no owned knife' in reason or 'configured Steam IDs' in reason:
            reason = '录像中未找到该选手持有的匹配装备。'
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


class Placement(BaseModel):
    model_config = ConfigDict(strict=True)
    steam_id64: str
    definition_index: int
    first_active_tick: int


class WriterReport(BaseModel):
    model_config = ConfigDict(strict=True)
    ok: bool
    weapon_count: int = Field(ge=0)
    sticker_slot_count: int = Field(ge=0)
    missing_sticker_slot_count: int
    resolved_sticker_placements: list[Placement]


class RuleResult(BaseModel):
    model_config = ConfigDict(strict=True)
    steam_id: str
    definition: int
    weapons: int = Field(ge=0)
    stickers: int = Field(ge=0)
    active_tick: int | None = Field(ge=0)


class Receipt(BaseModel):
    model_config = ConfigDict(strict=True)
    key: str
    sha256: str
    size_bytes: int = Field(gt=0)
    sky_snapshots: int = Field(ge=0)
    rules: list[RuleResult] = Field(max_length=MAX_RULES)

    def summary(self):
        return dict(self.model_dump(exclude={'key'}),
                    weapons=sum(row.weapons for row in self.rules),
                    stickers=sum(row.stickers for row in self.rules),
                    active_tick=min((row.active_tick for row in self.rules
                                     if row.active_tick is not None), default=None))


def apply_rule(stage, current, output, gun):
    request = stage / 'request.json'
    response = output.with_suffix('.json')
    item = dict(definition_index=gun.definition, paint_kit=gun.paint, wear=gun.wear,
                pattern_seed=gun.seed, stickers=gun.stickers, team='any')
    request.write_text(json.dumps(dict(schema_version=2, input_dem=str(current), output_dem=str(output),
        passes=[dict(steam_id64=gun.steam_id, items=[item])])), encoding='utf-8')
    details = run_writer(['--request', request, '--response', response], response)
    try:
        result = WriterReport.model_validate(details)
    except ValidationError as exc:
        raise HTTPException(422, '重写器返回的装备回读报告无效。') from exc
    rows = result.resolved_sticker_placements
    slots = sum(bool(kit) for kit in gun.stickers)
    if (not result.ok or result.missing_sticker_slot_count or
            bool(gun.paint) != bool(result.weapon_count) or bool(slots) != bool(rows) or
            result.sticker_slot_count != slots * len(rows) or
            (slots and gun.paint and len(rows) != result.weapon_count) or
            any(row.steam_id64 != gun.steam_id or row.definition_index != gun.definition for row in rows)):
        raise HTTPException(422, '未能为该选手和枪型完整写入所选外观。')
    tick = min((row.first_active_tick for row in rows if row.first_active_tick >= 0), default=None)
    return RuleResult(steam_id=gun.steam_id, definition=gun.definition,
                      weapons=result.weapon_count, stickers=result.sticker_slot_count, active_tick=tick)


def require_output(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise HTTPException(422, '重写器未生成有效的录像副本。')


def generate(stage, source, expected, edit, key):
    current = stage / 'source.dem'
    copy_verified(source, current, expected)
    rules = []
    sky_snapshots = 0
    # The CLI only reports aggregate paint counts. Run each distinct type
    # separately so a successful match cannot mask another rule's failure.
    for number, gun in enumerate(edit.rules, 1):
        output = stage / f'loadout-{number}.dem'
        try:
            rules.append(apply_rule(stage, current, output, gun))
            require_output(output)
        except HTTPException as exc:
            raise HTTPException(exc.status_code, f'装备规则 {number}：{exc.detail}') from exc
        current.unlink()
        current = output
    if edit.sky:
        output = stage / 'sky.dem'
        sky_snapshots = run_writer(['--sky', current, output, edit.sky]).get('sky_snapshots')
        if type(sky_snapshots) is not int or sky_snapshots <= 0:
            raise HTTPException(422, '没有通过回读的天空快照。')
        require_output(output)
        current.unlink()
        current = output
    return current, Receipt(key=key, sha256=hash_file(current), size_bytes=current.stat().st_size,
                            sky_snapshots=sky_snapshots, rules=rules)


def verified_receipt(path):
    receipt = path.parent / 'receipt.json'
    try:
        if path.parent.is_symlink() or path.is_symlink() or receipt.is_symlink() or not path.is_file():
            return None
        data = Receipt.model_validate_json(receipt.read_bytes())
        if (data.key == path.parent.name and path.stat().st_size == data.size_bytes
                and hash_file(path) == data.sha256):
            return data
    except (OSError, ValidationError):
        pass
    return None


@router.post('/{jid}/demo-edits')
def export_demo(jid: str, edit: DemoEdit):
    job = jobs.get(jid)
    if not job or not re.fullmatch('[a-f0-9]{32}', jid):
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
        key = fingerprint({'version': 2, 'writer': hash_file(WRITER), 'source': job['demo_hash'],
                           'sky': edit.sky and edit.sky.lower(), 'rules': [r.model_dump() for r in edit.rules]})
        name = 'edited-' + key[:12] + '.dem'
        folder = root / key
        path = folder / name
        if folder.is_symlink() or source.resolve().parent == folder.resolve():
            raise HTTPException(409, '导出目录无效，请检查原片位置。')
        receipt = verified_receipt(path)
        if receipt:
            if hash_file(source) != job['demo_hash']:
                raise HTTPException(409, '源录像与分析时的 SHA-256 不一致，请重新导入。')
        else:
            with tempfile.TemporaryDirectory(dir=root) as temp:
                stage = Path(temp)
                artifact, receipt = generate(stage, source, job['demo_hash'], edit, key)
                publish = stage / 'publish'
                publish.mkdir()
                artifact.replace(publish / name)
                (publish / 'receipt.json').write_text(receipt.model_dump_json(), encoding='utf-8')
                if folder.exists():
                    # Repair only our own files. Downloads require a matching
                    # digest, including between these atomic replacements.
                    (publish / name).replace(path)
                    (publish / 'receipt.json').replace(folder / 'receipt.json')
                else:
                    publish.rename(folder)
        return {**receipt.summary(), 'filename': name, 'url': f'/api/jobs/{jid}/demo-edits/{key}'}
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
    if not verified_receipt(path):
        raise HTTPException(409, '副本校验失败，请重新生成。')
    return FileResponse(path, filename=name, media_type='application/octet-stream')

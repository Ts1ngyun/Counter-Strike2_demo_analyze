"""Build a portable source handoff (stdlib only; never includes runtime data)."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

APP = Path(__file__).resolve().parents[1]
ROOT_FILES = {'.gitignore', 'README.md', 'requirements.lock', 'setup.cmd',
              'setup.ps1', 'start.cmd', 'start.ps1', 'stop.cmd', 'stop.ps1', 'VERSION', 'dev-mac.sh'}
OUTER_FILES = {'START.cmd', 'STOP.cmd', '使用说明.txt', 'DEV-MAC.command', 'README.md', 'README.zh-CN.md'}
PREVIEW_DOCS = {
    'SPRINT_STATE.md', 'SPRINT_60_QA.md', 'research/SPRINT_STUDY.md',
    'research/rating-study-frozen-v2.json','research/rating-study-inferno-test.json',
    'ROADMAP.md', 'BACKLOG.md', 'ARCHITECTURE.md', 'RESEARCH_LOG.md', 'DECISIONS.md',
    'PREPACKAGE_REVIEW.md', 'QUALITY_GATES.md', 'VALIDATION_REPORT.md', 'RESUME.md', 'USER_GUIDE.md',
    'UI_REVIEW.md', 'INDEPENDENT_REVIEW.md', 'RATING_STUDY.md',
    'research/win-probability-pilot.json', 'research/economy-pilot.json',
    'research/EXTERNAL_VALIDATION.md', 'research/external-match.json',
    'research/external-full-map-secondary.json', 'audit/verify_external.py', 'audit/verify_real.py', 'audit/mirage-basic-cold.jsonl',
}
SOURCE_DIRS = {'backend', 'tests', 'module_template'}
EXCLUDED_PARTS = {'__pycache__', 'node_modules', '.venv', 'data', '.pytest_cache',
                  '.git', '.npm-cache', '.pip-cache'}


def included(path):
    rel = path.relative_to(APP)
    if any(p in EXCLUDED_PARTS for p in rel.parts) or path.is_symlink():
        return False
    if path.suffix.lower() in {'.pyc', '.pyo', '.dem', '.sqlite', '.db', '.log', '.zip'}:
        return False
    if len(rel.parts) == 1:
        return rel.name in ROOT_FILES
    if rel.parts[:-1] == ('tools', 'demo_writer'):
        return rel.name in {'standalone.patch', 'lab_sky.rs', 'COPYING'}
    if rel.parts[0] in SOURCE_DIRS:
        return path.suffix in {'.py', '.json', '.yaml', '.yml', '.md'} or rel.name == '.gitkeep'
    if rel.parts[0] == 'docs':
        if 'HANDOFF' in rel.name or rel.name.startswith(('TEAM_PLAN_', 'INTEGRATION_API_')) or rel.name == 'REPLAY_3D_CONTRACT.md':
            return False
        return (path.suffix == '.md' or rel.name.startswith('ui-redesign-') or
                rel.name in {'glass-ui-preview.png','terminal-ui-preview.png','openapi.json','ui-evidence.png','revision-ui-stop.png','revision-validation.json','ui-appearance-light.png','ui-appearance-dark.png','replay-ui-map.png','review-ui-flash.png','review-ui-combat.png','review-ui-profiles.png','review-v3-validation.json','flash-validation.json'})
    if rel.parts[0] == 'scripts':
        return path.suffix == '.py' and rel.name != 'probe.py'
    if rel.parts[0] == 'frontend':
        return (rel.parts[1] in {'src', 'dist', 'public'} or
                (len(rel.parts) == 3 and rel.parts[1] == 'tests' and path.suffix in {'.mjs','.cjs'}) or
                (rel.parts[1] == 'scripts' and path.suffix == '.mjs') or
                (len(rel.parts) == 2 and rel.name in {
                    'package.json', 'package-lock.json', 'tsconfig.json',
                    'vite.config.ts', 'index.html'}))
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, default=APP.parent / 'deliverables')
    parser.add_argument('--platform', choices=['windows-x64', 'macos-arm64-dev'], required=True)
    args = parser.parse_args()
    if not (APP / 'frontend/dist/index.html').is_file():
        raise SystemExit('Build frontend first: cd frontend && npm run build')
    files = sorted(p for p in APP.rglob('*') if p.is_file() and included(p))
    names = {p.relative_to(APP).as_posix() for p in files}
    required = ROOT_FILES | {'backend/main.py', 'frontend/dist/index.html', 'docs/MAC_DEVELOPMENT.md'}
    if missing := required - names:
        raise SystemExit(f'Missing required files: {sorted(missing)}')
    args.output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    version = (APP/'VERSION').read_text(encoding='utf-8').strip()
    import re
    if not re.fullmatch(r'\d+\.\d+\.\d+(?:-alpha\.\d+)?', version):
        raise SystemExit('Invalid release version')
    target = args.output_dir / f'CS2-Demo-Lab-{version}-{args.platform}.zip'
    outer_files = OUTER_FILES | {'docs/v2/' + name for name in PREVIEW_DOCS}
    for name in outer_files:
        if not (APP.parent/name).is_file():
            raise SystemExit(f'Missing outer launcher/readme: {name}')
    entries = []
    with ZipFile(target, 'x', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(outer_files):
            body = (APP.parent/name).read_bytes()
            from zipfile import ZipInfo
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = (0o100755 if name.endswith('.command') else 0o100644) << 16
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, body)
            entries.append({'path':name,'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest()})
        for path in files:
            name = 'app/' + path.relative_to(APP).as_posix()
            body = path.read_bytes()
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = (0o100755 if name.endswith('.sh') else 0o100644) << 16
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, body)
            entries.append({'path': name, 'bytes': len(body),
                            'sha256': hashlib.sha256(body).hexdigest()})
        archive.writestr('app/SOURCE_MANIFEST.json', json.dumps({
            'format_version': 2, 'version':version, 'created_utc': stamp,
            'package_kind': 'Windows Web shell with prebuilt UI and local Python backend' if args.platform == 'windows-x64' else 'Apple Silicon development workspace; Windows is the release target',
            'platform': args.platform,
            'files': entries,
        }, ensure_ascii=False, indent=2))
    with ZipFile(target) as archive:
        assert archive.testzip() is None
        for entry in entries:
            assert hashlib.sha256(archive.read(entry['path'])).hexdigest() == entry['sha256']
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    target.with_suffix('.zip.sha256').write_text(f'{digest}  {target.name}\n', encoding='ascii')
    print(json.dumps({'archive': str(target.resolve()), 'bytes': target.stat().st_size,
                      'files': len(entries), 'sha256': digest}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

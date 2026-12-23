"""Distribution must never capture user demos, caches or installed runtimes."""
import importlib.util
import json
from pathlib import Path
import pytest
from backend.version import APP_VERSION
from backend.main import health, app

spec=importlib.util.spec_from_file_location('packager',Path(__file__).parents[1]/'scripts/package_source.py')
packager=importlib.util.module_from_spec(spec)
spec.loader.exec_module(packager)


@pytest.mark.parametrize('relative',[
    'data/uploads/private.dem','frontend/public/private.DEM','docs/ui-redesign-private.DEM',
    'data/profiles.sqlite','data/results/report.json','.venv/config.json',
    'frontend/node_modules/package.json','backend/__pycache__/main.pyc',
    'docs/ui-redesign-log.log','frontend/public/archive.ZIP',
])
def test_private_or_generated_files_excluded(relative):
    assert not packager.included(packager.APP/relative)


def test_release_identity_and_required_files():
    assert APP_VERSION=='2.0.0-alpha.3'
    assert health()['version']==app.version==APP_VERSION
    frontend = packager.APP / 'frontend'
    package = json.loads((frontend / 'package.json').read_text(encoding='utf-8'))
    lock = json.loads((frontend / 'package-lock.json').read_text(encoding='utf-8'))
    assert package['version'] == lock['version'] == lock['packages']['']['version'] == APP_VERSION
    assert 'VERSION' in packager.ROOT_FILES
    assert {'START.cmd','STOP.cmd','使用说明.txt','DEV-MAC.command'} <= packager.OUTER_FILES
    assert all((packager.APP.parent/name).is_file() for name in packager.OUTER_FILES)
    assert packager.included(packager.APP/'backend/version.py')
    assert not packager.included(packager.APP/'docs/REPLAY_3D_CONTRACT.md')
    assert packager.included(packager.APP/'docs/MAC_DEVELOPMENT.md')
    assert packager.included(packager.APP/'dev-mac.sh')


def test_entrance_assets_and_frontend_checks_are_portable():
    for name in ['frontend/src/entrance/Entrance.tsx',
                 'frontend/public/entrance/characters.png',
                 'frontend/public/entrance/street.png',
                 'frontend/public/fonts/caveat/Caveat.ttf',
                 'frontend/public/fonts/caveat/OFL.txt',
                 'frontend/scripts/batch-smoke.mjs']:
        assert packager.included(packager.APP/name)


def test_windows_app_window_and_default_browser(tmp_path):
    from scripts.open_window import launch, URL
    env = {'ProgramFiles': str(tmp_path / 'Program Files')}
    seen = []
    launch(env, seen.append, seen.append)
    assert seen.pop() == URL
    for product, exe in [('Google/Chrome', 'chrome.exe'), ('Microsoft/Edge', 'msedge.exe')]:
        path = Path(env['ProgramFiles']) / product / 'Application' / exe
        path.parent.mkdir(parents=True)
        path.touch()
        launch(env, seen.append, seen.append)
        assert seen.pop()[:2] == [str(path), '--app=' + URL]

    def blocked(args):
        raise PermissionError()
    launch(env, blocked, seen.append)
    assert seen == [URL]
    assert packager.included(packager.APP/'scripts/open_window.py')
    assert 'PREPACKAGE_REVIEW.md' in packager.PREVIEW_DOCS

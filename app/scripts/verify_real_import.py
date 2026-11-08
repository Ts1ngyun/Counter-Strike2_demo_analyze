"""Exercise streaming upload with a real local demo in an isolated temporary DB."""
import asyncio
import json
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from starlette.datastructures import UploadFile
from backend import main
from backend.core import jobs

async def verify(source):
    with tempfile.TemporaryDirectory(prefix='cs2-identity-') as directory:
        main.DATA = jobs.DATA = Path(directory)
        async def upload(name, policy='reuse'):
            return await main.upload(UploadFile(source.open('rb'), filename=name), '{"modules":["basic_stats"]}', policy)
        original = await upload(source.name)
        renamed = await upload('renamed.dem')
        concurrent = await asyncio.gather(upload('batch-a.dem'), upload('batch-b.dem'))
        reanalyzed = await upload('again.dem', 'reanalyze')
        assert all(x['id'] == original['id'] for x in [renamed, *concurrent])
        assert reanalyzed['id'] != original['id']
        assert len(jobs.list_matches()) == 1
        assert len(jobs.list_jobs()) == 2
        assert not list((Path(directory)/'uploads').glob('*.part'))
        return dict(bytes=source.stat().st_size, uploads=5, matches=1, analysis_versions=2,
                    digest=original['demo_hash'], renamed_reused=True, concurrent_reused=True)

if __name__ == '__main__':
    print(json.dumps(asyncio.run(verify(Path(sys.argv[1]))), indent=2))

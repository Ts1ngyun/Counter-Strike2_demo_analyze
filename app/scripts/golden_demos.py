"""Verify a private golden-fixture directory, optionally fetch pinned upstream fixtures."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
from urllib.request import urlopen

FIXTURES = {
    'mirage': ('84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2',
               'https://raw.githubusercontent.com/LaihoE/demoparser/aafa6079f5c53efa036189b5e6fe0aa350523d87/src/parser/test_demo.dem'),
    'nuke': ('ab09a78268e24db2fe6c21672c9faadd631452cdc735b20aa193e86d2173801f',
             'https://raw.githubusercontent.com/CS2OpenDev/CS2DemoKit/3e76807db14bc8406268626f23e2b5da7f8223b2/tests/assets/sample-de_nuke.dem'),
}


def verify(path, expected):
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'Fixture checksum mismatch: {path.name}')


def prepare(directory, fetch=False):
    directory.mkdir(exist_ok=True, parents=True)
    for name, (expected, url) in FIXTURES.items():
        path = directory/(name+'.dem')
        if path.exists() or not fetch:
            verify(path, expected)
            continue
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as stream:
            temp = Path(stream.name)
        try:
            with urlopen(url, timeout=45) as response, temp.open('wb') as stream:
                while chunk := response.read(1024*1024):
                    stream.write(chunk)
            verify(temp, expected)
            try:
                os.link(temp, path)
            except FileExistsError:
                verify(path, expected)
        finally:
            temp.unlink(missing_ok=True)
    return {k:{'sha256':h, 'source':url} for k,(h,url) in FIXTURES.items()}


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path)
    p.add_argument('--fetch',action='store_true')
    args = p.parse_args()
    print(json.dumps(prepare(args.directory,args.fetch),indent=2))

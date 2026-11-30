"""Lossless local browser transport for repeated metric definitions and parameters."""
from functools import lru_cache
import gzip
import hashlib
import json

from fastapi.responses import Response

from .results import _read, result_file_key, result_preview

# These properties are manifest/algorithm metadata. One module often repeats
# the very same definition thousands of times across players, rounds and guns.
METADATA = ('module_id', 'metric_id', 'definition', 'config_hash', 'algorithm_version',
            'parameter_snapshot', 'limitations', 'method', 'aggregation', 'side_basis', 'unit')


def pack_preview(preview):
    modules = {}
    for mid, module in preview['modules'].items():
        templates, index, rows = [], {}, []
        for item in module.get('metrics', []):
            template = {key: item[key] for key in METADATA if key in item}
            key = json.dumps(template, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
            if key not in index:
                index[key] = len(templates)
                templates.append(template)
            rows.append([index[key], {k: v for k, v in item.items() if k not in template}])
        modules[mid] = {**module, 'metrics': rows, 'metric_templates': templates}
    return {**preview, 'encoding': 'shared-metrics-v1', 'modules': modules}


@lru_cache(maxsize=2)
def _encoded(path, modified, size):
    packet = pack_preview(result_preview(_read(path, modified, size), compact=True))
    content = json.dumps(packet, allow_nan=False, ensure_ascii=False, separators=(',', ':')).encode()
    etag = 'W/"' + hashlib.sha256(content).hexdigest() + '"'
    return content, gzip.compress(content, compresslevel=1, mtime=0), etag


def accepts_gzip(header):
    qualities = {}
    for token in header.lower().split(','):
        name, _, options = token.strip().partition(';')
        if name not in ('*', 'gzip'):
            continue
        try:
            quality = float(options.strip().removeprefix('q=')) if options else 1
        except ValueError:
            quality = 0
        qualities[name] = 0 < quality <= 1
    return qualities.get('gzip', qualities.get('*', False))


def report_response(jid, request):
    content, compressed, etag = _encoded(*result_file_key(jid))
    headers = {'ETag': etag, 'Cache-Control': 'private, no-cache', 'Vary': 'Accept-Encoding'}
    validators = [v.strip().removeprefix('W/') for v in request.headers.get('if-none-match', '').split(',')]
    if '*' in validators or etag[2:] in validators:
        return Response(status_code=304, headers=headers)
    if accepts_gzip(request.headers.get('accept-encoding', '')):
        headers['Content-Encoding'] = 'gzip'
        content = compressed
    return Response(content, media_type='application/json', headers=headers)

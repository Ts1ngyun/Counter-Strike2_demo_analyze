"""Prepare local rating references and evaluate grouped, chronological holdouts.

Run with the project's Python environment. See docs/v2/RATING_STUDY.md.
"""
import argparse
import csv
import hashlib
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

RAW = ('kpr', 'dpr', 'adr_raw', 'kast_local', 'multi_kill_rate')
FIELDS = ('demo_hash', 'player_id', 'side', 'map', 'match_id', 'event_id', 'match_date',
          'split', 'source', 'reference_version', 'reference_map_rounds', 'reference_rating', 'role', 'weapon', 'economy', 'population')
PARTITIONS = ('train', 'validation', 'test')


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def load_reports(paths):
    data = {}
    files = {}
    for path in paths:
        report = json.loads(path.read_text(encoding='utf-8'))
        demo = report['demo']['demo_hash']
        if demo in files:
            raise ValueError('Duplicate demo export: ' + demo)
        files[demo] = digest(path)
        scored = [r for r in report.get('rounds', []) if r.get('complete')]
        continuous = bool(scored) and all(r.get('score_before_total') == i and
            r.get('score_after_total') == i+1 and r.get('score_delta') == 1 for i,r in enumerate(scored))
        for module in ('basic_stats', 'player_ability'):
            for m in report['modules'].get(module, {}).get('metrics', []):
                scope = m['scope']
                if set(scope) not in ({'player_id'}, {'player_id','team'}):
                    continue
                if module == 'player_ability' and m['metric_id'] != 'rating_estimate':
                    continue
                side = {2:'T', 3:'CT', None:'both'}[scope.get('team')]
                key = (demo, str(scope['player_id']), side)
                row = data.setdefault(key, {'map':report['demo']['header'].get('map_name'),
                                             'verified_map_rounds':len(scored) if continuous else None})
                row[m['metric_id']] = m['value']
                if m['metric_id'] == 'round_swing':
                    row['complete_preplant_swing'] = m['value'] if m.get('unknown_count') == 0 else None
    return data, files


def prepare(path, data):
    with path.open('x', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        for (demo, player, side), row in sorted(data.items()):
            writer.writerow(dict(demo_hash=demo, player_id=player, side=side, map=row['map']))


def read_references(path, data, *, require_split=True, partitions=PARTITIONS):
    rows = []
    seen = set()
    groups = defaultdict(dict)
    dates = defaultdict(list)
    match_meta = {}
    map_matches = {}
    versions = set()
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for line, ref in enumerate(csv.DictReader(stream), 2):
            if not ref['reference_rating'].strip():
                continue
            key = tuple(ref[k] for k in FIELDS[:3])
            if key in seen or key not in data or ref['map'] != data[key]['map']:
                raise ValueError(f'Line {line}: duplicate or unmatched player/map/side')
            seen.add(key)
            split = ref['split']
            if (require_split and split not in partitions) or not ref['source'].strip():
                raise ValueError(f'Line {line}: missing source or invalid split')
            version = ref['reference_version'].strip()
            versions.add(version)
            if len(versions) != 1 or not version:
                raise ValueError(f'Line {line}: missing or mixed reference rating versions')
            if int(ref['reference_map_rounds']) != data[key].get('verified_map_rounds'):
                raise ValueError(f'Line {line}: exported scoreboard does not cover the reference map')
            day = date.fromisoformat(ref['match_date'])
            match = ref['match_id'].strip()
            identity = (ref['event_id'].strip(), day)
            if match_meta.setdefault(match, identity) != identity or map_matches.setdefault(key[0],match) != match:
                raise ValueError(f'Line {line}: inconsistent match, event or date')
            dates[split].append(day)
            for col in ('demo_hash', 'match_id', 'event_id'):
                group = ref[col].strip()
                if not group or groups[col].setdefault(group, split) != split:
                    raise ValueError(f'Line {line}: missing or overlapping {col}')
            label = float(ref['reference_rating'])
            if not math.isfinite(label) or label < 0:
                raise ValueError(f'Line {line}: invalid rating')
            rows.append({**ref, **data[key], 'target':label})
    if not rows:
        raise ValueError('No matched reference labels')
    if not require_split:
        return rows
    if any(not dates[k] for k in partitions):
        raise ValueError('Missing labeled partition: ' + ', '.join(k for k in partitions if not dates[k]))
    if any(max(dates[a]) >= min(dates[b]) for a,b in zip(partitions, partitions[1:])):
        raise ValueError('Split date ranges overlap')
    return rows


def performance(actual, predicted):
    y, p = np.array(actual), np.array(predicted)
    if len(y) == 0:
        return {'n':0}
    error = abs(y-p)
    def correlation(a,b):
        if len(a) < 2 or min(np.ptp(a),np.ptp(b)) == 0:
            return None
        return float(np.corrcoef(a,b)[0,1])
    return {'n':len(y), 'mae':float(error.mean()), 'rmse':float(np.sqrt(np.mean(error**2))),
            'pearson':correlation(y,p), 'spearman':correlation(pd.Series(y).rank(), pd.Series(p).rank()),
            'error_le_005':float(np.mean(error <= .05)), 'error_le_010':float(np.mean(error <= .1))}


def fit_ridge(rows, features, penalty):
    x = np.array([[row[f] for f in features] for row in rows], dtype=float)
    y = np.array([row['target'] for row in rows])
    mu, sd = x.mean(axis=0), x.std(axis=0)
    sd[sd == 0] = 1
    z = (x-mu)/sd
    w = np.linalg.solve(z.T @ z + penalty*np.eye(len(features)), z.T @ (y-y.mean()))
    return {'features':list(features), 'means':mu.tolist(), 'scales':sd.tolist(),
            'weights':w.tolist(), 'intercept':float(y.mean()), 'penalty':penalty}


def predict(model,row):
    return model['intercept'] + sum(w*(row[f]-mu)/sd for f,mu,sd,w in zip(
        model['features'], model['means'], model['scales'], model['weights']))


def evaluate(rows, final):
    partition = 'test' if final else 'validation'
    result = {}
    for name, inputs in [('rating2', ('rating_estimate',)), ('lab_relative', ('lab_rating_3_raw',)),
                         ('ridge_raw', RAW), ('ridge_with_preplant_swing', (*RAW,'round_swing'))]:
        available = [row for row in rows if all(row.get(f) is not None and math.isfinite(row[f]) for f in inputs)]
        train = [r for r in available if r['split']=='train']
        validation = [r for r in available if r['split']=='validation']
        held = [r for r in available if r['split']==partition]
        model = None
        if name.startswith('ridge'):
            if not train or not validation:
                result[name] = {'status':'missing training or validation features'}
                continue
            candidates = [fit_ridge(train, inputs, alpha) for alpha in (.1,1,10)]
            model = min(candidates, key=lambda m: sum(abs(predict(m,r)-r['target']) for r in validation))
        groups = defaultdict(list)
        for row in held:
            pair = row['target'], predict(model,row) if model else row[inputs[0]]
            groups['all'].append(pair)
            for k in ('side','map','role','weapon','economy','population'):
                groups[f"{k}/{row.get(k) or 'unknown'}"].append(pair)
            band = 'low' if pair[0]<.8 else ('high' if pair[0]>1.2 else 'middle')
            groups['reference_band/'+band].append(pair)
        result[name] = {'model':model, 'eligible':len(held), 'labeled':sum(r['split']==partition for r in rows),
                        'errors':{k:performance(*zip(*v)) for k,v in groups.items()}}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare','compare','validate','test'])
    parser.add_argument('references', type=Path)
    parser.add_argument('reports', nargs='+', type=Path)
    args = parser.parse_args()
    data, files = load_reports(args.reports)
    if args.action == 'prepare':
        prepare(args.references, data)
        return
    if args.action == 'compare':
        rows = read_references(args.references, data, require_split=False)
        results = {}
        for key in ('rating_estimate','lab_rating_3_raw'):
            paired = [(r['target'],r[key]) for r in rows if r.get(key) is not None]
            results[key] = performance(*zip(*paired)) if paired else {'n':0}
        print(json.dumps({'study_version':1,'analysis':'descriptive comparison without fitting',
                          'exports':files,'reference_sha256':digest(args.references),
                          'match_groups':len({r['match_id'] for r in rows}),
                          'matched_labels':len(rows),'errors':results},indent=2,allow_nan=False))
        return
    rows = read_references(args.references, data)
    print(json.dumps({'study_version':1, 'exports':files, 'reference_sha256':digest(args.references),
                      'partition':'test' if args.action=='test' else 'validation',
                      'results':evaluate(rows, args.action=='test')}, indent=2, allow_nan=False))


if __name__ == '__main__':
    main()

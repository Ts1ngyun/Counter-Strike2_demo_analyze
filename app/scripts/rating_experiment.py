"""Freeze a development fit before opening a later event's local score references.

A manifest lists report, demo and facts paths per game. See docs/v2/research/SPRINT_STUDY.md.
"""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts import economy_study as economy
from scripts import rating_study as rating

VERSION = 'lab-rating-study-v2'
MODELS = {
    'rating2': ('rating_estimate',),
    'lab_relative': ('lab_rating_3_raw',),
    'ridge_raw': rating.RAW,
    'ridge_preplant': (*rating.RAW, 'complete_preplant_swing'),
    'ridge_equipment': ('econ_kpr', 'econ_dpr', *rating.RAW[2:]),
    'ridge_equipment_preplant': ('econ_kpr', 'econ_dpr', *rating.RAW[2:], 'complete_preplant_swing'),
}
IDS = ('match_id', 'event_id', 'demo_hash')


def fingerprint(obj):
    encoded = json.dumps(obj, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')
    return hashlib.sha256(encoded).hexdigest()


def cohort(manifest, references, partitions):
    games = json.loads(manifest.read_text())
    reports = [Path(entry['report']) for entry in games]
    data, exports = rating.load_reports(reports)
    rows = rating.read_references(references, data, partitions=partitions)
    if any(row['side'] != 'both' for row in rows):
        raise ValueError('This model trains on whole-map player labels only')
    observations = {}
    for game in games:
        summary, duels = economy.extract(Path(game['demo']), Path(game['facts']))
        demo = summary['hash']
        if demo in observations or demo not in exports:
            raise ValueError('Duplicate or unmatched demo in manifest')
        observations[demo] = (summary, duels)
    if set(exports) != set(observations) or set(exports) != {r['demo_hash'] for r in rows}:
        raise ValueError('Every report must have its own verified recording, facts and reference labels')
    return rows, observations, exports


def weights_for(rows, observations, model):
    """Apply the weapon adjustment to live firearm encounters only. Other kills retain weight one."""
    pid_delta = defaultdict(lambda: [0., 0.])
    summaries = {}
    for demo, (summary, duels) in observations.items():
        unseen = 0
        for duel in duels:
            estimate = economy.predict(model, duel)
            unseen += int(estimate['training_cell_duels'] == 0)
            change = estimate['adjusted_kill_weight'] - 1
            winner = 3 if duel['ct_won'] else 2
            pid_delta[demo, duel['participants'][winner]][0] += change
            pid_delta[demo, duel['participants'][5-winner]][1] += change
        summaries[demo] = {'duels':len(duels), 'global_fallback_duels':unseen,
                           'missing_snapshot_players':len(summary['missing_live_duelist_ids']),
                           'excluded':summary['excluded']}
    augmented = []
    for row in rows:
        demo, pid = row['demo_hash'], row['player_id']
        kills, deaths = pid_delta[demo, pid]
        n = row.get('participated_rounds')
        known = n and pid not in observations[demo][0]['missing_live_duelist_ids']
        augmented.append({**row,
            'econ_kpr': (row['kills']+kills)/n if known and row.get('kills') is not None else None,
            'econ_dpr': (row['deaths']+deaths)/n if known and row.get('deaths') is not None else None})
    return augmented, summaries


def available(rows, inputs):
    return [r for r in rows if all(r.get(key) is not None and math.isfinite(r[key]) for key in inputs)]


def predict(row, specification):
    model = specification['ridge']
    return rating.predict(model, row) if model else row[specification['inputs'][0]]


def assess(rows, specification):
    selected = available(rows, specification['inputs'])
    if specification.get('unavailable'):
        selected = []
    groups = defaultdict(list)
    for r in selected:
        pair = (r['target'], predict(r, specification))
        groups['all'].append(pair)
        for key in ('map','match_id','side','population','role','weapon','economy'):
            groups[key+'/'+(r.get(key) or 'unknown')].append(pair)
        band = 'low' if r['target']<.8 else 'high' if r['target']>1.2 else 'middle'
        groups['reference_band/'+band].append(pair)
    errors = {k:rating.performance(*zip(*v)) for k,v in groups.items()}
    maps = [v['mae'] for k,v in errors.items() if k.startswith('match_id/')]
    return {'labeled':len(rows),'eligible':len(selected),'matches':len(maps),
            'match_mean_mae':sum(maps)/len(maps) if maps else None,'errors':errors}


def train_and_freeze(rows, observations):
    train = [r for r in rows if r['split']=='train']
    validation = [r for r in rows if r['split']=='validation']
    train_maps = {r['demo_hash'] for r in train}
    if len({r['match_id'] for r in train}) < 2 or not validation:
        raise ValueError('Equipment cross-fitting requires two independent training matches and later validation')
    match_id = {r['demo_hash']:r['match_id'] for r in rows}
    train_duels = [duel for demo in sorted(train_maps) for duel in observations[demo][1]]
    pooled = economy.fit(train_duels)
    # Player-label training uses equipment frequencies from the other training matches.
    crossfitted, exposure = [], {}
    for demo in sorted(train_maps):
        other = [d for src in sorted(train_maps) if match_id[src] != match_id[demo] for d in observations[src][1]]
        augmented, summary = weights_for([r for r in train if r['demo_hash']==demo],
                                         {demo:observations[demo]}, economy.fit(other))
        crossfitted.extend(augmented)
        exposure.update(summary)
    held_maps = {r['demo_hash'] for r in validation}
    augmented, held_exposure = weights_for(validation, {h:observations[h] for h in held_maps}, pooled)
    exposure.update(held_exposure)
    specs, scores = {}, {}
    for name, inputs in MODELS.items():
        eligible_train = available(crossfitted, inputs)
        spec = dict(inputs=list(inputs), ridge=None, train_eligible=len(eligible_train))
        if name.startswith('ridge'):
            if not eligible_train or not available(augmented, inputs):
                spec['unavailable'] = 'missing training or validation inputs'
            else:
                candidates = [{**spec,'ridge':rating.fit_ridge(eligible_train,inputs,alpha)}
                              for alpha in (.1,1.,10.)]
                spec = min(candidates, key=lambda m: assess(augmented,m)['match_mean_mae'])
        specs[name] = spec
        scores[name] = assess(augmented,spec)
    # Rank only candidates with full development-validation coverage on identical labels.
    candidates = [name for name,s in scores.items() if s['eligible']==len(validation)]
    selected = min(candidates, key=lambda name:scores[name]['match_mean_mae']) if candidates else None
    return dict(version=VERSION,scope='both', models=specs,selected=selected, equipment_model=pooled,
                equipment_exposure=exposure, validation=scores,
                groups={k:sorted({r[k] for r in rows}) for k in IDS},
                development_through=max(r['match_date'] for r in rows),
                reference_version=rows[0]['reference_version'])


def external_test(frozen, rows, observations):
    if frozen['version'] != VERSION or not rows:
        raise ValueError('Unrecognized model version or empty test')
    if any(r['split']!='test' or r['reference_version']!=frozen['reference_version'] or
           r['match_date'] <= frozen['development_through'] for r in rows):
        raise ValueError('Final references must use the frozen version from a later test event')
    if any({r[k] for r in rows}.intersection(frozen['groups'][k]) for k in IDS):
        raise ValueError('Held-out event, match or recording overlaps development')
    augmented, exposure = weights_for(rows,observations,frozen['equipment_model'])
    return {'selected_in_development':frozen['selected'], 'equipment_exposure':exposure,
            'results':{name:assess(augmented,spec) for name,spec in frozen['models'].items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['freeze','test-frozen'])
    parser.add_argument('manifest', type=Path)
    parser.add_argument('references', type=Path)
    parser.add_argument('artifact', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.action=='freeze':
        rows, obs, exports = cohort(args.manifest,args.references,('train','validation'))
        model = train_and_freeze(rows,obs)
        model.update(exports=exports, reference_sha256=rating.digest(args.references))
        payload = {'model':model, 'model_sha256':fingerprint(model)}
        with args.artifact.open('x') as file:
            json.dump(payload,file,indent=2,sort_keys=True,allow_nan=False)
        print(json.dumps({'model_sha256':payload['model_sha256'],'selected':model['selected']}))
    else:
        payload = json.loads(args.artifact.read_text())
        if payload['model_sha256'] != fingerprint(payload['model']):
            raise ValueError('Frozen model fingerprint mismatch')
        rows, obs, exports = cohort(args.manifest,args.references,('test',))
        result = external_test(payload['model'],rows,obs)
        result.update(version=VERSION, model_sha256=payload['model_sha256'], exports=exports,
                      reference_sha256=rating.digest(args.references))
        if args.output:
            with args.output.open('x') as file:
                json.dump(result,file,indent=2,allow_nan=False)
        else:
            print(json.dumps(result,indent=2,allow_nan=False))


if __name__=='__main__':
    main()

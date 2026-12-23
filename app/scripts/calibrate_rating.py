"""Calibrate offline with reviewed player-map references. Never fetch data at startup."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.modules.basic_stats.rating_projection import FEATURES, VERSION, rating_inputs, scoring_rounds
from scripts.rating_study import fit_ridge, performance, predict
from backend.modules.player_ability.analyzer import rating_estimate

TEAMS = {'both': None, 'CT': 3, 'T': 2}


def extract(game):
    report = json.loads(Path(game['path']).read_bytes())
    rounds = scoring_rounds(report['rounds'])
    if game['hash'] != report['demo']['demo_hash'] or len(rounds) != game['rounds']:
        raise ValueError('Recording hash or scored round count mismatch')
    basic = report['modules']['basic_stats']
    data = rating_inputs(rounds, basic)
    stats = basic['details']['round_stats']
    ids = {r['round_id'] for r in rounds}
    duels = basic['details']['highlights']['duels']
    rows = []
    for ref in game['rows']:
        pid, team = ref['player_id'], TEAMS[ref['side']]
        key = pid, team
        selected = [r for r in stats if r['player_id']==pid and r['round_id'] in ids and (team is None or team == r['team'])]
        included = {r['round_id'] for r in selected}
        kills = sum(r['values'].get('kills', 0) for r in selected)
        deaths = sum(r['values'].get('deaths', 0) for r in selected)
        enemy_deaths = sum(d['victim_id'] == pid and d['round_id'] in included for d in duels)
        # Some historical scoreboards count only enemy deaths.
        if (kills != ref['kills'] or ref['deaths'] not in (deaths, enemy_deaths)
                or key not in data or not 0 <= ref['rating'] <= 10):
            raise ValueError(f"Unpaired K/D, scope, or label on {game['mapid']}")
        baseline = {m['metric_id']:m['value'] for module in ('player_ability','basic_stats')
                    for m in report['modules'][module]['metrics']
                    if m['scope'] == ({'player_id':pid} if team is None else {'player_id':pid,'team':team})}
        if len(rounds) != sum(bool(r['complete']) for r in report['rounds']):
            # The stored pre-rollback aggregates include an annulled round.
            def total(field):
                return sum(r['values'].get(field, 0) for r in selected)
            baseline['rating_estimate'] = rating_estimate(dict(rounds=len(selected), kills_known=True,
                damage_known=True, rating_unknown_rounds=0, kills=kills, deaths=deaths,
                kast_rounds=total('kast'), damage_dealt=total('raw_damage'), assists=total('assists')))
            baseline.pop('lab_rating_3_raw', None)
        rows.append(dict(data[key], player=pid, side=ref['side'], target=ref['rating'],
                         rating2=baseline.get('rating_estimate'), relative=baseline.get('lab_rating_3_raw')))
    if len(rows) != 30 or len({(r['player'],r['side']) for r in rows}) != 30 or len(data) != 30:
        raise ValueError('All ten players and three scopes must be paired exactly once')
    return rows


def evaluate(rows, model):
    result = {}
    for scope in ('both','T','CT'):
        subset = [r for r in rows if r['side']==scope]
        measures = {'estimate':performance([r['target'] for r in subset],
                                          [max(0.,predict(model,r)) for r in subset])}
        for field in ('rating2','relative'):
            if all(r[field] is not None for r in subset):
                measures[field] = performance([r['target'] for r in subset], [r[field] for r in subset])
        result[scope] = measures
    return result


def calibrate(games):
    for key in ('hash','series','event','mapid'):
        if len({g[key] for g in games}) != len(games):
            raise ValueError('Keep one map per distinct event and series')
    if set(g['split'] for g in games) != {'train','test'}:
        raise ValueError('Expected disjoint development and test groups')
    groups = [extract(g) for g in games if g['split']=='train']
    if len(groups) < 3:
        raise ValueError('Need at least three development matches')
    errors = {}
    for alpha in (0.1, 1., 10., 30.):
        absolute = []
        for i, dev in enumerate(groups):
            train = [row for j, group in enumerate(groups) if j != i for row in group]
            fit = fit_ridge(train, FEATURES, alpha)
            absolute.extend(abs(max(0.,predict(fit,r))-r['target']) for r in dev)
        errors[alpha] = sum(absolute)/len(absolute)
    model = fit_ridge([r for g in groups for r in g], FEATURES, min(errors, key=errors.get))
    model.update(version=VERSION, train_maps=[g['mapid'] for g in games if g['split']=='train'])
    held = {g['mapid']: evaluate(extract(g), model) for g in games if g['split']=='test'}
    return model, {'development_mae':errors, 'holdout':held}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('manifest', type=Path)
    cli.add_argument('output', type=Path)
    args = cli.parse_args()
    model, report = calibrate(json.loads(args.manifest.read_bytes()))
    args.output.write_text(json.dumps(model, indent=2, allow_nan=False)+'\n', encoding='utf-8')
    print(json.dumps(report, indent=2, allow_nan=False))

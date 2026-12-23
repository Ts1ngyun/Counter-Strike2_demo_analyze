"""Verify the frozen 2367082 evaluation from native events and player ticks only.

Run from repository root with the locked app Python and pass the original DEM.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from demoparser2 import DemoParser

DIGEST = '0dbf057b8615f83eae5dc65890c1bbaa1d12406837c521d0d1504fe1bb6f16cb'
RESEARCH = Path(__file__).resolve().parents[1] / 'research'


def run(path, preregistered):
    with path.open('rb') as stream:
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == DIGEST
    parser = DemoParser(str(path))
    native = {name: parser.parse_event(name, other=['is_warmup_period', 'total_rounds_played'])
              for name in ['round_freeze_end','round_end','round_start','bomb_planted']}
    freezes = native['round_freeze_end'].sort_values('tick')
    ends = native['round_end'].sort_values('tick')
    assert len(freezes) == len(ends) == 23
    assert not freezes.is_warmup_period.any() and not ends.is_warmup_period.any()
    assert freezes.tick.iloc[0] == 1240 < ends.tick.iloc[0] == 5478 < native['round_start'].tick.min() == 5798
    intervals = list(zip(freezes.tick, ends.tick, ends.winner))
    grid = {t for start, end, _ in intervals for t in range(start, end, 320)}
    frames = parser.parse_ticks(['is_alive','team_num','team_rounds_total'],
                                ticks=sorted(grid | {t+1 for t in ends.tick}))
    states = dict(tuple(frames[frames.team_num.isin([2,3])].groupby('tick')))
    pilot = json.loads((RESEARCH/'win-probability-pilot.json').read_text())
    report_name = 'external-match.json' if preregistered else 'external-full-map-secondary.json'
    external = json.loads((RESEARCH/report_name).read_text())
    empirical = pilot['model']
    beta = np.array(pilot['logistic_model']['coefficients'])
    data = []
    for n,(start,end,winner) in enumerate(intervals):
        def score(tick):
            frame = states[tick]
            values = frame[['team_num','team_rounds_total']].drop_duplicates()
            assert set(values.team_num) == {2,3} and len(values) == 2
            return values.team_rounds_total.sum()
        # On this patch some scoreboard entities settle one tick after round_end.
        assert score(start) == n
        assert score(end+1) == n+1
        if preregistered and n == 0:
            continue  # Frozen pre-fix extractor required a round_start event.
        ct_y = int(winner == 3)
        plants = native['bomb_planted'].tick
        table = []
        for tick in range(start,end,320):
            playing = states.get(tick)
            if playing is None or playing.steamid.nunique() != 10 or len(playing) != 10:
                continue
            if playing.team_num.value_counts().to_dict() != {2:5,3:5} or playing.is_alive.isna().any():
                continue
            alive = playing[playing.is_alive]
            ct, t = ((alive.team_num==team).sum() for team in (3,2))
            planted = int(plants.between(start,tick).any())
            if not ct or (not t and not planted):
                continue
            ct_z,t_z = (ct-3)/2,(t-3)/2
            lp = 1 / (1 + np.exp(-np.dot(beta,[1,ct_z,t_z,planted,ct_z*planted,t_z*planted])))
            prior = empirical['global_ct']
            for category, lookup in [('phase',str(planted)),('cell',f'{planted}/{ct}/{t}')]:
                wins,total = empirical[category].get(lookup,[0,0])
                prior = (wins+empirical['strength']*prior)/(total+empirical['strength'])
            table.append([prior,lp,empirical['global_ct'],.5])
        assert table
        for predictions in table:
            data.append((ct_y,1/len(table),predictions))
    assert len(data)==external['dataset']['samples']
    count = len(intervals) - int(preregistered)
    assert count==external['dataset']['rounds']
    y,w,p = zip(*data)
    y,w,p = np.array(y),np.array(w),np.array(p)
    for col,key in enumerate(('empirical','logistic','training_prior','neutral')):
        prob=p[:,col]
        brier=np.average((prob-y)**2,weights=w)
        loss=np.average(-np.log(np.where(y,prob,1-prob)),weights=w)
        bins=np.minimum((prob*10).astype(int),9)
        ece=sum(abs(np.sum(w[bins==k]*(prob[bins==k]-y[bins==k]))) for k in np.unique(bins))/w.sum()
        expected=external['metrics'][key]
        np.testing.assert_allclose([brier,loss,ece],[expected[k] for k in ('brier','log_loss','ece')],atol=1e-12,rtol=0)
    print(f'{count} included rounds, {len(data)} eligible states, 12 scores verified')


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('demo',type=Path)
    cli.add_argument('--preregistered', action='store_true', help='Verify the original 22-round evaluation')
    args=cli.parse_args()
    run(args.demo,args.preregistered)

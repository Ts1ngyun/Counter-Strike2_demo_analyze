import csv
import pytest
from scripts.rating_study import FIELDS, RAW, evaluate, prepare, read_references, performance


def samples(tmp_path):
    data = {}
    for i in range(3):
        for pid in ('1','2'):
            data[(str(i)*64,pid,'both')] = dict.fromkeys(RAW, float(pid)) | {'map':'de_nuke','round_swing':0}
    path = tmp_path/'refs.csv'
    prepare(path, data)
    with path.open() as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        i = int(r['demo_hash'][0])
        r.update(source='synthetic unit test', match_date=f'2025-01-0{i+1}', event_id=f'event{i}', match_id=f'match{i}',
                 split=('train','validation','test')[i], reference_rating=r['player_id'])
    return data,path,rows


def save(path, rows):
    with path.open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=FIELDS); w.writeheader(); w.writerows(rows)


@pytest.mark.parametrize('key',['event_id','match_id','match_date'])
def test_holdouts_are_grouped_and_chronological(tmp_path,key):
    data,path,rows=samples(tmp_path)
    rows[-1][key]=rows[0][key]
    save(path,rows)
    with pytest.raises(ValueError): read_references(path,data)


def test_fitting_does_not_read_holdout_targets(tmp_path):
    data,path,rows=samples(tmp_path)
    save(path,rows)
    old=evaluate(read_references(path,data),False)
    rows[-1]['reference_rating']='100'
    save(path,rows)
    assert old==evaluate(read_references(path,data),False)
    assert old['ridge_raw']['eligible']==2
    assert performance([1,1],[1,2])['spearman'] is None

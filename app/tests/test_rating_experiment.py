import copy

import pytest
from scripts import rating_experiment as experiment


def synthetic():
    rows, obs = [], {}
    for i, split in enumerate(('train','train','validation','test')):
        h = str(i)
        for pid in ('1','2'):
            val = float(pid)/2
            rows.append(dict(split=split,match_id='match'+h,event_id='event'+h,match_date='2025-01-0'+str(i+1),
                demo_hash=h,side='both',map='de_nuke',reference_version='unit',player_id=pid,target=val,
                kills=2,deaths=1,participated_rounds=4,**dict.fromkeys(experiment.rating.RAW,val),
                lab_rating_3_raw=val,rating_estimate=val,complete_preplant_swing=1.))
        obs[h] = (dict(missing_live_duelist_ids=[],excluded={}),
                  [dict(cell='3000+/0-999',ct_won=int(i!=1),participants={2:'1',3:'2'})])
    return rows,obs


def test_freeze_selection_never_sees_final_event_and_round_trips():
    rows, obs=synthetic()
    dev=rows[:-2]
    model=experiment.train_and_freeze(dev,{k:v for k,v in obs.items() if k!='3'})
    checksum=experiment.fingerprint(model)
    assert model['groups']['event_id']==['event0','event1','event2']
    assert model['models']['ridge_raw']['train_eligible']==4
    first=experiment.external_test(model,rows[-2:],{'3':obs['3']})
    assert first['results']['ridge_equipment']['eligible']==2
    changed=copy.deepcopy(rows[-2:]);changed[0]['target']=3000
    experiment.external_test(model,changed,{'3':obs['3']})
    assert checksum==experiment.fingerprint(model)
    for key in ('event_id','match_id','demo_hash','match_date','reference_version'):
        wrong=copy.deepcopy(rows[-2:]);wrong[1][key]=dev[0][key] if key!='reference_version' else 'different'
        with pytest.raises(ValueError):
            experiment.external_test(model,wrong,{'3':obs['3']})


def test_unknown_equipment_excludes_only_affected_player_and_unseen_bracket_falls_back():
    rows,obs=synthetic()
    meta,duels=obs['3']
    meta['missing_live_duelist_ids']=['1']
    training=experiment.economy.fit([dict(cell='other',ct_won=0)])
    adjusted,summary=experiment.weights_for(rows[-2:],{'3':(meta,duels)},training)
    assert adjusted[0]['econ_kpr'] is None and adjusted[0]['econ_dpr'] is None
    assert adjusted[1]['econ_kpr'] != adjusted[1]['kpr']
    assert summary['3']['global_fallback_duels']==1

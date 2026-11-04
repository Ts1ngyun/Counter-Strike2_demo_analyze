from fastapi import FastAPI
from fastapi.testclient import TestClient
from backend.core.match_type import classify_events, classification_of, weapon_kind
from backend.routers import profiles
from tests.test_profiles import fixture_result


def ev(name, weapon, live=True, rid='r001'):
    return {'event_name': name, 'weapon': weapon, 'in_live_round': live, 'round_id': rid}


ROUNDS = [{'round_id': 'r001', 'phase': 'official'}, {'round_id': 'r000', 'phase': 'warmup'}]


def test_weapon_kind_names():
    for name in ['knife', 'knife_t', 'weapon_knife', 'bayonet', 'knife_karambit', 'weapon_knife_butterfly', 'm9_bayonet', 'fists', 'axe']:
        assert weapon_kind(name) == 'melee', name
    for name in ['hegrenade', 'weapon_flashbang', 'inferno', 'world', None, '']:
        assert weapon_kind(name) == 'neutral', name
    for name in ['ak47', 'weapon_awp', 'taser', 'deagle', 'some_future_gun']:
        assert weapon_kind(name) == 'firearm', name


def test_knife_only_match_excluded():
    events = [ev('weapon_fire', 'weapon_knife'), ev('player_hurt', 'knife'), ev('player_death', 'knife_t'),
              ev('player_death', 'bayonet'), ev('weapon_fire', 'weapon_hegrenade')]
    c = classify_events(events, ROUNDS)
    assert c['kind'] == 'melee_only' and c['excluded'] and c['melee_kills'] == 2


def test_any_gun_makes_standard():
    events = [ev('player_death', 'knife'), ev('player_death', 'knife'), ev('weapon_fire', 'weapon_glock')]
    c = classify_events(events, ROUNDS)
    assert c['kind'] == 'standard' and not c['excluded'] and c['firearm_examples'] == ['weapon_glock']


def test_knife_round_before_normal_match_does_not_exclude():
    # Unscored knife round is outside live rounds; the official rounds use guns.
    events = [ev('player_death', 'knife', live=False, rid='r000'), ev('player_death', 'ak47')]
    assert classify_events(events, ROUNDS)['kind'] == 'standard'


def test_guns_only_in_warmup_ignored_without_live_rounds():
    events = [ev('weapon_fire', 'weapon_ak47', live=False, rid='r000'), ev('player_death', 'knife', live=False, rid='r001')]
    c = classify_events(events, ROUNDS)
    assert c['scope'] == 'non_warmup' and c['kind'] == 'melee_only'


def test_no_attacks_is_unknown_not_excluded():
    c = classify_events([ev('weapon_fire', 'weapon_flashbang')], ROUNDS)
    assert c['kind'] == 'unknown' and not c['excluded']


def test_old_result_without_facts_not_excluded():
    assert not classification_of({'modules': {}})['excluded']


def melee_result(jid):
    r = fixture_result(jid)
    r['match_classification'] = classify_events([ev('player_death', 'knife')], ROUNDS)
    return r


def test_archive_refuses_melee_only(tmp_path, monkeypatch):
    monkeypatch.setattr(profiles, 'DATA', tmp_path)
    monkeypatch.setattr(profiles, 'load_result', melee_result)
    app = FastAPI(); app.include_router(profiles.router); client = TestClient(app)
    pid = client.post('/api/profiles', json={'name': 'x'}).json()['id']
    response = client.post(f'/api/profiles/{pid}/entries', json={'job_id': 'a', 'player_ids': ['111']})
    assert response.status_code == 422 and '拼刀局' in response.json()['detail']
    assert not client.get('/api/profiles/' + pid).json()['entries']


def test_aggregate_skips_melee_only(monkeypatch):
    from backend import main
    monkeypatch.setattr(main, 'result_of', lambda jid: melee_result('m') if jid == 'm' else fixture_result('n'))
    client = TestClient(main.app)
    data = client.post('/api/aggregate', json={'job_ids': ['m', 'n']}).json()
    assert data['distinct_demos'] == 1
    assert [x['job_id'] for x in data['excluded_jobs']] == ['m']

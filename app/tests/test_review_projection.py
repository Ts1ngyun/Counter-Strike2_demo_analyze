from backend.routers import review


def test_match_and_player_projections_keep_stats_scopes_and_unknowns(monkeypatch):
    def row(value, **scope):
        return {'metric_id': 'kills', 'value': value, 'unit': 'count',
                'scope': {'player_id': '7', **scope}, 'evidence_refs': ['large detail']}

    rows = [row(None), row(3, team=3), row(2, weapon='ak47'), row(1, round_id='r002')]
    result = {'demo': {}, 'rounds': [], 'players': [], 'modules': {
        'basic_stats': {'metrics': rows, 'status': 'partial', 'evidence': ['clip']}}}
    monkeypatch.setattr(review, 'load_result', lambda jid: result)
    module = review.review('job')['modules']['basic_stats']
    assert [m['value'] for m in module['metrics']] == [None, 3]
    assert module['evidence_count'] == 1 and 'evidence_refs' not in module['metrics'][0]
    assert [m['value'] for m in review.player_metrics('job', 'basic_stats', '7', 'CT')] == [3]
    assert review.player_metrics('job', 'basic_stats', '7', 'T') == []

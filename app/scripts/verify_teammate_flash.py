"""Independent recount of teammate flashes straight from the .dem. Reads no project code or fact tables."""
import json, sys, collections, math
sys.stdout.reconfigure(encoding='utf-8')
from demoparser2 import DemoParser
import pandas as pd
dem, result_path = sys.argv[1:3]
r = json.load(open(result_path, encoding='utf-8'))
p = DemoParser(dem)
raw = p.parse_event('player_blind', player=['team_num'], other=['total_rounds_played', 'is_warmup_period'])
print('raw rows', len(raw), 'cols', list(raw.columns))
print('null counts', raw.isna().sum().to_dict())
dets = p.parse_event('flashbang_detonate', player=['team_num'])
print('detonations', len(dets), list(dets.columns))
# Team truth from per-tick state, not from the event's own columns.
ticks = sorted(set(int(t) for t in raw['tick']))
state = p.parse_ticks(['team_num'], ticks=ticks)
state['steamid'] = state['steamid'].astype(str)
team_at = {(int(a), b): int(c) for a, b, c in zip(state['tick'], state['steamid'], state['team_num'])}
rounds = [x for x in r['rounds'] if x.get('complete')]
print('complete rounds', len(rounds), 'phases', dict(collections.Counter(x['phase'] for x in r['rounds'])))
def round_of(t):
    for x in rounds:
        if x['live_tick'] <= t <= x['end_tick']:
            return x['round_id']
    return None
det_ids = collections.defaultdict(list)
for _, d in dets.iterrows():
    det_ids[int(d['tick'])].append(d)
rows = []
for i, e in raw.iterrows():
    t = int(e['tick']); att = str(e['attacker_steamid']); vic = str(e['user_steamid'])
    ta = team_at.get((t, att)); tv = team_at.get((t, vic))
    rows.append(dict(i=i, tick=t, att=att, vic=vic, att_name=e['attacker_name'], vic_name=e['user_name'], dur=e['blind_duration'], ent=e['entityid'],
                     ta=ta, tv=tv, ev_ta=e.get('attacker_team_num'), ev_tv=e.get('user_team_num'), round=round_of(t)))
df = pd.DataFrame(rows)
print('outside complete live rounds', int(df['round'].isna().sum()))
live = df[df['round'].notna()].copy()
print('live rows', len(live), 'event-vs-state team mismatches', int(((live.ta != live.ev_ta) | (live.tv != live.ev_tv)).sum()))
live['rel'] = ['self' if a == v else ('teammate' if x == y else 'enemy') for a, v, x, y in zip(live.att, live.vic, live.ta, live.tv)]
print('relations', live['rel'].value_counts().to_dict())
print('zero/neg durations', int((live.dur <= 0).sum()), 'nan', int(live.dur.isna().sum()))
print('duplicates on (round,ent,att,vic):', int(live.duplicated(['round', 'ent', 'att', 'vic']).sum()), ' on (tick,att,vic):', int(live.duplicated(['tick', 'att', 'vic']).sum()))
mates = live[(live.rel == 'teammate') & (live.dur > 0)]
print('teammate rows', len(mates), 'distinct effects', len(mates.drop_duplicates(['round', 'ent', 'att', 'vic'])))
fx = mates.drop_duplicates(['round', 'ent', 'att', 'vic'])
def summary(g):
    return dict(effects=len(g), mates=g.vic.nunique(), seconds=round(float(g.dur.sum()), 3), incidents=g.drop_duplicates(['round', 'ent']).shape[0])
mine = {(a, None): summary(g) for a, g in fx.groupby('att')}
mine.update({(a, int(t)): summary(g) for (a, t), g in fx.groupby(['att', 'ta'])})
m = r['modules']['fun_stats']
print('module status', m['status'], 'version', r.get('modules', {}).get('fun_stats', {}).get('module_version'), 'native records', m['details']['native_blind_records'], 'zero', m['details']['zero_duration_records'],
      'unattrib', len(m['details']['unattributable_blind_events']), 'ambig', len(m['details']['ambiguous_blind_events']), 'unpaired', len(m['details']['unpaired_blind_events']), 'conflicts', len(m['details']['team_conflicts']))
print('live rows vs module records:', len(live), m['details']['native_blind_records'], ' module evidence', len(m['evidence']))
names = dict(zip(df.att, df.att_name))
got = collections.defaultdict(dict)
for x in m['metrics']:
    s = x['scope']; got[(s['player_id'], s.get('team'))][x['metric_id']] = (x['value'], x['unknown_count'], x['quality'])
keymap = dict(effects='teammate_flash_effects', mates='teammates_flashed', seconds='teammate_blind_seconds', incidents='teammate_flash_incidents')
bad = 0; checked = 0
for key in sorted(set(mine) | set(got), key=str):
    want = mine.get(key, dict(effects=0, mates=0, seconds=0.0, incidents=0))
    have = got.get(key)
    if have is None:
        print('MISSING in module', key, want); bad += 1; continue
    for k, mid in keymap.items():
        checked += 1
        v = have.get(mid, (None,))[0]
        if v is None or abs(float(v) - float(want[k])) > 1e-3:
            print('DIFF', names.get(key[0], key[0]), key, k, 'mine', want[k], 'module', have.get(mid)); bad += 1
print('metric comparisons', checked, 'mismatches', bad, 'players', len({k[0] for k in got}))
print('players by side with data:', sorted((names.get(k[0], k[0]), k[1], v['effects'], v['mates'], v['seconds'], v['incidents']) for k, v in mine.items() if k[1] is not None))
ev = {(x['round_id'], x['tick'], x['player_id'], x['values']['target_id']): x for x in m['evidence']}
fxk = {(a, int(b), c, d) for a, b, c, d in zip(fx['round'], fx.tick, fx.att, fx.vic)}
print('evidence not in recount', len(set(ev) - fxk), 'recount not in evidence', len(fxk - set(ev)))
pt = collections.Counter(); sec = collections.Counter()
for _, x in fx.iterrows():
    pt[(x.att, x.vic)] += 1; sec[(x.att, x.vic)] += float(x.dur)
pbad = 0
for row in m['details']['per_teammate']:
    k = (row['player_id'], row['teammate_id'])
    if row['effects'] != pt[k] or abs(row['seconds'] - sec[k]) > 1e-3:
        pbad += 1; print('PER_TEAMMATE DIFF', row, pt[k], sec[k])
print('per_teammate rows', len(m['details']['per_teammate']), 'expected', len(pt), 'bad', pbad)
sf = live[live.rel == 'self']
print('self flashes in live', len(sf), ' in evidence', sum(1 for x in m['evidence'] if x['player_id'] == x['values']['target_id']))
print('sample self', sf[['round', 'tick', 'att_name', 'dur']].head(3).to_dict('records'))

"""Auditable spatial snapshots: exact event-tick observations, never nearest joins."""
import json
import math
from collections import Counter
from pathlib import Path
import duckdb
import pandas as pd
from ..core.common import DATA, fingerprint, official_round_numbers, read_json

VERSION = 1
MAX_POINTS = 100000
LAYERS = {'weapon_fire': 'fire', 'player_death': 'death', 'grenade_thrown': 'throw',
          'flashbang_detonate': 'detonation', 'hegrenade_detonate': 'detonation',
          'smokegrenade_detonate': 'detonation', 'molotov_detonate': 'detonation',
          'inferno_startburn': 'detonation', 'decoy_detonate': 'detonation'}
LIMITATIONS = ['射击、死亡和投掷位置取事件同 tick 的玩家状态（tick 末观测），不是枪口/子 tick 位置。',
               '投掷点与爆开点分别展示，不推测弹道，不按距离配对；未采集的爆开类型需要重新解析。',
               'inferno_startburn 是燃烧起点记录，不代表投掷物撞击点或完整燃烧覆盖区域。',
               '仅完整正式回合的 live 时间；每百回合分母是所选玩家的已确认参战回合，楼层筛选不改变分母。']

def finite(value):
    return isinstance(value, (int, float)) and math.isfinite(value)

def project(x, y, bounds):
    """World X right, Y up -> normalized image coordinates, Y down."""
    return ((x-bounds['xMin'])/(bounds['xMax']-bounds['xMin']),
            (bounds['yMax']-y)/(bounds['yMax']-bounds['yMin']))

def build_snapshot(result, player_id):
    header = result.get('demo', {}).get('header', {})
    digest = result.get('demo', {}).get('demo_hash', '')
    snapshot = {'version': VERSION, 'status': 'needs_refresh', 'map_name': header.get('map_name'),
                'patch_version': header.get('patch_version'), 'demo_hash': digest,
                'player_id': str(player_id), 'rounds': [], 'points': [], 'limitations': LIMITATIONS}
    try:
        root = Path(result.get('facts_path', '')).resolve()
        if not root.is_relative_to((DATA/'facts').resolve()):
            snapshot['reason'] = '事实路径不可用'; return snapshot
        event_paths = sorted((root/'events').glob('*.parquet'))
        state_paths = sorted((root/'player_states').glob('*.parquet'))
        if not event_paths or not state_paths:
            snapshot['reason'] = '事实缓存已清理，请重新分析并刷新存档'; return snapshot
        meta = read_json(root/'demos.json') if (root/'demos.json').exists() else {}
        extraction = read_json(root/'complete.json') if (root/'complete.json').exists() else {}
        # Unknown versions stay demo-scoped: absence is not proof of compatibility.
        identity = [VERSION, snapshot['map_name'], snapshot['patch_version'], meta.get('normalization_version'), meta.get('parser'), extraction.get('adapter_code')]
        if not snapshot['patch_version'] or not meta.get('normalization_version') or not extraction.get('adapter_code'):
            identity.append(digest)
        snapshot['group'] = fingerprint(identity)[:24]
        snapshot['identity'] = identity
        snapshot['event_inventory'] = meta.get('event_inventory', {})
        rounds = [r for r in result.get('rounds', []) if r.get('complete') is True and r.get('live_tick') is not None and r.get('end_tick') is not None]
        if not rounds:
            snapshot.update(status='ready', missing_positions={}, eligible_events=0); return snapshot
        with duckdb.connect(':memory:') as con:
            con.execute("SET memory_limit='256MB'"); con.execute('SET threads=2')
            con.read_parquet([str(p) for p in event_paths], union_by_name=True).create_view('events')
            con.read_parquet([str(p) for p in state_paths], union_by_name=True).create_view('states')
            cols = {x[0] for x in con.execute('DESCRIBE events').fetchall()}
            scols = {x[0] for x in con.execute('DESCRIBE states').fetchall()}
            if not {'tick','player_id','X','Y','Z','team_num','is_alive'}.issubset(scols) or not {'tick','round_id','event_name','user_steamid'}.issubset(cols):
                snapshot['reason']='旧事实缺少位置关联字段，请重新解析'; return snapshot
            frame = pd.DataFrame([{'rid':r['round_id'], 'live':int(r['live_tick']), 'finish':int(r['end_tick'])} for r in rounds])
            con.register('round_limits', frame)
            membership = con.execute(f'''SELECT DISTINCT r.rid, s.team_num FROM round_limits r JOIN states s
                ON s.tick=r.live WHERE s.player_id=? AND s.team_num IN (2,3) AND s.is_alive=true''', [str(player_id)]).fetchall()
            snapshot['rounds'] = [{'round_id':rid, 'team':int(team)} for rid,team in sorted(membership, key=lambda row: next((i for i,r in enumerate(rounds) if r['round_id']==row[0]), 10**6))]
            optional = lambda name: f'e."{name}"' if name in cols else 'NULL'
            detonation = "e.event_name IN ('flashbang_detonate','hegrenade_detonate','smokegrenade_detonate','molotov_detonate','inferno_startburn','decoy_detonate')"
            xyz = ','.join(f'CASE WHEN {detonation} THEN {optional(c.lower())} ELSE s."{c}" END AS "{c}"' for c in ('X','Y','Z'))
            rows = con.execute(f'''SELECT e.event_name,e.tick,e.round_id,{xyz},s.team_num,
                {optional('weapon')} AS weapon,{optional('event_id')} AS event_id
                FROM events e JOIN round_limits r ON e.round_id=r.rid AND e.tick BETWEEN r.live AND r.finish
                LEFT JOIN states s ON s.tick=e.tick AND s.player_id=e.user_steamid
                WHERE e.user_steamid=? AND e.event_name IN ({','.join('?' for _ in LAYERS)})
                ORDER BY e.tick,e.event_name LIMIT {MAX_POINTS+1}''', [str(player_id), *LAYERS]).fetchall()
        if len(rows)>MAX_POINTS:
            snapshot['reason']='事件超过单场 100000 条保护上限，未保存不完整空间数据'; return snapshot
        missing = Counter(); points = []
        for name,tick,rid,x,y,z,team,weapon,eid in rows:
            if not all(finite(v) for v in (x,y,z)):
                missing[LAYERS[name]] += 1; continue
            # Store all valid records, including those outside radar bounds, for honest counts.
            points.append([LAYERS[name],int(tick),rid,float(x),float(y),float(z),int(team) if team in (2,3) else None,weapon or name,eid])
        snapshot.update(status='ready', points=points, missing_positions=dict(missing), eligible_events=len(rows))
    except (duckdb.Error, OSError, ValueError, KeyError) as exc:
        snapshot['reason'] = '事实不可用或字段不兼容，请重新解析并刷新存档'
    return snapshot

def map_source(snapshot, job_id, report_rounds):
    """Number saved events by the scoreboard in the original report, including old archives."""
    rows = report_rounds or []
    numbers = official_round_numbers(rows)
    names = next((r['team_names'] for r in rows if r.get('complete') and r.get('team_names')), {})
    teams = sorted({str(value) for value in names.values() if value})
    return {'snapshot': snapshot, 'job_id': job_id, 'teams': teams if len(teams) == 2 else [],
            'round_numbers': numbers}


def aggregate(sources, *, layer='fire', side='', round_id='', official_round=None, source_job='', z_min=None, z_max=None,
              bounds=None, bins=40, normalize=False, offset=0, limit=150):
    """Aggregate every matching point; only the inspection list is paginated."""
    ready = [s for s in sources if s['snapshot'].get('status')=='ready']
    if not ready:
        return {'status':'needs_refresh','reason':next((s['snapshot'].get('reason') for s in sources if s['snapshot'].get('reason')),
                '没有可用空间快照，请重新分析并刷新旧存档'), 'sources':len(sources)}
    if len({s['snapshot'].get('group') for s in ready}) != 1:
        raise ValueError('只能合并同一地图和已确认兼容版本的数据')
    all_points=[]; rounds=0; missing=0
    known_rounds = Counter()
    unnumbered = []
    for source in ready:
        snap=source['snapshot']
        numbers = source.get('round_numbers', {})
        membership = snap.get('rounds', [])
        for rid in dict.fromkeys(r['round_id'] for r in membership):
            if rid in numbers:
                known_rounds[numbers[rid]] += 1
            else:
                unnumbered.append({'round_id': rid, 'job_id': source.get('job_id'), 'demo_hash': snap.get('demo_hash')})
        if source_job and source.get('job_id') != source_job:
            continue
        eligible = [r for r in membership if (not round_id or r['round_id'] == round_id)
                    and (official_round is None or numbers.get(r['round_id']) == official_round)
                    and (not side or r['team'] == int(side))]
        rounds += len(eligible)
        allowed={r['round_id'] for r in eligible}
        missing += sum(snap.get('missing_positions',{}).get(k,0) for k in (('throw','detonation') if layer=='utility' else (layer,)))
        for p in snap.get('points',[]):
            if (p[0] not in ('throw','detonation') if layer=='utility' else p[0]!=layer) or p[2] not in allowed or (side and p[6]!=int(side)): continue
            if z_min is not None and p[5]<z_min: continue
            if z_max is not None and p[5]>=z_max: continue
            all_points.append((p,source))
    if bounds is None:
        xs=[p[3] for p,_ in all_points]; ys=[p[4] for p,_ in all_points]
        size=max(max(xs)-min(xs) if xs else 0,max(ys)-min(ys) if ys else 0,100)+200
        cx=(max(xs)+min(xs))/2 if xs else 0;cy=(max(ys)+min(ys))/2 if ys else 0
        bounds={'xMin':cx-size/2,'xMax':cx+size/2,'yMin':cy-size/2,'yMax':cy+size/2}
    counts=Counter(); clipped=0
    for p,_ in all_points:
        u,v=project(p[3],p[4],bounds)
        if not (0<=u<=1 and 0<=v<=1): clipped+=1;continue
        counts[(min(bins-1,int(u*bins)),min(bins-1,int(v*bins)))]+=1
    factor=100/rounds if normalize and rounds else 1
    events=[{'layer':p[0],'tick':p[1],'round_id':p[2],'x':p[3],'y':p[4],'z':p[5],'team':p[6],'weapon':p[7],
             'event_id':p[8],'job_id':s.get('job_id'),'player_id':s['snapshot']['player_id'],
             'official_round': s.get('round_numbers', {}).get(p[2]), 'demo_hash': s['snapshot'].get('demo_hash'),
             'teams': s.get('teams', [])} for p,s in all_points[offset:offset+limit]]
    first=ready[0]['snapshot']
    return {'status':'ready','map_name':first.get('map_name'),'group':first.get('group'),'patch_version':first.get('patch_version'),
            'bounds':bounds,'bins':bins,'cells':[{'x':x,'y':y,'count':n,'value':n*factor if rounds or not normalize else None} for (x,y),n in sorted(counts.items())],
            'total':len(all_points),'clipped':clipped,'round_count':rounds,'normalized':normalize,'unit':'每百参战回合' if normalize else '事件数',
            'events':events,'offset':offset,'limit':limit,'has_more':offset+limit<len(all_points),
            'missing_positions_unfiltered':missing,'unavailable_sources':len(sources)-len(ready),'source_count':len(ready),
            'numbered_rounds':[{'number':number,'sources':count} for number,count in sorted(known_rounds.items())],
            'unnumbered_rounds':unnumbered,
            'rounds':sorted({r['round_id'] for s in ready for r in s['snapshot'].get('rounds',[])}),
            'inventories':[s['snapshot'].get('event_inventory',{}) for s in ready],'limitations':LIMITATIONS}

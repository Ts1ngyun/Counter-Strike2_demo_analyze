"""Personal map views for one job or compatible archived demos."""
import json
import math
from fastapi import APIRouter, HTTPException, Query
from ..services.results import load_result
from ..services.spatial import aggregate, build_snapshot, map_source
from .profiles import connect, require_profile
from .replay import _result

router=APIRouter(prefix='/api', tags=['map analysis'])

def filters(layer,side,round_id,z_min,z_max,bins,normalize,offset,limit,x_min,x_max,y_min,y_max):
    if any(v is not None and not math.isfinite(v) for v in (z_min,z_max,x_min,x_max,y_min,y_max)):
        raise HTTPException(422,'坐标必须为有限数值')
    if layer not in ('fire','death','throw','detonation','utility') or side not in ('','2','3'):
        raise HTTPException(422,'图层或阵营无效')
    if z_min is not None and z_max is not None and z_min>=z_max:
        raise HTTPException(422,'Z 下限必须小于上限')
    values=(x_min,x_max,y_min,y_max); bounds=None
    if any(x is not None for x in values):
        if any(x is None for x in values) or x_min>=x_max or y_min>=y_max:
            raise HTTPException(422,'必须提供有效的四边坐标')
        bounds=dict(zip(('xMin','xMax','yMin','yMax'),values))
    return dict(layer=layer,side=side,round_id=round_id,z_min=z_min,z_max=z_max,bins=bins,
                normalize=normalize,offset=offset,limit=limit,bounds=bounds)

def response(sources,kwargs):
    try: return aggregate(sources,**kwargs)
    except ValueError as exc: raise HTTPException(422,str(exc))

@router.get('/jobs/{jid}/spatial')
def job_spatial(jid:str,player_id:str='',layer:str='fire',side:str='',round_id:str='',
                z_min:float|None=None,z_max:float|None=None,bins:int=Query(40,ge=8,le=256),
                normalize:bool=False,offset:int=Query(0,ge=0,le=1000000),limit:int=Query(150,ge=1,le=300),
                x_min:float|None=None,x_max:float|None=None,y_min:float|None=None,y_max:float|None=None):
    result,_=_result(jid)
    players=result.get('players',[])
    player_id=player_id or (str(players[0]['player_id']) if players else '')
    if player_id not in {str(p['player_id']) for p in players}: raise HTTPException(422,'玩家不在此 Demo 中')
    kwargs=filters(layer,side,round_id,z_min,z_max,bins,normalize,offset,limit,x_min,x_max,y_min,y_max)
    snap=build_snapshot(result,player_id)
    out=response([map_source(snap, jid, result.get('rounds'))],kwargs)
    out['players']=[{'player_id':str(p['player_id']),'name':p.get('name',p['player_id'])} for p in players]
    return out

@router.get('/profiles/{profile_id}/spatial')
def profile_spatial(profile_id:str,player_id:str='',group:str='',layer:str='fire',side:str='',round_id:str='',
                    official_round:int|None=Query(None,ge=1),source_job:str='',
                    z_min:float|None=None,z_max:float|None=None,bins:int=Query(40,ge=8,le=256),
                    normalize:bool=False,offset:int=Query(0,ge=0,le=1000000),limit:int=Query(150,ge=1,le=300),
                    x_min:float|None=None,x_max:float|None=None,y_min:float|None=None,y_max:float|None=None):
    kwargs=filters(layer,side,round_id,z_min,z_max,bins,normalize,offset,limit,x_min,x_max,y_min,y_max)
    if official_round is not None and round_id:
        raise HTTPException(422,'正式回合号与内部编号不能同时筛选')
    kwargs.update(official_round=official_round, source_job=source_job)
    with connect() as con:
        require_profile(con,profile_id)
        rows=sorted(con.execute('SELECT snapshot,job_id,player_id,saved FROM entries WHERE profile_id=? AND hidden=0',(profile_id,)).fetchall(), key=lambda r: r['saved'], reverse=True)
    if not rows and not player_id and not group:
        return {'status':'empty','reason':'此个人存档尚无可见玩家条目。请先从已完成的 Demo 保存所选玩家。',
                'players':[],'groups':[],'legacy_sources':0,'player_id':''}
    players={};groups={};sources=[];legacy=0
    for row in rows:
        snap=json.loads(row['snapshot']); pid=row['player_id']
        players[pid]={'player_id':pid,'name':snap.get('player',{}).get('name',pid)}
    player_id=player_id or next(iter(players),'')
    if player_id and player_id not in players:
        raise HTTPException(422,'所选玩家不在此存档中')
    for row in rows:
        if row['player_id']!=player_id: continue
        archive = json.loads(row['snapshot'])
        snap = archive.get('spatial')
        if not snap or snap.get('status')!='ready': legacy+=1;continue
        key=snap.get('group')
        if not key: legacy+=1;continue
        g=groups.setdefault(key,{'group':key,'map_name':snap.get('map_name'),'patch_version':snap.get('patch_version'),'demos':0})
        g['demos']+=1
        sources.append(map_source(snap, archive.get('source_job_id') or row['job_id'], archive.get('rounds')))
    group=group or next(iter(groups),'')
    if group and group not in groups: raise HTTPException(422,'地图/版本分组不属于此玩家')
    out=response([s for s in sources if s['snapshot'].get('group')==group],kwargs)
    out.update(groups=list(groups.values()),players=list(players.values()),legacy_sources=legacy,player_id=player_id)
    return out

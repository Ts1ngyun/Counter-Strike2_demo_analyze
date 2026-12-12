from collections import Counter,defaultdict
import json,math
import pandas as pd
from ...core.common import metric,ratio,check_cancel,clean
from .lab_relative import relative_ratings
from .rating_projection import project
from .experimental import preplant_swing
from .highlights import round_highlights
from .kast import round_method

MID='basic_stats'
def enemy(e):
    return bool(e.get('attacker_steamid') and e.get('user_steamid') and e['attacker_steamid']!=e['user_steamid'] and e.get('attacker_team_num') in (2,3) and e.get('user_team_num') in (2,3) and e['attacker_team_num']!=e['user_team_num'])

def capped_damage(e,pre_health,same_tick_count):
    raw=e.get('dmg_health');post=e.get('health')
    if raw is None:return None
    if same_tick_count!=1 or pre_health is None or post is None:return None
    if not (0<=post<=pre_health<=100):return None
    lost=pre_health-post
    # On real demos health can drop exactly one point more than dmg_health reports.
    return lost if 0<=lost-min(raw,pre_health)<=1 else None

def prior_health(ctx, hurts):
    ticks = {int(e['tick']) - 1 for e in hurts if enemy(e)}
    if not ticks:
        return {}
    rows = ctx.query('player_states', start=min(ticks), end=max(ticks), ticks=sorted(ticks))
    required = ['tick', 'player_id', 'is_alive', 'health']
    if not set(required).issubset(rows.columns):
        return {}
    unique = rows[required].drop_duplicates(['tick', 'player_id'], keep=False)
    valid = unique[unique.is_alive.eq(True) & unique.health.between(0, 100)]
    return {(row.tick, row.player_id): row.health for row in valid.itertuples()}


def round_values(counts):
    values = dict(counts)
    for field in ('survived', 'kast', 'raw_damage', 'grenade_damage_raw'):
        if counts[field + '_unknown']:
            values[field] = None
    if counts['effective_unknown']:
        values['effective_damage'] = None
    if not counts['swing_rounds']:
        values['swing_points'] = None
    return values


def analyze(ctx,p,cancel,progress):
    all_metrics=[];evidence=[];stats=defaultdict(Counter);weapons=defaultdict(Counter);sides=defaultdict(Counter);multis=defaultdict(Counter)
    participants=set();eligible_rounds=0;excluded=Counter();round_counters=[]
    highlights={'schema_version':1,'duels':[],'multi_kills':[],'clutches':[],'clutch_rounds':[]}
    rounds = ctx.rounds()
    for r in rounds:
        check_cancel(cancel)
        if not r['complete']:excluded[r['phase']]+=1;continue
        rid=r['round_id'];eligible_rounds+=1
        ev=ctx.query('events',round_id=rid).drop_duplicates('event_id')
        live=ev[ev.in_live_round.fillna(False)].to_dict('records')
        # Kills, deaths and damage after round_end count like the in-game scoreboard.
        post=[clean(e) for e in ev[~ev.in_live_round.fillna(False) & (ev.tick>int(r['end_tick']))].to_dict('records') if e['event_name'] in ('player_death','player_hurt')]
        states=ctx.query('player_states',start=int(r['live_tick']),end=int(r['live_tick']))
        endstates=ctx.query('player_states',start=int(r['end_tick']),end=int(r['end_tick']))
        membership={x['player_id']:x for x in states.to_dict('records') if x.get('team_num') in (2,3) and pd.notna(x.get('is_alive')) and x.get('is_alive') and x['player_id'] not in ('0','None')}
        highlight=round_highlights(r,membership,[clean(e) for e in live],clean(endstates.to_dict('records')),post_deaths=[e for e in post if e['event_name']=='player_death'])
        for key in ('duels','multi_kills','clutches'):highlights[key].extend(highlight[key])
        highlights['clutch_rounds'].append({'round_id':rid,'known':highlight['clutch_unknown_reason'] is None,'reason':highlight['clutch_unknown_reason']})
        deaths=[clean(e) for e in live if e['event_name']=='player_death']+[e for e in post if e['event_name']=='player_death'];kills=[e for e in deaths if enemy(e)]
        hurts=[clean(e) for e in live if e['event_name']=='player_hurt']+[e for e in post if e['event_name']=='player_hurt'];hurt_counts=Counter((e['user_steamid'],e['tick']) for e in hurts)
        per=defaultdict(Counter);round_refs=defaultdict(list)
        swing,swing_evidence,swing_error=preplant_swing(membership,[clean(e) for e in live],rid)
        evidence.extend(swing_evidence)
        if swing_error:excluded['swing_'+swing_error]+=1
        for pid in membership:
            per[pid]['swing_rounds']=int(swing is not None)
            per[pid]['swing_points']=swing.get(pid,0) if swing is not None else 0
        death_tick={e['user_steamid']:e['tick'] for e in deaths}
        live_kills=[e for e in kills if e.get('in_live_round')];first_tick=min((e['tick'] for e in live_kills),default=None);opening=[e for e in live_kills if e['tick']==first_tick]
        for e in deaths:
            victim=e.get('user_steamid');att=e.get('attacker_steamid')
            if victim in membership:per[victim]['deaths']+=1;round_refs[victim].append(e['event_id'])
            if not enemy(e):excluded['self_or_team_or_unknown_death']+=1;continue
            if att not in membership or victim not in membership:excluded['missing_participant']+=1;continue
            per[att]['kills']+=1;per[att]['hs_kills']+=int(e.get('headshot') is True);round_refs[att].append(e['event_id'])
            weapons[(att,e.get('weapon'))]['kills']+=1;weapons[(att,e.get('weapon'))]['hs_kills']+=int(e.get('headshot') is True)
            assister=e.get('assister_steamid')
            if assister in membership and assister not in (att,victim) and membership[assister]['team_num']==membership[att]['team_num']:
                per[assister]['assists']+=1;per[assister]['flash_assists']+=int(e.get('assistedflash') is True)
            if len(opening)==1 and e['event_id']==opening[0]['event_id']:per[att]['opening_kills']+=1;per[victim]['opening_deaths']+=1
            for trade in kills:
                delta=(trade['tick']-e['tick'])*ctx.meta['tick_seconds']
                if 0<delta<=p['trade_seconds'] and trade['user_steamid']==att and trade['attacker_steamid'] in membership and trade['attacker_steamid']!=victim and trade['attacker_team_num']==e['user_team_num']:
                    per[victim]['traded']=1
        previous_health = prior_health(ctx, hurts)
        for e in hurts:
            if not enemy(e):excluded['non_enemy_hurt']+=1;continue
            att=e.get('attacker_steamid');victim=e.get('user_steamid')
            if att not in membership or victim not in membership:continue
            pre = previous_health.get((int(e['tick']) - 1, victim))
            dmg=capped_damage(e,pre,hurt_counts[(victim,e['tick'])]);raw=e.get('dmg_health')
            per[att]['raw_damage_unknown'] += int(raw is None)
            per[att]['raw_damage']+=raw or 0;per[att]['hurt_events']+=1;per[att]['head_hurt_events']+=int(e.get('hitgroup')=='head')
            per[att]['effective_known']+=int(dmg is not None);per[att]['effective_unknown']+=int(dmg is None);per[att]['effective_damage']+=dmg or 0
            if e.get('weapon') in ('hegrenade','inferno','molotov','incgrenade'):
                per[att]['grenade_damage_raw']+=raw or 0
                per[att]['grenade_damage_raw_unknown']+=int(raw is None)
            weapons[(att,e.get('weapon'))]['hurt_events']+=1
            weapons[(att,e.get('weapon'))]['raw_damage_unknown']+=int(raw is None)
            weapons[(att,e.get('weapon'))]['raw_damage']+=raw or 0
            evidence.append({'evidence_id':e['event_id'],'round_id':rid,'player_id':att,'target_id':victim,'tick':e['tick'],'weapon':e.get('weapon'),'kind':'damage','values':{'raw_damage':raw,'previous_tick_health':pre,'event_payload_health_after':e.get('health'),'attached_event_health':e.get('user_health'),'effective_damage':dmg},'reason':'相邻 tick 生命差与事件伤害一致（允许生命多扣 1 点），且该受害者本 tick 唯一受伤事件' if dmg is not None else '不能可靠封顶；保留原始伤害并使精确 ADR unavailable','raw_field_paths':['player_hurt.dmg_health','player_hurt.health','health'],'event_index':e['event_index'],'sample_semantics':'previous tick end versus event payload post-damage; entity attachment not used as pre-health'})
        for e in live:
            if e['event_name']=='weapon_fire' and e.get('user_steamid') in membership:per[e['user_steamid']]['fire_events']+=1
        for pid,state in membership.items():
            participants.add(pid);s=per[pid];s['participated_rounds']=1
            last = endstates[endstates.player_id == pid] if 'player_id' in endstates else endstates
            alive = last.iloc[0].get('is_alive') if len(last) == 1 else None
            survival = False if pid in death_tick else (None if pd.isna(alive) else bool(alive))
            kast = True if s['kills'] or s['assists'] or s['traded'] else survival
            for field, value in [('survived', survival), ('kast', kast)]:
                s[field] = int(value is True)
                s[field + '_unknown'] = int(value is None)
            s['opening_unknown']=int(len(opening)>1)
            s['multi_kill_rounds']=int(s['kills']>=2)
            for count in (2,3,4):s[f'multikill_{count}k']=int(s['kills']==count)
            s['multikill_5k_plus']=int(s['kills']>=5)
            round_counters.append((rid,pid,int(state['team_num']),Counter(s)))
            stats[pid].update(s);sides[(pid,int(state['team_num']))].update(s);multis[pid][str(s['kills'])]+=1
            evidence.append({'evidence_id':f'{rid}:{pid}','round_id':rid,'player_id':pid,'tick':int(r['live_tick']),'end_tick':int(r['end_tick']),'team':int(state['team_num']),'kind':'round_stats','values':round_values(s),'event_refs':round_refs[pid],'reason':round_method(p['trade_seconds']),'raw_field_paths':['round_start','round_freeze_end','round_end','player_death','player_hurt','is_alive','team_num']})
    def emit(pid,s,scope):
        scope={'player_id':pid,**scope};rr=s['participated_rounds'];refs=[f"{x['round_id']}:{pid}" for x in evidence if x.get('kind')=='round_stats' and x['player_id']==pid and ('team' not in scope or x['team']==scope['team']) and ('round_id' not in scope or x['round_id']==scope['round_id'])]
        for k in ['kills','deaths','assists','flash_assists','hs_kills','participated_rounds','opening_kills','opening_deaths']:
            all_metrics.append(metric(MID,k,s[k],scope,unit='count',evidence=refs,eligible=rr))
        grenade_unknown = s['grenade_damage_raw_unknown']
        all_metrics.append(metric(MID, 'grenade_damage_raw', None if grenade_unknown else s['grenade_damage_raw'],
            scope, unit='hp', evidence=refs, eligible=s['hurt_events'], unknown=grenade_unknown,
            sample_unit='hurt_event', quality='unknown' if grenade_unknown else 'derived'))
        for key in ('multikill_2k','multikill_3k','multikill_4k','multikill_5k_plus'):
            all_metrics.append(metric(MID,key,s[key],scope,evidence=refs,eligible=rr))
        all_metrics.append(metric(MID,'multi_kill_rate',ratio(s['multi_kill_rounds'],rr),scope,'ratio',n=s['multi_kill_rounds'],d=rr,evidence=refs))
        swing_refs=[e['evidence_id'] for e in evidence if e.get('kind')=='round_swing' and e['player_id']==pid
                    and ('round_id' not in scope or e['round_id']==scope['round_id'])
                    and any(ref==f"{e['round_id']}:{pid}" for ref in refs)]
        all_metrics.append(metric(MID,'round_swing',ratio(s['swing_points'],s['swing_rounds']),scope,'pp/round',
            n=s['swing_points'],d=s['swing_rounds'],eligible=rr,evaluated_count=s['swing_rounds'],unknown=rr-s['swing_rounds'],
            quality='estimated' if s['swing_rounds'] else 'unknown',evidence=refs+swing_refs,
            method='preplant-fair-duel-v1: mean signed elimination-probability change in percentage points',
            limitations=['仅下包前；每次对枪胜率设为 50%，不考虑地图、装备、时间、伤害或助攻；非真实回合胜率，非 HLTV。',
                        '开局非完整 5v5、同 tick 多次死亡或状态冲突的回合不计；分母为可计算的参与回合。']))
        all_metrics.append(metric(MID,'opening_difference',s['opening_kills']-s['opening_deaths'],scope,eligible=rr,unknown=s['opening_unknown'],evidence=refs))
        for mid,num,den,unit in [('kd',s['kills'],s['deaths'],'kills/death'),('kpr',s['kills'],rr,'per_round'),('dpr',s['deaths'],rr,'per_round'),('hs_kill_pct',s['hs_kills'],s['kills'],'ratio'),('survival_rate',s['survived'],rr,'ratio'),('kast_local',s['kast'],rr,'ratio'),('adr_raw',s['raw_damage'],rr,'hp/round'),('head_hurt_event_share',s['head_hurt_events'],s['hurt_events'],'ratio'),('head_hurt_events_per_fire',s['head_hurt_events'],s['fire_events'],'events/fire')]:
            unknown_key = {'kast_local':'kast_unknown','survival_rate':'survived_unknown','adr_raw':'raw_damage_unknown'}.get(mid)
            unknown = s[unknown_key] if unknown_key else 0
            eligible = s['hurt_events'] if mid == 'adr_raw' else den
            all_metrics.append(metric(MID,mid,None if unknown else ratio(num,den),scope,unit,n=None if unknown else num,d=den,
                eligible=eligible, evaluated_count=eligible-unknown, unknown=unknown, sample_unit='hurt_event' if mid=='adr_raw' else 'round',
                quality='unknown' if unknown else 'derived', evidence=refs,limitations=['零分母返回 null','hurt/fire 是事件比，不是命中率','ADR raw 未保证过量伤害封顶'] if mid in ('adr_raw','head_hurt_events_per_fire') else ['KAST_local 是本产品规则；同 tick 交易/首杀顺序不明时不认定'] if mid=='kast_local' else []))
        all_metrics.append(metric(MID,'adr_effective',ratio(s['effective_damage'],rr) if not s['effective_unknown'] else None,scope,'hp/round',n=s['effective_damage'] if not s['effective_unknown'] else None,d=rr,eligible=s['hurt_events'],evaluated_count=s['effective_known'],unknown=s['effective_unknown'],sample_unit='hurt_event',quality='derived' if not s['effective_unknown'] else 'unknown',evidence=refs,method='逐事件唯一受伤、相邻生命差验证；任一伤害未知则整项不称精确 ADR',limitations=[f"{s['effective_unknown']} 个对敌伤害事件不能封顶；伤害覆盖率按 hurt 事件计算，ADR 分母仍为参与回合"] ))
    round_stats=[]
    for rid,pid,side,s in round_counters:
        emit(pid,s,{'round_id':rid,'team':side})
        round_stats.append({'round_id':rid,'player_id':pid,'team':side,'values':round_values(s),'metrics':list(all_metrics)})
        all_metrics.clear()
    for pid,s in stats.items():emit(pid,s,{})
    for (pid,side),s in sides.items():emit(pid,s,{'team':side})
    for (pid,w),s in weapons.items():
        for k in ['kills','hs_kills','raw_damage']:
            unknown = s['raw_damage_unknown'] if k == 'raw_damage' else 0
            all_metrics.append(metric(MID,k,None if unknown else s[k],{'player_id':pid,'weapon':w},unit='hp' if k=='raw_damage' else 'count',eligible=s['hurt_events'] if k=='raw_damage' else s['kills'],unknown=unknown,quality='unknown' if unknown else 'derived',evidence=[e['evidence_id'] for e in evidence if e['player_id']==pid and e.get('weapon')==w]))
    all_metrics.extend(relative_ratings(all_metrics))
    report = {'status':'partial' if any(s['effective_unknown'] or s['survived_unknown'] for s in stats.values()) else 'succeeded','metrics':all_metrics,'evidence':evidence,'details':{'side_support':{'supported':True,'teams':[2,3],'basis':'observed_round_roster','reason':None},'highlights':highlights,'round_stats':round_stats,'round_stats_schema_version':1,'multi_kill_round_distribution':dict(multis),'excluded':dict(excluded),'official_rounds':eligible_rounds,'participants':sorted(participants)}}
    return project(report, rounds)

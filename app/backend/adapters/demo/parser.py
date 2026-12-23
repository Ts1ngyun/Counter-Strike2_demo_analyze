from pathlib import Path
import importlib.metadata, json, time, gc
import numpy as np
import pandas as pd
from demoparser2 import DemoParser
from .container import scan
from ...core.common import save, clean, VERSION, check_cancel
from ...core.field_catalog import enrich_catalog

RAW={
 'weapon_handle':'CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon',
 'recoil_base':'CCSPlayerPawn.CCSPlayer_AimPunchServices.m_predictableBaseAngle',
 'recoil_index':'Weapon.m_flRecoilIndex','flags':'CCSPlayerPawn.m_fFlags',
 'move_type':'CCSPlayerPawn.m_MoveType','is_reloading':'Weapon.m_bInReload',
 'pawn_handle':'CCSPlayerController.m_hPawn','burst_mode':'Weapon.m_bBurstMode'}
BASE=['X','Y','Z','health','is_alive','team_num','team_clan_name','team_rounds_total','game_time','is_warmup_period','is_freeze_period','total_rounds_played','round_win_status']
# Native endpoint records only. Inferno ignition is a burn-start position, not an
# inferred projectile impact. The adapter source hash scopes extraction caches.
SPATIAL_EVENTS=['hegrenade_detonate','smokegrenade_detonate','inferno_startburn','decoy_detonate']
EVENTS=['round_start','round_end','round_freeze_end','round_announce_match_start','cs_pre_restart','player_death','player_hurt','weapon_fire','player_spawn','player_team','player_disconnect','player_connect_full','bomb_planted','bomb_defused','bomb_exploded','bomb_dropped','bomb_pickup','grenade_thrown','player_blind','flashbang_detonate',*SPATIAL_EVENTS]

def write_table(root,name,df,part='0000'):
    d=Path(root)/name;d.mkdir(exist_ok=True,parents=True)
    if len(df): df.to_parquet(d/(str(part)+'.parquet'),index=False)

def make_rounds(events,max_tick):
    events=clean(events)
    # Re-delivered events at the same tick must not create zero-length rounds.
    starts=sorted({e['tick']:e for e in events if e['event_name']=='round_start'}.values(),key=lambda e:e['tick'])
    ends=[e for e in events if e['event_name']=='round_end']
    freezes=[e for e in events if e['event_name']=='round_freeze_end']
    restarts=[e['tick'] for e in events if e['event_name']=='cs_pre_restart']
    # GOTV can start during freeze time. Keep r001 and later IDs stable for
    # saved bookmarks; reserve r000 for a single unambiguous leading segment.
    first_start = starts[0]['tick'] if starts else max_tick + 1
    early_freezes = [e for e in freezes if e['tick'] < first_start]
    early_ends = [e for e in ends if e['tick'] < first_start]
    leading = (len(early_freezes) == len(early_ends) == 1
               and early_freezes[0]['tick'] < early_ends[0]['tick']
               and early_ends[0].get('winner') in (2,3,'T','CT')
               and all(e.get('is_warmup_period') in (False,0) for e in (early_freezes[0], early_ends[0])))
    if leading:
        starts.insert(0, early_freezes[0])
    rounds=[]
    for i,s in enumerate(starts):
        next_t=starts[i+1]['tick'] if i+1<len(starts) else max_tick+1
        fs=[e for e in freezes if s['tick']<=e['tick']<next_t]
        es=[e for e in ends if s['tick']<e['tick']<next_t and e.get('winner') in (2,3,'T','CT')]
        end=min(es,key=lambda e:e['tick']) if es else None
        fs=[e for e in fs if end is None or e['tick']<end['tick']]
        freeze=min(fs,key=lambda e:e['tick']) if fs else None
        # Missing flags are unknown, not proof of warmup or official play.
        flag=s.get('is_warmup_period')
        warm=flag in (True,1)
        warm_unknown=flag not in (True,False,0,1)
        live_events=[e for e in events if freeze and end and freeze['tick']<=e['tick']<=end['tick']]
        live_warmup = any(e.get('is_warmup_period') in (True,1) for e in live_events)
        warm = warm or live_warmup
        # cs_pre_restart is also emitted between ordinary rounds. Only an
        # interruption before a valid round_end invalidates a round.
        restart=any(s['tick']<t<(end['tick'] if end else next_t) for t in restarts)
        phase='warmup' if warm else 'restart' if restart else 'unknown' if warm_unknown else 'official' if freeze and end else 'incomplete'
        rounds.append({'round_id':f'r{i+1-int(leading):03d}', 'recorded_round_number':i+1,'raw_round':s.get('round'),'raw_total_rounds':s.get('total_rounds_played'),
         'tick':s['tick'],'start_tick':s['tick'],'live_tick':freeze['tick'] if freeze else None,'end_tick':end['tick'] if end else next_t-1,'next_tick':next_t,
         'phase':phase,'complete':phase=='official','exclusion_reason':None if phase=='official' else phase,
         'classification_version':'6',
         'warmup_transition_candidate': bool(flag in (True,1) and freeze and end
             and freeze.get('is_warmup_period') in (False,0) and end.get('is_warmup_period') in (False,0)
             and not live_warmup and not restart),
         'winner':end.get('winner') if end else None,'reason':end.get('reason') if end else None,
         'source_start':s['event_id'] if s['event_name']=='round_start' else None,
         'start_basis':s['event_name'], 'source_freeze':freeze['event_id'] if freeze else None,
         'source_end':end['event_id'] if end else None})
    return rounds

def score_snapshot(rows):
    """Two consistent side scores can establish a total even if clan identities are missing."""
    scores = {2: set(), 3: set()}
    clans = {2: set(), 3: set()}
    for row in clean(rows):
        team = row.get('team_num')
        if team not in scores:
            continue
        value = row.get('team_rounds_total')
        if not isinstance(value, (int, float)) or not np.isfinite(value) or value < 0 or int(value) != value:
            return None, None
        scores[team].add(int(value))
        clans[team].add(str(row.get('team_clan_name') or '').strip())
    if any(len(values) != 1 for values in scores.values()):
        return None, None
    total = sum(next(iter(values)) for values in scores.values())
    if any(len(names) != 1 or '' in names for names in clans.values()) or clans[2] == clans[3]:
        return total, None
    return total, {next(iter(clans[team])): next(iter(scores[team])) for team in (2, 3)}


def score_total(rows):
    return score_snapshot(rows)[0]


def finalize_round_scores(rounds,snapshots):
    """Only a settled +1 score change can admit a complete official round."""
    for r in rounds:
        snap=snapshots.get(r['round_id'],{})
        before,after=snap.get('before'),snap.get('after')
        delta=after-before if before is not None and after is not None else None
        r.update(score_before_total=before,score_after_total=after,score_delta=delta,
                 score_observation_tick=snap.get('after_tick'),
                 score_before_by_clan=snap.get('before_by_clan'), score_after_by_clan=snap.get('after_by_clan'))
        if (r.get('warmup_transition_candidate') and delta == 1
                and snap.get('after_tick', -1) >= r['end_tick']):
            r['phase'] = 'official'
        if r['phase'] in ('official','unknown') and r.get('live_tick') is not None and r.get('source_end'):
            settled=snap.get('after_tick',-1)>=r['end_tick']
            r['phase']=('score_unknown' if delta is None or not settled else
                        'official' if delta==1 else 'unscored' if delta==0 else
                        'score_reset' if delta<0 else 'score_ambiguous')
        r['complete']=r['phase']=='official'
        r['exclusion_reason']=None if r['complete'] else r['phase']
    return rounds


MELEE_NAMES={'melee','fists','axe','hammer','spanner','knifegg'}
# Utility, bomb and environment damage say nothing about whether a round is a knife round.
NEUTRAL_WEAPONS={'','hegrenade','flashbang','smokegrenade','molotov','incgrenade','decoy','inferno',
 'c4','planted_c4','world','worldspawn','trigger_hurt','point_hurt','env_fire','healthshot'}
ATTACK_EVENTS=('weapon_fire','player_hurt','player_death')

def weapon_kind(name):
    """melee / neutral / firearm. Unknown names count as firearm, so a normal round is never dropped by mistake."""
    if name is None or isinstance(name,float) and not np.isfinite(name):return 'neutral'
    name=str(name).strip().lower()
    if name.startswith('weapon_'):name=name[7:]
    if name in NEUTRAL_WEAPONS:return 'neutral'
    if name in MELEE_NAMES or name.startswith('knife') or name.startswith('bayonet') or name.endswith('_bayonet'):return 'melee'
    return 'firearm'


def mark_knife_rounds(rounds,events):
    """A live round whose attacks all use melee weapons is a knife round (e.g. pre-match side pick).

    Some servers let the knife round change the score, so the score check alone can admit it.
    Knife rounds never enter statistics, whatever the score did.
    """
    attacks=sorted((e for e in events if e.get('event_name') in ATTACK_EVENTS),key=lambda e:e['tick'])
    ticks=[e['tick'] for e in attacks]
    for r in rounds:
        if r['phase'] in ('warmup','restart','incomplete') or r.get('live_tick') is None:continue
        kinds={'melee':0,'firearm':0,'neutral':0}
        lo,hi=np.searchsorted(ticks,r['live_tick'],'left'),np.searchsorted(ticks,r['end_tick'],'right')
        for e in attacks[lo:hi]:kinds[weapon_kind(e.get('weapon'))]+=1
        r['melee_attack_events']=kinds['melee'];r['firearm_attack_events']=kinds['firearm']
        if kinds['melee'] and not kinds['firearm']:
            r['phase']='knife';r['complete']=False;r['exclusion_reason']='knife'
    return rounds


def round_team_identity(r, roster):
    """Map this round's actual T/CT rosters to clan names.

    A name is only reported when one non-empty clan occupies the side in the
    live roster. Halftime/overtime swaps are therefore re-read per round. A
    missing or conflicting roster stays unknown instead of borrowing the
    final scoreboard name.
    """
    names = {}
    for team in (2, 3):
        values = {str(x.get('team_clan_name')).strip() for x in roster
                  if x.get('team_num') == team and str(x.get('team_clan_name') or '').strip()}
        names[team] = next(iter(values)) if len(values) == 1 else None
    winner_side = r.get('winner')
    winner_team = {'T': 2, 'CT': 3}.get(winner_side) if isinstance(winner_side, str) else winner_side
    if winner_team not in (2, 3):
        winner_team = None
    winner_clan = names.get(winner_team) if winner_team else None
    known_sides = sum(bool(v) for v in names.values())
    status = 'known' if winner_clan and known_sides == 2 else 'partial' if winner_clan else 'unknown'
    r.update(round_number=int(str(r.get('round_id', 'r0')).lstrip('r') or 0) if str(r.get('round_id', '')).startswith('r') else None,
             team_names={str(k): v for k, v in names.items()},
             winner_side=winner_side if winner_side in ('T', 'CT') else None,
             winner_team_num=winner_team,
             winner_clan=winner_clan,
             team_identity_status=status,
             team_identity_basis='round_live_roster_team_num_and_team_clan_name')
    return r


OVERTIME_FIELD = 'CCSGameRulesProxy.CCSGameRules.m_nOvertimePlaying'

def annotate_overtime(rounds, parser, updated_fields):
    """Read the game rules at live start. Keep pre-match and absent observations unknown."""
    ticks = sorted({r['live_tick'] for r in rounds if r['complete'] and r['live_tick'] is not None})
    periods = {}
    if ticks and OVERTIME_FIELD in updated_fields:
        frame = parser.parse_ticks([OVERTIME_FIELD], ticks=ticks)
        if OVERTIME_FIELD in frame:
            for tick, group in frame.groupby('tick'):
                values = group[OVERTIME_FIELD].dropna().unique()
                if len(values) == 1 and np.isfinite(values[0]) and values[0] >= 0 and int(values[0]) == values[0]:
                    periods[int(tick)] = int(values[0])
    for r in rounds:
        r['overtime_period'] = periods.get(r['live_tick']) if r['complete'] else None

EQUIPMENT_FIELD = 'CCSPlayerPawn.m_unCurrentEquipmentValue'


def annotate_opening_equipment(rounds, rosters, parser, updated_fields):
    """Read current inventory value only at each scored freeze end."""
    eligible = [r for r in rounds if r['complete'] and r.get('live_tick') is not None]
    ticks = sorted({r['live_tick'] for r in eligible})
    lookup = {}
    reason = None
    if ticks and EQUIPMENT_FIELD in updated_fields:
        try:
            frame = parser.parse_ticks([EQUIPMENT_FIELD], ticks=ticks)
            if {'tick','steamid',EQUIPMENT_FIELD}.issubset(frame):
                unique = frame.drop_duplicates(['tick','steamid'], keep=False)
                for tick, pid, value in unique[['tick','steamid',EQUIPMENT_FIELD]].itertuples(index=False, name=None):
                    if pd.notna(value) and np.isfinite(value) and value >= 0 and int(value) == value:
                        lookup[int(tick), str(pid)] = int(value)
            else:
                reason = 'equipment_column_unavailable'
        except Exception as error:
            reason = 'equipment_read_failed:' + type(error).__name__
    else:
        reason = 'equipment_field_unavailable'
    for r in eligible:
        teams = {}
        roster = rosters.get(r['round_id'], [])
        for team in (2,3):
            ids = [str(row.get('player_id')) for row in roster if row.get('team_num') == team
                   and row.get('is_alive') in (True,1)]
            players = [{'player_id':pid, 'value':lookup.get((r['live_tick'],pid))}
                       for pid in ids if pid.isdecimal() and int(pid)>0 and ids.count(pid)==1]
            amounts = [player['value'] for player in players if player['value'] is not None]
            teams[str(team)] = {'players':players, 'observed':len(amounts),
                                'value':sum(amounts) if len(ids)==len(amounts)==5 else None}
        r['opening_equipment_json'] = json.dumps({'basis':'freeze_end','tick':r['live_tick'],
            'field':EQUIPMENT_FIELD,'teams':teams,'reason':reason})


def supplement_players(players, rounds):
    """Recover missing player-info identities only from observed scored-round rosters."""
    known = {str(p.get('player_id')) for p in players}
    recovered = {}
    official = [r for r in rounds if r.get('complete')]
    for index, r in enumerate(official):
        try:
            roster = json.loads(r.get('participants_json') or '[]')
        except (ValueError, TypeError):
            continue
        if not isinstance(roster, list):
            continue
        observations = {}
        for row in roster:
            if not isinstance(row, dict):
                continue
            pid = str(row.get('player_id'))
            if pid in known or not pid.isdecimal() or int(pid) == 0 or row.get('team_num') not in (2, 3):
                continue
            observations.setdefault(pid, []).append(row)
        for pid, rows in observations.items():
            if len(rows) != 1:
                continue
            row = rows[0]
            recovered[pid] = dict(player_id=pid, steamid=pid, name=row.get('name'),
                                  team_number=row['team_num'] if index == len(official)-1 else None,
                                  identity_source='round_freeze_roster', identity_round_id=r.get('round_id'))
    return [*players, *recovered.values()]


def extract(source,root,demo_hash,requested_fields,progress,cancel):
    root=Path(root);root.mkdir(parents=True,exist_ok=True)
    progress('校验容器','扫描命令边界和文件完整性')
    container=scan(source,root/'commands',lambda:check_cancel(cancel))
    p=DemoParser(str(source));header=p.parse_header();parser_version=importlib.metadata.version('demoparser2')
    updated_fields=p.list_updated_fields()
    save(root/'raw_fields.json',updated_fields)
    progress('解析事件','提取原始事件与回合边界；事件序号仅在同一事件流内有效')
    check_cancel(cancel)
    available_events=p.list_game_events()
    parsed=p.parse_events(EVENTS,player=['health','team_num'],other=['game_time','total_rounds_played','is_warmup_period'])
    events=[]
    for name,df in parsed:
        for i,row in enumerate(json.loads(df.to_json(orient='records'))):
            for k,v in list(row.items()):
                if 'steamid' in k and v is not None:row[k]=str(v)
            events.append({**row,'event_name':name,'event_id':f'{name}:{i}','event_index':i,'source_sequence':None,'command_offset':None,'subtick':None,'time_semantics':'event payload; attached entity fields have unverified event-relative semantics','raw_json':json.dumps(row,ensure_ascii=False)})
    rounds=make_rounds(events,container['last_command_tick'])
    if not rounds:raise ValueError('未获得 round_start 边界，不能构造可审计回合')
    for e in events:
        r=next((r for r in rounds if r['start_tick']<=e['tick']<r['next_tick']),None)
        e['round_id']=r['round_id'] if r else None;e['player_id']=e.get('user_steamid')
        e['in_live_round']=bool(r and r['complete'] and r['live_tick']<=e['tick']<=r['end_tick'])
    event_df=pd.DataFrame(events)
    # Different event types reuse names such as 'reason' with different wire types.
    # Keep exact originals in raw_json; use a string only for conflicting flattened columns.
    for col in event_df.select_dtypes(include=['object']).columns:
        values=event_df[col].dropna()
        types={type(x) for x in values}
        if str in types and len(types)>1:event_df[col]=event_df[col].map(lambda x:None if x is None or isinstance(x,float) and np.isnan(x) else str(x))
    write_table(root,'events',event_df);write_table(root,'rounds',pd.DataFrame(rounds))
    players=p.parse_player_info();players['steamid']=players['steamid'].astype(str);players['player_id']=players['steamid']
    duration=container.get('playback_seconds');ticks=container.get('playback_ticks')
    tick_s=duration/ticks if duration and ticks else None
    if not tick_s or not 0.001<=tick_s<=0.1:raise ValueError('缺少可信 FileInfo 时间比例，不能执行高频机械分析')
    props=sorted(set(BASE+list(requested_fields)))
    probe_start=max(1,min(2905,container['last_command_tick']-12))
    probe=p.parse_ticks([RAW.get(x,x) for x in props]+['aim_punch_angle','velocity_X','velocity_Y'],ticks=list(range(probe_start,min(probe_start+10,container['last_command_tick']+1)))+[1,65])
    probe.rename(columns={v:k for k,v in RAW.items()},inplace=True)
    velocity_alignment={}
    if all(x in probe for x in ['X','Y','velocity_X','velocity_Y','game_time']):
        ordered=probe.sort_values(['steamid','tick']);g=ordered.groupby('steamid');delta=g.game_time.diff();dx=g.X.diff()/delta;dy=g.Y.diff()/delta
        lagx=dx.groupby(ordered.steamid).shift(1);lagy=dy.groupby(ordered.steamid).shift(1)
        adjacent=g.tick.diff().eq(1)&g.tick.diff().groupby(ordered.steamid).shift(1).eq(1)
        velocity_alignment={'probe_start_tick':probe_start,'probe_rows':int(adjacent.sum()),'current_interval_mean_L1_error':float(((ordered.velocity_X-dx).abs()+(ordered.velocity_Y-dy).abs())[adjacent].mean()),'previous_interval_mean_L1_error':float(((ordered.velocity_X-lagx).abs()+(ordered.velocity_Y-lagy).abs())[adjacent].mean())}
    # Probe existence, non-nullness and type independently from semantic validation.
    caps={};fields={};counts={};invalid_counts={};total=0;time_errors=[];name_history={};final=None;rosters={};score_snapshots={}
    for prop in props+['aim_punch_angle','velocity_X','velocity_Y']:
        col=probe[prop] if prop in probe else None
        caps[prop]={'column_present':col is not None,'non_null':int(col.notna().sum()) if col is not None else 0,'probe_rows':len(probe),
         'dtype':str(col.dtype) if col is not None else None,'usable':False,'semantic_status':'unverified'}
        fields[prop]={'canonical_name':prop,'raw_path':RAW.get(prop,prop),'unit':'degrees' if prop in ('pitch','yaw','recoil_base') else 'Source units' if prop in ('X','Y','Z') else 'seconds (parser-derived)' if prop=='game_time' else 'field-specific; see raw parser schema',
         'coordinate_convention':'Source right-handed X/Y plane, Z up; pitch positive downward' if prop in ('X','Y','Z','pitch','yaw') else None,
         'type':caps[prop]['dtype'],'source':'demoparser2 '+parser_version,'transformation_version':VERSION,'time_semantics':'end-of-demo-tick observation, not pre-event','null_rule':'absent/unavailable retained as NULL; no zero imputation','valid_range':{'duck_amount':[0,1],'pitch':[-90,90]}.get(prop),'dependencies':['X','Y','Z','continuous_time'] if prop.startswith('velocity') else []}
    observed_columns = set()
    # Filtered DataFrames, not streaming decoding: each bounded call reparses the file.
    batch=8192;last=container['last_command_tick'];all_time_deltas=[]
    for lo in range(0,last+1,batch):
        check_cancel(cancel);hi=min(lo+batch-1,last)
        progress('高频状态',f'请求 tick {lo}–{hi}，每次最多 {batch} tick；解析库会重扫文件')
        df=p.parse_ticks([RAW.get(x,x) for x in props],ticks=list(range(lo,hi+1)))
        df.rename(columns={v:k for k,v in RAW.items()},inplace=True)
        if df.empty:continue
        # A spectator-only warmup partition may contain no team or weapon entity.
        # The probe tests aliases; only the actual partitions determine coverage.
        present = set(props).intersection(df.columns)
        for field in present - observed_columns:
            caps[field]['column_present'] = True
            caps[field]['dtype'] = str(df[field].dtype)
            fields[field]['type'] = caps[field]['dtype']
        observed_columns.update(present)
        df['player_id']=df['steamid'].astype(str);df.drop(columns='steamid',inplace=True)
        df.sort_values(['player_id','tick'],inplace=True)
        df['demo_time']=df['tick']*tick_s;df['net_tick']=None;df['subtick']=None
        df['round_id']=None
        for r in rounds:
            df.loc[df.tick.between(r['start_tick'],r['next_tick']-1),'round_id']=r['round_id']
            observed=df[df.tick.between(r['start_tick'],r['next_tick']-1)]
            if not observed.empty:
                snap=score_snapshots.setdefault(r['round_id'],{})
                latest=observed[observed.tick==observed.tick.max()]
                snap['after'], snap['after_by_clan'] = score_snapshot(latest.to_dict('records'))
                snap['after_tick']=int(observed.tick.max())
            if r['live_tick'] is not None and lo<=r['live_tick']<=hi:
                snap = score_snapshots.setdefault(r['round_id'], {})
                snap['before'], snap['before_by_clan'] = score_snapshot(df[df.tick==r['live_tick']].to_dict('records'))
                rosters[r['round_id']]=clean(df[df.tick==r['live_tick']].reindex(columns=['player_id','name','team_num','team_clan_name','is_alive']).to_dict('records'))
        g=df.groupby('player_id',sort=False);dt=g.game_time.diff();tk=g.tick.diff();ok=(tk==1)&dt.notna()
        time_errors.extend((dt[ok]-tick_s).abs().nlargest(4).tolist());all_time_deltas.extend(dt[ok].head(10).tolist())
        for field in props:
            counts[field]=counts.get(field,0)+(int(df[field].notna().sum()) if field in df else 0)
            if field in df and field in ('duck_amount','pitch','health'):
                lower,upper={'duck_amount':(0,1),'pitch':(-90,90),'health':(0,100)}[field]
                invalid_counts[field]=invalid_counts.get(field,0)+int((df[field].notna()&~df[field].between(lower,upper)).sum())
        for row in df[['player_id','name','tick']].drop_duplicates(['player_id','name']).to_dict('records'):
            name_history.setdefault(row['player_id'],{})[row['name']]=min(row['tick'],name_history.get(row['player_id'],{}).get(row['name'],row['tick']))
        total+=len(df)
        weapon_cols=[c for c in ['player_id','tick','demo_time','round_id','weapon_handle','active_weapon_name','active_weapon_ammo','recoil_index','recoil_base','accuracy_penalty','shots_fired','is_scoped'] if c in df]
        write_table(root,'weapon_states',df[weapon_cols],f'{lo:08d}');write_table(root,'player_states',df,f'{lo:08d}')
        final=df[df.tick==df.tick.max()].reindex(columns=['player_id','name','team_num','team_clan_name','team_rounds_total']).to_dict('records')
        del df;gc.collect()
    time_ok=bool(time_errors and max(time_errors)<max(0.0005,tick_s*0.05))
    for f in props:
        caps[f].update(coverage=counts.get(f,0)/total if total else 0,non_null=counts.get(f,0),total_rows=total,invalid_range_count=invalid_counts.get(f,0),usable=counts.get(f,0)>0,semantic_status='end_of_tick observation')
    caps.update({
      'events':{'usable':len(events)>0,'event_counts':{n:len(f) for n,f in parsed},'order':'per-event-type index only; cross-type order unknown'},
      'shot_timing':{'usable':True,'quality':'estimated','resolution_seconds':tick_s,'subtick':False,'pre_event_state':False},
      'continuous_time':{'usable':time_ok,'tick_seconds':tick_s,'max_adjacent_game_time_error':max(time_errors) if time_errors else None,'source':'FileInfo ratio validated against adjacent parser game_time; no universal 64 assumption','game_time_origin':float(probe.game_time.min()) if 'game_time' in probe else None},
      'estimated_velocity':{'usable':time_ok and all(counts.get(f,0)>0 for f in ['X','Y','Z']),'quality':'estimated','dependencies':{'all_of':['X','Y','Z','continuous_time']},'semantics':'position interval average; no instantaneous/subtick claim'},
      'native_velocity':{'usable':False,'reason':'velocity aliases are parser-derived and may lag the returned row; not used','measured_alignment':velocity_alignment},
      'grounded_state':{'usable':counts.get('is_airborne',0)>0,'source':'is_airborne; cross-check with flags in evidence'},
      'visibility_geometry':{'usable':False,'reason':'无匹配地图射线/烟雾资源'},
      'effective_recoil':{'usable':False,'reason':'baseAngle 非当前生效 punch；base tick/velocity/interpolation 未还原'},
      'input_buttons':{'usable':False,'reason':'未验证网络输入语义；没有原始键盘日志'},
      'movement_accuracy':{'usable':False,'reason':'accuracy_penalty 含连续射击等混合因素，不等于纯移动误差'}})
    returned=[n for n,df in parsed]
    # list_game_events() is not exhaustive for every demoparser2 build (for
    # example round_end can parse while being absent from that listing). Keep
    # both facts: what the library advertises and what the parser actually
    # returned. Missing player_blind remains missing, never imputed.
    available_events=sorted(set(available_events)|set(returned))
    inventory={'requested':EVENTS,'available':available_events,'returned':returned,
               'counts':{n:len(df) for n,df in parsed},'extraction_complete':True,
               'unsupported_requested':sorted(set(EVENTS)-set(returned)),
               'requested_but_not_returned':sorted(set(EVENTS)-set(returned))}
    meta={'demo_hash':demo_hash,'source_name':Path(source).name,'size_bytes':Path(source).stat().st_size,'header':header,'parser':{'name':'demoparser2','version':parser_version},'normalization_version':VERSION,'protocol':header.get('network_protocol'),'container':container,'tick_seconds':tick_s,'state_rows':total,'extracted_fields':sorted(observed_columns),'event_inventory':inventory,'final_state':final,'time_contract':{'command_tick':'commands.tick','demo_tick':'player_states.tick; alias to command tick not server tick','net_tick':None,'game_time':'parser-derived time with origin offset; not recording relative','demo_time':'tick * FileInfo interval, subject to continuity checks','subtick':None,'state_semantics':'end-of-tick','event_order':'index within each event type, cross-type order unknown','command_offsets':'available only in command table; cannot map an entity/event to a byte offset'}}
    finalize_round_scores(rounds,score_snapshots)
    mark_knife_rounds(rounds,events)
    annotate_overtime(rounds,p,updated_fields)
    annotate_opening_equipment(rounds,rosters,p,updated_fields)
    for r in rounds:
        event_df.loc[event_df.round_id==r['round_id'],'in_live_round']=bool(r['complete']) & event_df.loc[event_df.round_id==r['round_id'],'tick'].between(r['live_tick'] if r['live_tick'] is not None else -1,r['end_tick'])
    write_table(root,'events',event_df)
    for r in rounds:r['participants_json']=json.dumps(clean(rosters.get(r['round_id'],[])),ensure_ascii=False)
    records = supplement_players(players.to_dict('records'), rounds)
    players = pd.DataFrame(records, columns=list(dict.fromkeys([*players.columns,'identity_source','identity_round_id'])))
    players['name_history_json'] = players.player_id.map(lambda pid: json.dumps(name_history.get(pid, {}), ensure_ascii=False))
    write_table(root, 'players', players)
    meta['fact_table_counts'] = {'players': len(players), 'rounds': len(rounds),
                                 'commands': container['command_count'], 'weapon_states': total}
    for r in rounds:round_team_identity(r,rosters.get(r['round_id'],[]))
    write_table(root,'rounds',pd.DataFrame(rounds))
    save(root/'fields.json',enrich_catalog(fields,VERSION,tick_s));save(root/'capabilities.json',caps);save(root/'demos.json',meta)
    return meta

"""Durable selected-player archive summaries; never infer accuracy from hurt events."""
from .match_eligibility import knife_only
from collections import Counter, defaultdict
from pathlib import Path
import json
import duckdb
from ..core.common import DATA, clean
from ..modules.basic_stats.analyzer import enemy
from ..providers import WeaponProfiles

VERSION = 2
WEAPON_PROFILES = WeaponProfiles()
HURT_FAMILIES = {'m4a1': {'m4a1', 'm4a1_silencer'}, 'hkp2000': {'hkp2000', 'usp_silencer'}}
FAMILY_LABELS = {'m4a1': 'M4A4 / M4A1-S（伤害未归属）', 'hkp2000': 'P2000 / USP-S（伤害未归属）'}
UTILITY = {'hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'inferno', 'decoy'}
ABILITY_GROUPS = [
    ('firepower', '火力', 'Firepower', ['kills_per_round', 'kill_diff_per_round', 'kills_per_win_round', 'damage_diff_per_round', 'rounds_with_kill_share', 'multi_kill_round_share']),
    ('entrying', '突破', 'Entrying', ['tradeable_deaths_per_round', 'deaths_traded_share', 'opening_deaths_traded_share']),
    ('trading', '补枪', 'Trading', ['trade_opportunities_per_round', 'trade_kills_per_round', 'assisted_kills_per_round']),
    ('opening', '首杀', 'Opening', ['opening_attempt_share', 'opening_kill_share', 'first_contact_time_median', 'first_contact_order_p50']),
    ('closing', '残局', 'Closing', ['time_alive_per_round', 'alive_post_plant_share', 'last_alive_share', 'clutch_attempts_per_round', 'clutch_win_share']),
    ('sniping', '狙击', 'Sniping', ['sniper_round_share', 'sniper_kills_per_round', 'awp_round_share', 'awp_kills_per_round']),
    ('utility', '道具', 'Utility', ['smokes_per_round', 'flashbangs_per_round', 'molotovs_per_round', 'he_per_round', 'utility_damage_per_round']),
    ('rating', '评分', 'Rating & Swing', ['rating_estimate', 'round_swing']),
]


def category(weapon):
    if weapon.startswith('ambiguous:') or weapon in WEAPON_PROFILES.data['profiles']:
        return 'firearm'
    if weapon in UTILITY:
        return 'utility'
    if weapon.startswith('knife') or weapon in {'bayonet', 'm9 bayonet', 'm9_bayonet'}:
        return 'melee'
    return 'other'


def resolve_weapon_events(events, states):
    """Resolve hurt base classes only with unique same-tick fire AND active state."""
    fires = defaultdict(set)
    states_by_tick = defaultdict(list)
    for s in states:
        states_by_tick[s['tick']].append(WEAPON_PROFILES.normalize(s.get('active_weapon_name')))
    for e in events:
        if e.get('event_name') == 'weapon_fire' and e.get('in_live_round'):
            fires[(e.get('round_id'), e.get('tick'), str(e.get('user_steamid')))].add(WEAPON_PROFILES.normalize(e.get('weapon')))
    resolved, audit = [], []
    for original in events:
        e = dict(original)
        weapon = WEAPON_PROFILES.normalize(e.get('weapon'))
        if e.get('event_name') == 'player_hurt' and weapon in HURT_FAMILIES:
            candidates = fires.get((e.get('round_id'), e.get('tick'), str(e.get('attacker_steamid'))), set())
            state = states_by_tick.get(e.get('tick'), [])
            chosen = next(iter(candidates)) if len(candidates) == 1 else None
            proven = chosen in HURT_FAMILIES[weapon] and len(state) == 1 and state[0] == chosen
            e['resolved_weapon'] = chosen if proven else 'ambiguous:' + weapon
            audit.append(dict(event_id=e.get('event_id'), round_id=e.get('round_id'), tick=e.get('tick'),
                              raw_weapon=weapon, weapon=e['resolved_weapon'],
                              active_weapon=state[0] if len(state) == 1 else None,
                              fire_weapon=chosen, method='same_tick_unique_fire_and_active_weapon' if proven else 'ambiguous_hurt_family'))
        resolved.append(e)
    return resolved, audit



def archived_rounds(snapshot):
    return [{'round_id': e['round_id'], 'team': e.get('team'), 'values': e.get('values', {})}
            for e in snapshot.get('modules', {}).get('basic_stats', {}).get('evidence', [])
            if e.get('kind') == 'round_stats']


def summarize_events(rounds, events, player_id, eligible_event_ids=None):
    """Only complete participated rounds, live events, unique event identities."""
    membership = {r['round_id']: r for r in rounds}
    totals = defaultdict(Counter)
    seen = set()
    for e in events:
        rid = e.get('round_id')
        if rid not in membership or not e.get('in_live_round'):
            continue
        eid = e.get('event_id')
        if eid is not None and eid in seen:
            continue
        if eid is not None:
            seen.add(eid)
        name = e.get('event_name')
        weapon = e.get('resolved_weapon') or WEAPON_PROFILES.normalize(e.get('weapon')) or 'unknown'
        key = (rid, membership[rid]['team'], weapon)
        if name == 'weapon_fire' and str(e.get('user_steamid')) == player_id:
            totals[key]['fire_events'] += 1
        elif name in ('player_death', 'player_hurt') and str(e.get('attacker_steamid')) == player_id and enemy(e):
            if eligible_event_ids is not None and eid not in eligible_event_ids.get(name, set()):
                continue
            if name == 'player_death':
                totals[key]['kills'] += 1
                totals[key]['hs_kills'] += int(e.get('headshot') is True)
            else:
                if e.get('dmg_health') is None:
                    raise ValueError('missing player_hurt.dmg_health')
                totals[key]['raw_damage'] += e['dmg_health']
    return [dict(round_id=rid, team=team, weapon=weapon,
                 **{k: counts[k] for k in ('fire_events', 'kills', 'hs_kills', 'raw_damage')})
            for (rid, team, weapon), counts in sorted(totals.items(), key=lambda x: str(x[0]))]


def enrich_snapshot(result, player_id, snapshot):
    rounds = archived_rounds(snapshot)
    payload = {'version': VERSION, 'status': 'needs_refresh', 'rounds': rounds, 'weapons_by_round': None}
    root = Path(result.get('facts_path') or '').resolve()
    if not root.is_relative_to((DATA / 'facts').resolve()):
        payload['reason'] = '事实缓存不在应用事实目录或不存在'
        return payload
    inventory = result.get('demo', {}).get('event_inventory', {})
    if inventory.get('extraction_complete') is not True or not {'weapon_fire', 'player_death', 'player_hurt'}.issubset(set(inventory.get('requested', []))):
        payload['reason'] = '缺少完整事件提取清单，不能将缺失事件当作零'
        return payload
    paths = sorted((root / 'events').glob('*.parquet'))
    if not paths or not rounds:
        payload['reason'] = '缺少事件事实或基础逐回合参与数据；可在重算后刷新'
        return payload
    try:
        with duckdb.connect(':memory:') as con:
            con.execute("SET memory_limit='256MB'")
            con.execute('SET threads=2')
            events = clean(con.execute(
                "SELECT * FROM read_parquet(?, union_by_name=true) WHERE event_name IN ('weapon_fire','player_death','player_hurt') AND (CAST(user_steamid AS VARCHAR)=? OR CAST(attacker_steamid AS VARCHAR)=?)",
                [[str(p) for p in paths], player_id, player_id]).df().to_dict('records'))
            ticks = sorted({e['tick'] for e in events if e.get('event_name') == 'player_hurt' and WEAPON_PROFILES.normalize(e.get('weapon')) in HURT_FAMILIES and e.get('tick') is not None})
            state_paths = sorted((root / 'player_states').glob('*.parquet'))
            states = []
            if ticks and state_paths:
                try:
                    states = clean(con.execute('SELECT tick,active_weapon_name FROM read_parquet(?, union_by_name=true) WHERE CAST(player_id AS VARCHAR)=? AND tick IN (SELECT unnest(?))',
                        [[str(p) for p in state_paths], player_id, ticks]).df().to_dict('records'))
                except duckdb.Error:
                    # Missing proof preserves an ambiguous family, never guesses the subtype.
                    states = []
        events = [e for e in events if (e.get('event_name') == 'weapon_fire' and str(e.get('user_steamid')) == player_id) or
                  (e.get('event_name') in ('player_death', 'player_hurt') and str(e.get('attacker_steamid')) == player_id)]
        events, attributions = resolve_weapon_events(events, states)
        evidence = snapshot.get('modules', {}).get('basic_stats', {}).get('evidence', [])
        eligible = {
            'player_death': {eid for e in evidence if e.get('kind') == 'round_stats' for eid in e.get('event_refs', [])},
            'player_hurt': {e['evidence_id'] for e in evidence if e.get('kind') == 'damage'},
        }
        payload.update(status='ready', weapons_by_round=summarize_events(rounds, events, player_id, eligible), weapon_attributions=attributions)
    except (duckdb.Error, OSError, ValueError) as exc:
        payload['reason'] = '事件事实无法读取：' + type(exc).__name__
    return payload


def round_totals(rounds):
    result = Counter()
    for r in rounds:
        result.update(r['values'])
    total = len(rounds)
    kills, deaths = result['kills'], result['deaths']
    return dict(rounds=total, kills=kills, deaths=deaths, kpr=kills / total if total else None,
                dpr=deaths / total if total else None, kd=kills / deaths if deaths else None)


def dashboard(rows, player_id, summarize, compact_summary, map_name=None, side=None, saved_after=None, saved_before=None, weapon_category="firearm"):
    side_num = {'T': 2, 'CT': 3}.get(side)
    selected, matches, trends, all_rounds = [], [], [], []
    weapon_totals = defaultdict(Counter)
    needs_refresh = 0
    weapons_missing = 0
    spatial_missing = 0
    basic_keys = set()
    missing_rounds = 0
    unsupported = set()
    # Database enforces this identity too; defend aggregation from duplicate input.
    unique = {}
    for row in rows:
        if row['player_id'] == player_id:
            key = (row['demo_hash'], player_id)
            if key not in unique or row['revision'] > unique[key]['revision']:
                unique[key] = row
    for row in unique.values():
        snap = json.loads(row['snapshot'])
        if knife_only(snap):
            continue
        if map_name and snap.get('map_name') != map_name:
            continue
        if saved_after is not None and row['saved'] < saved_after or saved_before is not None and row['saved'] > saved_before:
            continue
        analytics = snap.get('analytics') or {}
        rounds = analytics.get('rounds') or archived_rounds(snap)
        if side_num:
            filtered = [r for r in rounds if r['team'] == side_num]
            if rounds and not filtered:
                continue
            rounds = filtered
        missing_rounds += int(not rounds)
        all_rounds.extend(rounds)
        stale = analytics.get('status') != 'ready' or analytics.get('version') != VERSION
        spatial_stale = snap.get('spatial', {}).get('status') != 'ready'
        ability_module = snap.get('modules', {}).get('player_ability') or {}
        ability_stale = not ability_module or ability_module.get('status') == 'failed'
        needs_refresh += int(stale or spatial_stale or ability_stale)
        weapons_missing += int(stale)
        spatial_missing += int(spatial_stale)
        entry = {k: row[k] for k in ('id', 'demo_hash', 'job_id', 'saved', 'revision')}
        entry.update(map_name=snap.get('map_name'), player_name=snap['player'].get('name'), patch_version=snap.get('patch_version'), needs_refresh=stale or spatial_stale or ability_stale, needs_analytics_refresh=stale, needs_spatial_refresh=spatial_stale, needs_ability_refresh=ability_stale)
        matches.append(entry)
        per_match = round_totals(rounds) if rounds else {k: None for k in round_totals([])}
        trends.append(dict(entry_id=row['id'], demo_hash=row['demo_hash'], saved=row['saved'], map_name=snap.get('map_name'), **per_match))
        # Only exact side-scoped aggregate metrics are eligible for side selection.
        projected = {**snap, 'modules': {}}
        selected_round_ids = {r['round_id'] for r in rounds if r.get('round_id')}
        for mid, module in snap['modules'].items():
            eligible = []
            for m in module.get('metrics', []):
                scope = m.get('scope', {})
                if 'round_id' in scope:
                    continue
                if side_num and scope.get('team') != side_num:
                    if scope.get('team') is None:
                        unsupported.add(mid)
                    continue
                if not side_num and scope.get('team') is not None:
                    continue
                eligible.append(m)
            evidence = module.get('evidence', [])
            if side_num and mid == 'combat_review':
                # A clip has no reliable side without the player's matching round roster.
                evidence = [e for e in evidence if e.get('round_id') in selected_round_ids
                            and e.get('team') in (None,side_num)]
            projected['modules'][mid] = {**module, 'metrics': eligible, 'evidence': evidence}
        compact = compact_summary(projected)
        match_basic_keys = []
        for m in compact.get('modules', {}).get('basic_stats', {}).get('metrics', []):
            if m['metric_id'] == 'kills' and not m.get('scope', {}).get('weapon'):
                basic_keys.add(m['comparison_key'])
                match_basic_keys.append(m['comparison_key'])
        trends[-1]['compatibility_key'] = match_basic_keys[0] if len(match_basic_keys) == 1 else 'unknown:' + row['demo_hash']
        selected.append({**dict(row), 'summary': json.dumps(compact)})
        for w in ([] if stale else analytics.get('weapons_by_round') or []):
            if (not side_num or w['team'] == side_num) and (weapon_category == 'all' or category(w['weapon']) == weapon_category):
                weapon_totals[w['weapon']].update({k: w.get(k, 0) for k in ('fire_events', 'kills', 'hs_kills', 'raw_damage')})
    generic = summarize(selected, player_id=player_id)
    total = round_totals(all_rounds)
    # Missing participating rounds cannot be silently treated as zero.
    mixed_basic = len(basic_keys) > 1
    if missing_rounds or mixed_basic:
        total = {k: None for k in total}
    multi = Counter(str(r['values'].get('kills', 0)) for r in all_rounds)
    multi_rounds = sum(n for k, n in multi.items() if int(k) >= 2)
    fires = sum(w['fire_events'] for w in weapon_totals.values())
    kills = sum(w['kills'] for w in weapon_totals.values())
    ambiguous = {name.removeprefix('ambiguous:'): w['raw_damage'] for name,w in weapon_totals.items() if name.startswith('ambiguous:')}
    weapons = [dict(weapon=name, **dict(w), kill_share=w['kills'] / kills if kills else None,
                    fire_share=w['fire_events'] / fires if fires else None,
                    hs_kill_pct=w['hs_kills'] / w['kills'] if w['kills'] else None, accuracy=None)
               for name, w in sorted(weapon_totals.items(), key=lambda x: (-x[1]['kills'], x[0]))]
    for w in weapons:
        name = w['weapon']
        family = next((base for base, members in HURT_FAMILIES.items() if name in members and base in ambiguous), None)
        unresolved = name.startswith('ambiguous:')
        w.update(category=category(name), label=FAMILY_LABELS[name.removeprefix('ambiguous:')] if unresolved else name,
                 raw_damage_known=w['raw_damage'],
                 damage_status='ambiguous' if unresolved else 'partial' if family else 'complete',
                 unattributed_family_damage=ambiguous.get(family) if family else None)
        if family:
            w['raw_damage'] = None

    limitations = generic['limitations'] + ['日期筛选为存档保存时间（Unix 秒），不是比赛日期。',
        '武器开火为 weapon_fire 事件数；hurt/fire 不等于命中率，不推断 accuracy。',
        '跨场汇总仅混合相同指标兼容键；基础摘要来自完整正式回合的参与证据。']
    if ambiguous:
        limitations.append('部分 player_hurt 仅记录武器基类，缺少唯一同 tick 开火与持枪状态的一致证据；伤害单独列为未归属，不将 M4A4/M4A1-S 或 P2000/USP-S 直接合并。')
    if weapons_missing:
        limitations.append(f'{weapons_missing} 场缺少武器事件快照；武器表仅含已补全场次，需刷新。')
    if spatial_missing:
        limitations.append(f'{spatial_missing} 场缺少空间事件快照，可从保留的事实缓存补全。')
    if missing_rounds:
        limitations.append(f'{missing_rounds} 场缺少所选阵营的参与回合；基础摘要不可用。')
    if mixed_basic:
        limitations.append('基础指标含多个不兼容版本，汇总基础数值不可用；请查看分版本指标和逐场趋势。')
    if side_num:
        limitations.append('阵营筛选仅使用具有明确 team 的指标；不支持阵营拆分的模块已排除。')
    ability_series = [s for s in generic['series'] if s.get('module_id') == 'player_ability']
    by_metric = {s['metric_id']: s for s in ability_series
                 if s.get('scope', {}).get('team') == side_num and isinstance(s.get('value'), (int, float))}
    latest_by_metric = {s['metric_id']: s for s in ability_series if s.get('scope', {}).get('team') == side_num}
    ability_groups = []
    for gid, zh, en, ids in ABILITY_GROUPS:
        items = []
        for mid in ids:
            item = by_metric.get(mid)
            if item is None:
                source = latest_by_metric.get(mid)
                points = [p for p in (source or {}).get('points', []) if isinstance(p.get('value'), (int, float))]
                if points:
                    # A cross-match median/quantile cannot be reconstructed from
                    # per-match medians. Show the latest match value and label
                    # that meaning explicitly instead of silently averaging.
                    item = {**source, 'value': points[-1]['value'], 'aggregation': 'latest_match',
                            'limitations': list(source.get('limitations', [])) + ['档案聚合显示最近一场同口径值；跨场中位数不可由每场中位数直接重建']}
            if item is not None:
                items.append(item)
        if items:
            ability_groups.append({'id': gid, 'title_zh': zh, 'title_en': en, 'metrics': items})
    ability_status = 'ready' if ability_groups else 'needs_refresh'
    if ability_status != 'ready':
        limitations.append('已保存快照没有该玩家/该阵营的能力组；旧快照不会被伪造成 0，可在原任务重新收录或补全。')
    return dict(player_id=player_id, filters=dict(map_name=map_name, side=side, saved_after=saved_after, saved_before=saved_before, date_basis='saved', weapon_category=weapon_category),
                summary=dict(match_count=len(matches), **total, needs_refresh_count=needs_refresh, weapon_snapshot_match_count=len(matches)-weapons_missing, spatial_snapshot_match_count=len(matches)-spatial_missing),
                metrics=generic['series'], patterns=generic['patterns'], matches=sorted(matches, key=lambda x: x['saved']),
                trends=sorted(trends, key=lambda x: x['saved']), weapons=weapons,
                ability_groups=ability_groups, ability_status=ability_status,
                ability_group_meta=[{'id': gid, 'title_zh': zh, 'title_en': en} for gid, zh, en, _ in ABILITY_GROUPS],
                multikills=dict(rounds=dict(multi) if not missing_rounds and not mixed_basic else None, total_rounds=total['rounds'],
                                multi_kill_rounds=multi_rounds if not missing_rounds and not mixed_basic else None,
                                multi_kill_rate=multi_rounds / len(all_rounds) if all_rounds and not missing_rounds and not mixed_basic else None),
                limitations=limitations, side_unsupported_modules=sorted(unsupported))

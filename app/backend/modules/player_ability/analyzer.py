"""Side-aware player ability metrics, Rating estimate and transparent awards.

This module deliberately does not reproduce HLTV Rating 3.0. HLTV publishes the
components and behaviour of Rating 3.0, but not a complete reproducible formula
or the map/economy win-probability tables it requires. The app therefore keeps
the community Rating 2.0 regression (clearly non-official) and the experimental
pre-plant Swing estimate. No 0-100 "skill score" is invented.
"""
from collections import Counter, defaultdict
import math

from ...core.common import check_cancel, clean, metric, ratio
from ..basic_stats.analyzer import enemy
from ..basic_stats.experimental import preplant_swing

MID = 'player_ability'
VERSION = '1.0.0'
TRADE_SECONDS = 5.0
UTILITY_WEAPONS = {'smokegrenade': 'smoke', 'flashbang': 'flash', 'molotov': 'molotov',
                   'incgrenade': 'molotov', 'hegrenade': 'he', 'decoy': 'decoy'}
DAMAGE_UTILITY = {'hegrenade', 'molotov', 'incgrenade', 'inferno'}
SNIPERS = {'awp', 'ssg08'}


def top(counter, key, n=1):
    return counter[key] if key in counter else 0


def median(values):
    values = sorted(v for v in values if isinstance(v, (int, float)) and math.isfinite(v))
    if not values:
        return None
    mid = len(values) // 2
    return float(values[mid]) if len(values) % 2 else (values[mid - 1] + values[mid]) / 2


def p_quantile(values, q):
    values = sorted(v for v in values if isinstance(v, (int, float)) and math.isfinite(v))
    if not values:
        return None
    pos = (len(values) - 1) * q
    lo = math.floor(pos)
    hi = min(lo + 1, len(values) - 1)
    return float(values[lo] + (values[hi] - values[lo]) * (pos - lo))


def rating_estimate(c):
    rounds = c['rounds']
    if (not rounds or not c['kills_known'] or not c['damage_known']
            or c['rating_unknown_rounds']):
        return None
    kpr = c['kills'] / rounds
    dpr = c['deaths'] / rounds
    kast = c['kast_rounds'] / rounds
    adr = c['damage_dealt'] / rounds
    assists = c['assists']
    impact = 2.13 * kpr + .42 * assists / rounds - .41
    value = .0073 * kast * 100 + .3591 * kpr - .5329 * dpr + .2372 * impact + .0032 * adr + .1587
    return value if math.isfinite(value) else None


def blank():
    return Counter({
        'rounds': 0, 'wins': 0, 'kills': 0, 'hs_kills': 0, 'deaths': 0, 'assists': 0,
        'damage_dealt': 0, 'damage_taken': 0, 'kills_known': 0, 'damage_known': 0,
        'kills_in_wins': 0, 'rounds_with_kill': 0, 'multi_kill_rounds': 0,
        'kast_rounds': 0, 'survived_rounds': 0,
        'tradeable_deaths': 0, 'deaths_traded': 0, 'opening_attempts': 0,
        'opening_kills': 0, 'opening_deaths': 0, 'opening_deaths_traded': 0,
        'trade_opportunities': 0, 'trade_kills': 0, 'assisted_kills': 0,
        'first_contact_rounds': 0, 'first_contact_unknown': 0, 'first_contact_order_rounds': 0,
        'time_alive_seconds': 0.0, 'alive_rounds': 0, 'plant_rounds': 0,
        'alive_at_plant': 0, 'plant_state_unknown': 0, 'last_alive_rounds': 0,
        'clutch_attempts': 0, 'clutch_wins': 0,
        'sniper_rounds': 0, 'awp_rounds': 0, 'sniper_kills': 0, 'awp_kills': 0,
        'smokes': 0, 'flashbangs': 0, 'molotovs': 0, 'hes': 0, 'utility_damage': 0,
        'swing_points': 0.0, 'swing_rounds': 0, 'swing_unknown': 0,
    })


def add_metric(metrics, c, pid, side, mid, value, unit='count', n=None, d=None,
               eligible=None, unknown=0, quality='derived', evidence=None, method='',
               limitations=None, aggregation=None, **extra):
    scope = {'player_id': pid}
    if side in (2, 3):
        scope['team'] = side
    sample_unit = extra.pop('sample_unit', 'round')
    m = metric(MID, mid, value, scope, unit=unit, n=n, d=d,
               eligible=c['rounds'] if eligible is None else eligible,
               unknown=unknown, quality=quality, evidence=evidence or [],
               sample_unit=sample_unit, method=method, limitations=limitations or [], **extra)
    m['side_basis'] = 'both' if side is None else 'observed_round_roster'
    m['side'] = 'both' if side is None else ('T' if side == 2 else 'CT')
    if aggregation:
        m['aggregation'] = aggregation
    metrics.append(m)
    return m


def analyze(ctx, params, cancel, progress):
    dt = float(ctx.meta['tick_seconds'])
    trade_ticks = max(0, int(round(TRADE_SECONDS / dt)))
    counters = defaultdict(blank)          # (pid, side) where side None = both
    round_values = []                      # evidence values
    evidence = []
    participants = set()
    team_names = {}
    excluded = Counter()
    round_meta = []
    opening_unknown = 0

    def bump(pid, side, key, amount=1):
        counters[(pid, None)][key] += amount
        if side in (2, 3):
            counters[(pid, side)][key] += amount

    for r in ctx.rounds():
        check_cancel(cancel)
        if not r.get('complete'):
            excluded[r.get('phase', 'incomplete')] += 1
            continue
        rid = r['round_id']
        progress('能力明细', rid)
        states = ctx.query('player_states', round_id=rid)
        if states.empty:
            excluded['missing_player_states'] += 1
            continue
        states = states.sort_values(['tick', 'player_id'])
        live = states[states.tick == int(r['live_tick'])] if r.get('live_tick') is not None else states.iloc[:0]
        membership = {}
        names = {}
        for row in live.to_dict('records'):
            pid = str(row.get('player_id'))
            team = int(row['team_num']) if row.get('team_num') in (2, 3) else None
            if team and row.get('is_alive') is True:
                membership[pid] = {'team': team, 'name': row.get('name'), 'health': row.get('health')}
                participants.add(pid)
                if row.get('team_clan_name'):
                    names[team] = row.get('team_clan_name')
        if not membership:
            excluded['empty_live_roster'] += 1
            continue
        sides = {pid: m['team'] for pid, m in membership.items()}
        round_team_names = {str(t): names.get(t) for t in (2, 3)}
        winner_side = {'T': 2, 'CT': 3, 2: 2, 3: 3}.get(r.get('winner'))
        win_team = 'T' if winner_side == 2 else 'CT' if winner_side == 3 else None
        events = clean(ctx.query('events', round_id=rid).drop_duplicates('event_id').to_dict('records'))
        live_events = [e for e in events if e.get('in_live_round')]
        # Kills, deaths and damage after round_end count like the in-game scoreboard;
        # opening duels, first contact, clutches and time alive stay live-only.
        post_events = [e for e in events if not e.get('in_live_round') and int(e.get('tick') or 0) > int(r.get('end_tick') or 0)
                       and e.get('event_name') in ('player_death', 'player_hurt')]
        death_key = lambda e: (int(e.get('tick') or 0), str(e.get('event_id')))
        deaths_live = sorted((e for e in live_events if e.get('event_name') == 'player_death'), key=death_key)
        deaths = sorted(deaths_live + [e for e in post_events if e.get('event_name') == 'player_death'], key=death_key)
        post_dead = {str(e.get('user_steamid')) for e in post_events if e.get('event_name') == 'player_death'}
        hurts_live = [e for e in live_events if e.get('event_name') == 'player_hurt']
        hurts = hurts_live + [e for e in post_events if e.get('event_name') == 'player_hurt']
        throws = [e for e in live_events if e.get('event_name') == 'grenade_thrown']
        plant = next((e for e in live_events if e.get('event_name') == 'bomb_planted'), None)
        plant_tick = int(plant['tick']) if plant else None

        for pid in membership:
            bump(pid, sides[pid], 'rounds')
            if winner_side in (2, 3) and sides[pid] == winner_side:
                bump(pid, sides[pid], 'wins')
        team_names[rid] = round_team_names

        # Damage and utility are independent per-event observations.
        damage_by_player = Counter()
        utility_damage = Counter()
        missing_damage = set()
        for e in hurts:
            if not enemy(e):
                continue
            attacker, victim = str(e.get('attacker_steamid')), str(e.get('user_steamid'))
            raw = e.get('dmg_health')
            if not isinstance(raw, (int, float)) or not math.isfinite(raw):
                missing_damage.add(attacker)
                continue
            if attacker in membership:
                damage_by_player[attacker] += raw
                bump(attacker, sides[attacker], 'damage_dealt', raw)
                bump(attacker, sides[attacker], 'damage_known')
            if victim in membership:
                bump(victim, sides[victim], 'damage_taken', raw)
            weapon = str(e.get('weapon') or '')
            if weapon in DAMAGE_UTILITY and attacker in membership:
                utility_damage[attacker] += raw
                bump(attacker, sides[attacker], 'utility_damage', raw)

        # Round-level death ledger. Same-tick deaths are one simultaneous state
        # change; trade windows are strictly later.
        alive = set(membership)
        death_by_victim = {}
        for e in deaths:
            victim, attacker = str(e.get('user_steamid')), str(e.get('attacker_steamid'))
            if victim not in membership:
                continue
            team = sides[victim]
            bump(victim, team, 'deaths')
            death_by_victim[victim] = e
            if not enemy(e) or attacker not in membership:
                if victim in alive:
                    alive.discard(victim)
                continue
            bump(attacker, sides[attacker], 'kills')
            bump(attacker, sides[attacker], 'kills_known')
            if e.get('headshot') is True:
                bump(attacker, sides[attacker], 'hs_kills')
            weapon = ctx.providers.weapons.normalize(e.get('weapon'))
            if weapon in SNIPERS:
                bump(attacker, sides[attacker], 'sniper_kills')
            if weapon == 'awp':
                bump(attacker, sides[attacker], 'awp_kills')
            if winner_side in (2, 3) and sides[attacker] == winner_side:
                bump(attacker, sides[attacker], 'kills_in_wins')
            assister = str(e.get('assister_steamid')) if e.get('assister_steamid') else None
            if assister in membership and assister not in (attacker, victim) and sides[assister] == sides[attacker]:
                bump(assister, sides[assister], 'assists')
                bump(assister, sides[assister], 'assisted_kills')
            # Trade opportunity: every living teammate at the instant of the
            # death. We do not invent distances or line of sight.
            for mate in list(alive):
                if mate != victim and sides[mate] == sides[victim]:
                    bump(mate, sides[mate], 'trade_opportunities')
                    bump(mate, sides[mate], 'tradeable_deaths') if False else None
            if victim in alive:
                alive.discard(victim)

        # Recompute tradeable deaths with the alive-before-death set so the
        # denominator is explicit and cannot be inflated by post-death state.
        alive = set(membership)
        for e in deaths:
            victim, attacker = str(e.get('user_steamid')), str(e.get('attacker_steamid'))
            if victim not in membership:
                continue
            mates_alive = [p for p in alive if p != victim and sides[p] == sides[victim]]
            if enemy(e) and attacker in membership and mates_alive:
                bump(victim, sides[victim], 'tradeable_deaths')
            if victim in alive:
                alive.discard(victim)

        # Trade kills and traded deaths. A trade is a later death of the
        # original killer by a teammate of the original victim within 5s.
        traded_victims = set()
        for e in deaths:
            victim, attacker = str(e.get('user_steamid')), str(e.get('attacker_steamid'))
            if victim not in membership or not enemy(e) or attacker not in membership:
                continue
            for later in deaths:
                if later is e:
                    continue
                lt = int(later.get('tick') or 0)
                if not (int(e.get('tick') or 0) < lt <= int(e.get('tick') or 0) + trade_ticks):
                    continue
                if str(later.get('user_steamid')) != attacker:
                    continue
                trader = str(later.get('attacker_steamid'))
                if trader not in membership or trader == victim or sides[trader] != sides[victim]:
                    continue
                bump(victim, sides[victim], 'deaths_traded')
                bump(trader, sides[trader], 'trade_kills')
                traded_victims.add(victim)
                break

        # Opening duel. A unique first enemy death is required; multiple deaths
        # at the earliest tick make the opening order unknowable.
        enemy_deaths = [e for e in deaths if enemy(e)]
        live_enemy_deaths = [e for e in deaths_live if enemy(e)]
        opening = []
        if live_enemy_deaths:
            first_tick = min(int(e['tick']) for e in live_enemy_deaths)
            opening = [e for e in live_enemy_deaths if int(e['tick']) == first_tick]
        if len(opening) != 1:
            opening_unknown += int(bool(opening))
        for pid in membership:
            involved = [e for e in opening if pid in (str(e.get('attacker_steamid')), str(e.get('user_steamid')))]
            if involved:
                bump(pid, sides[pid], 'opening_attempts')
                if str(involved[0].get('attacker_steamid')) == pid:
                    bump(pid, sides[pid], 'opening_kills')
                else:
                    bump(pid, sides[pid], 'opening_deaths')
                    # Was this opening death traded?
                    victim = pid
                    attacker = str(involved[0].get('attacker_steamid'))
                    for later in deaths:
                        if (int(involved[0]['tick']) < int(later.get('tick') or 0) <= int(involved[0]['tick']) + trade_ticks
                                and str(later.get('user_steamid')) == attacker
                                and str(later.get('attacker_steamid')) in membership
                                and str(later.get('attacker_steamid')) != victim
                                and sides[str(later.get('attacker_steamid'))] == sides[victim]):
                            bump(pid, sides[pid], 'opening_deaths_traded')
                            break

        # First contact and team-local order. Equal earliest ticks are ambiguous
        # and do not contribute an ordinal.
        contact_ticks = defaultdict(list)
        for e in hurts_live + [d for d in deaths_live if enemy(d)]:
            tick = int(e.get('tick') or 0)
            for pid in (str(e.get('attacker_steamid')), str(e.get('user_steamid'))):
                if pid in membership:
                    contact_ticks[pid].append(tick)
        first_tick_by_player = {pid: min(ticks) for pid, ticks in contact_ticks.items() if ticks}
        for pid, tick in first_tick_by_player.items():
            team = sides[pid]
            mates = [(p, t) for p, t in first_tick_by_player.items() if sides[p] == team]
            same_time = [p for p, t in mates if t == tick and p != pid]
            bump(pid, team, 'first_contact_rounds')
            if same_time:
                bump(pid, team, 'first_contact_unknown')
            else:
                order = 1 + sum(1 for p, t in mates if t < tick)
                bump(pid, team, 'first_contact_order_rounds')
                round_values.append(('first_order', rid, pid, order))

        # Survival and round-end state.
        end_states = states[states.tick == int(r['end_tick'])] if r.get('end_tick') is not None else states.iloc[:0]
        end_alive = {str(x['player_id']): x.get('is_alive') for x in
                     clean(end_states.drop_duplicates('player_id', keep=False).to_dict('records'))}
        for pid in membership:
            death = next((e for e in deaths_live if str(e.get('user_steamid')) == pid), None)
            end_tick = int(r.get('end_tick') or r.get('live_tick') or 0)
            died = int(death['tick']) if death else end_tick
            alive_seconds = max(0.0, (died - int(r['live_tick'])) * dt)
            bump(pid, sides[pid], 'time_alive_seconds', alive_seconds)
            bump(pid, sides[pid], 'alive_rounds')
            survived = (end_alive.get(pid) if pid in end_alive else pid not in death_by_victim) and pid not in post_dead
            if survived:
                bump(pid, sides[pid], 'survived_rounds')

        # Plant survival. State exactly at the plant tick is required.
        if plant_tick is not None:
            plant_states = states[states.tick == plant_tick]
            plant_map = {str(x.get('player_id')): x for x in plant_states.to_dict('records')}
            for pid in membership:
                if pid not in plant_map or plant_map[pid].get('is_alive') is None:
                    bump(pid, sides[pid], 'plant_state_unknown')
                    continue
                bump(pid, sides[pid], 'plant_rounds')
                if plant_map[pid].get('is_alive') is True:
                    bump(pid, sides[pid], 'alive_at_plant')

        # Last alive / clutch situations, process simultaneous death batches.
        alive = set(membership)
        last_seen = set()
        clutch_seen = set()
        for tick in sorted({int(e['tick']) for e in deaths_live}):
            batch = [e for e in deaths_live if int(e['tick']) == tick]
            for e in batch:
                v = str(e.get('user_steamid'))
                if v in alive:
                    alive.discard(v)
            for team in (2, 3):
                own = [p for p in alive if sides[p] == team]
                opp = [p for p in alive if sides[p] != team]
                if len(own) == 1 and opp:
                    pid = own[0]
                    if pid not in last_seen:
                        bump(pid, team, 'last_alive_rounds')
                        last_seen.add(pid)
                    if pid not in clutch_seen:
                        bump(pid, team, 'clutch_attempts')
                        clutch_seen.add(pid)
                        if winner_side == team:
                            bump(pid, team, 'clutch_wins')

        # Sniper usage: any live observed tick with the weapon active.
        for pid in membership:
            rows = states[(states.player_id.astype(str) == pid) &
                          (states.tick >= int(r['live_tick'])) & (states.tick <= int(r.get('end_tick') or r['live_tick']))]
            weapon_rows = rows.get('active_weapon_name')
            observed = weapon_rows.dropna().tolist() if weapon_rows is not None else []
            weapons = {ctx.providers.weapons.normalize(x) for x in observed}
            if len(observed) != len(rows) or not observed:
                if not weapons & SNIPERS:
                    bump(pid, sides[pid], 'sniper_weapon_unknown')
                if 'awp' not in weapons:
                    bump(pid, sides[pid], 'awp_weapon_unknown')
            if weapons & SNIPERS:
                bump(pid, sides[pid], 'sniper_rounds')
            if 'awp' in weapons:
                bump(pid, sides[pid], 'awp_rounds')

        # Utility thrown and per-player round counters.
        for e in throws:
            pid = str(e.get('user_steamid'))
            if pid not in membership:
                continue
            kind = UTILITY_WEAPONS.get(ctx.providers.weapons.normalize(e.get('weapon')))
            if kind == 'smoke':
                bump(pid, sides[pid], 'smokes')
            elif kind == 'flash':
                bump(pid, sides[pid], 'flashbangs')
            elif kind == 'molotov':
                bump(pid, sides[pid], 'molotovs')
            elif kind == 'he':
                bump(pid, sides[pid], 'hes')

        # Swing: reuse the transparent pre-plant estimator. Unknown stays
        # unknown, never 0.
        swing, swing_evidence, swing_error = preplant_swing(
            {pid: {'team_num': side} for pid, side in sides.items()}, live_events, rid)
        evidence.extend(swing_evidence)
        for pid in membership:
            if swing is not None:
                bump(pid, sides[pid], 'swing_points', swing.get(pid, 0))
                bump(pid, sides[pid], 'swing_rounds')
            else:
                bump(pid, sides[pid], 'swing_unknown')

        # Round evidence values are the raw counters for this player and round.
        for pid in sorted(membership):
            team = sides[pid]
            kills = sum(1 for e in enemy_deaths if str(e.get('attacker_steamid')) == pid)
            deaths_n = sum(1 for e in deaths if str(e.get('user_steamid')) == pid)
            assists = sum(1 for e in enemy_deaths if str(e.get('assister_steamid')) == pid
                          and pid not in (str(e.get('attacker_steamid')), str(e.get('user_steamid')))
                          and sides.get(str(e.get('attacker_steamid'))) == team)
            values = {
                'team': team, 'team_name': round_team_names.get(str(team)),
                'winner_side': r.get('winner'), 'winner_clan': r.get('winner_clan'),
                'kills': kills, 'deaths': deaths_n, 'assists': assists,
                'damage_dealt': None if pid in missing_damage else damage_by_player.get(pid, 0),
                'damage_taken': sum((e.get('dmg_health') or 0) for e in hurts
                                    if str(e.get('user_steamid')) == pid and isinstance(e.get('dmg_health'), (int, float))),
                'multi_kill': int(kills >= 2), 'kast': 0,
                'traded': int(pid in traded_victims),
                'first_contact_seconds': ((first_tick_by_player.get(pid) - int(r['live_tick'])) * dt
                                          if pid in first_tick_by_player else None),
                'first_contact_order': next((v[3] for v in round_values if v[0] == 'first_order' and v[1] == rid and v[2] == pid), None),
                'swing_computed': swing is not None,
            }
            alive_at_end = False if pid in death_by_victim else end_alive.get(pid)
            survival = None if alive_at_end is None else int(bool(alive_at_end))
            kast = 1 if kills or assists or pid in traded_victims else survival
            values.update(survived=survival, kast=kast)
            if kast is None or pid in missing_damage:
                bump(pid, team, 'rating_unknown_rounds')
            values['round_id'] = rid
            round_values.append(('round', rid, pid, values))
            evidence.append({'evidence_id': f'ability:{rid}:{pid}', 'round_id': rid, 'player_id': pid,
                             'tick': int(r['live_tick']), 'end_tick': int(r.get('end_tick') or r['live_tick']),
                             'team': team, 'team_name': round_team_names.get(str(team)),
                             'winner_side': r.get('winner'), 'winner_clan': r.get('winner_clan'),
                             'kind': 'ability_round', 'values': values,
                             'event_refs': [e.get('event_id') for e in deaths if pid in (str(e.get('user_steamid')), str(e.get('attacker_steamid')))][:64],
                             'quality': 'derived',
                             'raw_field_paths': ['round_start', 'round_end', 'round_freeze_end', 'player_death',
                                                 'player_hurt', 'grenade_thrown', 'bomb_planted', 'active_weapon_name', 'team_num'],
                             'reason': '该回合的实际 roster、事件、伤害、下包和存活状态进入能力分子/分母；同 tick 顺序不明处保守处理',
                             'limitations': ['原始伤害可能含过量伤害', '首战顺序同 tick 不唯一时不计', '没有距离/视线/经济基线']})
        round_meta.append({'round_id': rid, 'team_names': round_team_names, 'winner_side': r.get('winner'),
                           'winner_clan': r.get('winner_clan'), 'swing_computed': swing is not None})
    for kind, rid, pid, values in round_values:
        if kind != 'round':
            continue
        team = values['team']
        if values['kast'] == 1:
            bump(pid, team, 'kast_rounds')
        if values['kills'] > 0:
            bump(pid, team, 'rounds_with_kill')
        if values['kills'] >= 2:
            bump(pid, team, 'multi_kill_rounds')

    # Attach round-level counters to counters for ratio construction. Counters
    # already contain kills/deaths/assists/damage. Add no duplicate quantities.
    metrics = []
    limitations = [
        '只使用完整正式回合的 live 事件和实际 roster；热身的回合不计。',
        '伤害使用 player_hurt 原始值，可能包含过量伤害；不是有效伤害。',
        '首次交战顺序在同 tick 并列时不生成序号；不推测事件内部顺序。',
        '补枪机会定义为队友死亡瞬间仍存活的队友；不验证距离、视线或可击杀性。',
        '狙击武器使用逐 tick 的 active_weapon_name 观测，任意 live tick 持有即计该回合。',
        '道具投出是事件计数，不证明有效道具或战术价值。',
    ]
    for (pid, side), c in sorted(counters.items(), key=lambda kv: (kv[0][0], -1 if kv[0][1] is None else kv[0][1])):
        if c['rounds'] == 0:
            continue
        refs = [e['evidence_id'] for e in evidence if e.get('player_id') == pid and (side is None or e.get('team') == side)]
        r = c['rounds']
        # Firepower
        add_metric(metrics, c, pid, side, 'kills_per_round', ratio(c['kills'], r), unit='per_round', n=c['kills'], d=r,
                   evidence=refs, method='对敌击杀 / 参与回合')
        add_metric(metrics, c, pid, side, 'kill_diff_per_round', ratio(c['kills'] - c['deaths'], r), unit='per_round',
                   n=c['kills'] - c['deaths'], d=r, evidence=refs,
                   method='(对敌击杀 - 死亡) / 参与完整正式回合；负数表示死亡更多')
        add_metric(metrics, c, pid, side, 'kills_per_win_round', ratio(c['kills_in_wins'], c['wins']), unit='per_round',
                   n=c['kills_in_wins'], d=c['wins'], evidence=refs, method='获胜回合中的击杀 / 获胜回合',
                   limitations=['获胜回合分母为 0 时不计算'])
        add_metric(metrics, c, pid, side, 'damage_diff_per_round', ratio(c['damage_dealt'] - c['damage_taken'], r),
                   unit='hp/round', n=c['damage_dealt'] - c['damage_taken'], d=r, evidence=refs,
                   method='(对敌原始伤害 − 受到伤害) / 参与回合；低值可能来自被压制或保存')
        add_metric(metrics, c, pid, side, 'rounds_with_kill_share', ratio(c['rounds_with_kill'], r), 'ratio',
                   n=c['rounds_with_kill'], d=r, evidence=refs, method='至少 1 次对敌击杀的回合 / 参与回合')
        add_metric(metrics, c, pid, side, 'multi_kill_round_share', ratio(c['multi_kill_rounds'], r), 'ratio',
                   n=c['multi_kill_rounds'], d=r, evidence=refs, method='至少 2 次对敌击杀的回合 / 参与回合')
        # Entrying / Trading
        add_metric(metrics, c, pid, side, 'tradeable_deaths_per_round', ratio(c['tradeable_deaths'], r), unit='per_round',
                   n=c['tradeable_deaths'], d=r, evidence=refs, method='死亡瞬间至少一名队友仍存活 / 参与回合')
        add_metric(metrics, c, pid, side, 'deaths_traded_share', ratio(c['deaths_traded'], c['deaths']), 'ratio',
                   n=c['deaths_traded'], d=c['deaths'], evidence=refs, method='5 秒内被队友击杀击杀者的死亡 / 死亡')
        add_metric(metrics, c, pid, side, 'opening_deaths_traded_share', ratio(c['opening_deaths_traded'], c['opening_deaths']), 'ratio',
                   n=c['opening_deaths_traded'], d=c['opening_deaths'], evidence=refs, method='首死中 5 秒内被补掉的次数 / 首死次数')
        add_metric(metrics, c, pid, side, 'trade_opportunities_per_round', ratio(c['trade_opportunities'], r), unit='per_round',
                   n=c['trade_opportunities'], d=r, evidence=refs, method='队友死亡时该玩家仍存活的次数 / 参与回合')
        add_metric(metrics, c, pid, side, 'trade_kills_per_round', ratio(c['trade_kills'], r), unit='per_round',
                   n=c['trade_kills'], d=r, evidence=refs, method='5 秒内击杀刚击杀队友的敌人 / 参与回合')
        add_metric(metrics, c, pid, side, 'assisted_kills_per_round', ratio(c['assisted_kills'], r), unit='per_round',
                   n=c['assisted_kills'], d=r, evidence=refs, method='游戏 player_death.assister_steamid 助攻 / 参与回合')
        # Opening
        add_metric(metrics, c, pid, side, 'opening_attempt_share', ratio(c['opening_attempts'], r), 'ratio',
                   n=c['opening_attempts'], d=r, evidence=refs, method='参与本回合首个对敌击杀（击杀或死亡）的回合 / 参与回合',
                   unknown=opening_unknown)
        add_metric(metrics, c, pid, side, 'opening_kill_share', ratio(c['opening_kills'], c['opening_attempts']), 'ratio',
                   n=c['opening_kills'], d=c['opening_attempts'], evidence=refs, method='首杀 / 首杀尝试')
        # Side scopes only use the rounds the player actually played on that side.
        side_rounds = {v[1] for v in round_values if v[0] == 'round' and v[2] == pid
                       and (side not in (2, 3) or v[3].get('team') == side)}
        contact_values = [v[3] for v in round_values if v[0] == 'first_order' and v[2] == pid and v[1] in side_rounds]
        first_time_values = [v for v in round_values if v[0] == 'round' and v[2] == pid and v[1] in side_rounds]
        add_metric(metrics, c, pid, side, 'first_contact_time_median', median([v[3].get('first_contact_seconds') for v in first_time_values if isinstance(v[3].get('first_contact_seconds'), (int, float))]),
                   unit='seconds', n=None, d=None, evidence=refs, aggregation='median',
                   unknown=c['first_contact_unknown'], method='从 freeze end 到该玩家首次参与对敌伤害/击杀的中位秒数')
        add_metric(metrics, c, pid, side, 'first_contact_order_p50', median(contact_values), unit='ordinal',
                   n=None, d=None, evidence=refs, aggregation='median',
                   unknown=max(0, c['first_contact_rounds'] - c['first_contact_order_rounds']),
                   method='该玩家在队内首次交战时间的顺序（1 最早）；同 tick 并列的回合不计')
        # Closing
        add_metric(metrics, c, pid, side, 'time_alive_per_round', ratio(c['time_alive_seconds'], r), unit='seconds',
                   n=c['time_alive_seconds'], d=r, evidence=refs, method='从 freeze end 到死亡或回合结束的秒数 / 参与回合')
        add_metric(metrics, c, pid, side, 'alive_post_plant_share', ratio(c['alive_at_plant'], c['plant_rounds']), 'ratio',
                   n=c['alive_at_plant'], d=c['plant_rounds'], evidence=refs,
                   unknown=c['plant_state_unknown'], method='下包 tick 仍存活的回合 / 有下包的参与回合')
        add_metric(metrics, c, pid, side, 'last_alive_share', ratio(c['last_alive_rounds'], r), 'ratio',
                   n=c['last_alive_rounds'], d=r, evidence=refs, method='队友全部阵亡后仍存活的回合 / 参与回合')
        add_metric(metrics, c, pid, side, 'clutch_attempts_per_round', ratio(c['clutch_attempts'], r), unit='per_round',
                   n=c['clutch_attempts'], d=r, evidence=refs, method='1vN 局面次数 / 参与回合')
        add_metric(metrics, c, pid, side, 'clutch_win_share', ratio(c['clutch_wins'], c['clutch_attempts']), 'ratio',
                   n=c['clutch_wins'], d=c['clutch_attempts'], evidence=refs, method='赢下 1vN 局面 / 1vN 局面')
        # Sniping
        add_metric(metrics, c, pid, side, 'sniper_round_share', ratio(c['sniper_rounds'], r), 'ratio',
                   n=c['sniper_rounds'], d=r, evidence=refs, method='本回合持有 AWP/SSG08 的回合 / 参与回合')
        add_metric(metrics, c, pid, side, 'sniper_kills_per_round', ratio(c['sniper_kills'], r), unit='per_round',
                   n=c['sniper_kills'], d=r, evidence=refs, method='AWP/SSG08 击杀 / 参与回合')
        add_metric(metrics, c, pid, side, 'awp_round_share', ratio(c['awp_rounds'], r), 'ratio',
                   n=c['awp_rounds'], d=r, evidence=refs, method='本回合持有 AWP / 参与回合')
        add_metric(metrics, c, pid, side, 'awp_kills_per_round', ratio(c['awp_kills'], r), unit='per_round',
                   n=c['awp_kills'], d=r, evidence=refs, method='AWP 击杀 / 参与回合')
        for row in metrics[-4:]:
            count_key = {'sniper_round_share':'sniper_weapon_unknown', 'awp_round_share':'awp_weapon_unknown'}.get(row['metric_id'])
            if count_key and c[count_key]:
                row.update(value=None, numerator=None, quality='unknown', unknown_count=c[count_key],
                           evaluated_count=r-c[count_key], coverage=(r-c[count_key])/r)
        # Utility
        for key, mid in [('smokes', 'smokes_per_round'), ('flashbangs', 'flashbangs_per_round'),
                         ('molotovs', 'molotovs_per_round'), ('hes', 'he_per_round')]:
            add_metric(metrics, c, pid, side, mid, ratio(c[key], r), unit='per_round', n=c[key], d=r,
                       evidence=refs, method='对应 grenade_thrown 事件 / 参与回合')
        add_metric(metrics, c, pid, side, 'utility_damage_per_round', ratio(c['utility_damage'], r), unit='hp/round',
                   n=c['utility_damage'], d=r, evidence=refs, method='手雷/燃烧原始伤害 / 参与回合')
        # Rating / Swing
        inventory = ctx.meta.get('event_inventory') or {}
        if inventory.get('extraction_complete'):
            returned = inventory.get('returned', [])
            c['kills_known'] = 'player_death' in returned
            c['damage_known'] = 'player_hurt' in returned
        rating = rating_estimate(c)
        add_metric(metrics, c, pid, side, 'rating_estimate', rating, unit='index',
                   n=None, d=None, eligible=r, evidence=refs, quality='estimated' if rating is not None else 'unknown',
                   unknown=c['rating_unknown_rounds'] if c['kills_known'] and c['damage_known'] else r,
                   aggregation='weighted_mean',
                   method='Dave community Rating 2.0 regression; KAST local; ADR raw; match aggregate is a mean weighted by participated rounds (not a synthetic ratio)',
                   limitations=['非 HLTV 官方评分；公式未公开完整 HLTV 2.0/2.1/3.0；ADR 含过量伤害'])
        add_metric(metrics, c, pid, side, 'round_swing', ratio(c['swing_points'], c['swing_rounds']), unit='pp/round',
                   n=c['swing_points'], d=c['swing_rounds'], eligible=r, unknown=c['swing_unknown'],
                   quality='estimated' if c['swing_rounds'] else 'unknown', evidence=refs,
                   method='preplant-fair-duel-v1：下包前每次对枪 50/50 的消除概率变化，单位百分点/回合',
                   limitations=['实验估算，不是 HLTV Round Swing；不含地图、经济、装备、伤害和助攻'])

    # Awards use Both-side metrics only; missing inputs are excluded, ties kept.
    for m in metrics:
        if m.get('value') is None and m.get('denominator') == 0:
            m['quality'] = 'unknown'
            m['limitations'] = list(m.get('limitations') or []) + ['零分母：不能算成 0']
    inventory = ctx.meta.get('event_inventory')
    if inventory is not None and (not inventory.get('extraction_complete') or
                                  'grenade_thrown' not in inventory.get('available', [])):
        for m in metrics:
            if m['metric_id'] in ('smokes_per_round', 'flashbangs_per_round', 'molotovs_per_round', 'he_per_round'):
                m.update(value=None, numerator=None, quality='unknown', evaluated_count=0,
                         unknown_count=m['eligible_count'], coverage=0 if m['eligible_count'] else None)
                m['limitations'] = list(m.get('limitations') or []) + ['缺少完整 grenade_thrown 事件流，投掷数量未知，不补零']

    awards_by_side = {name: rank_awards(metrics, team) for name, team in [('both', None), ('T', 2), ('CT', 3)]}
    awards = awards_by_side['both']

    status = 'partial' if excluded or any(m.get('quality') == 'unknown' for m in metrics) else 'succeeded'
    details = {
        'version': VERSION, 'side_support': {'supported': True, 'teams': [2, 3],
                                              'basis': 'observed_round_roster', 'reason': None},
        'awards': awards, 'awards_by_side': awards_by_side, 'team_names_by_round': team_names, 'excluded_rounds': dict(excluded),
        'limitations': limitations, 'metric_groups': [
            {'id': 'firepower', 'title_zh': '火力', 'title_en': 'Firepower',
             'metric_ids': ['kills_per_round', 'kill_diff_per_round', 'kills_per_win_round', 'damage_diff_per_round', 'rounds_with_kill_share', 'multi_kill_round_share']},
            {'id': 'entrying', 'title_zh': '突破', 'title_en': 'Entrying',
             'metric_ids': ['tradeable_deaths_per_round', 'deaths_traded_share', 'opening_deaths_traded_share']},
            {'id': 'trading', 'title_zh': '补枪', 'title_en': 'Trading',
             'metric_ids': ['trade_opportunities_per_round', 'trade_kills_per_round', 'assisted_kills_per_round']},
            {'id': 'opening', 'title_zh': '首杀', 'title_en': 'Opening',
             'metric_ids': ['opening_attempt_share', 'opening_kill_share', 'first_contact_time_median', 'first_contact_order_p50']},
            {'id': 'closing', 'title_zh': '残局', 'title_en': 'Closing',
             'metric_ids': ['time_alive_per_round', 'alive_post_plant_share', 'last_alive_share', 'clutch_attempts_per_round', 'clutch_win_share']},
            {'id': 'sniping', 'title_zh': '狙击', 'title_en': 'Sniping',
             'metric_ids': ['sniper_round_share', 'sniper_kills_per_round', 'awp_round_share', 'awp_kills_per_round']},
            {'id': 'utility', 'title_zh': '道具', 'title_en': 'Utility',
             'metric_ids': ['smokes_per_round', 'flashbangs_per_round', 'molotovs_per_round', 'he_per_round', 'utility_damage_per_round']},
            {'id': 'rating', 'title_zh': '评分', 'title_en': 'Rating & Swing',
             'metric_ids': ['rating_estimate', 'round_swing']},
        ],
        'formulas': {
            'rating': {'id': 'dave-rating-2.0-estimate', 'official': False, 'version': '1.0.0',
                       'formula': 'impact = 2.13*KPR + 0.42*(assists/rounds) - 0.41; rating = 0.0073*(KAST*100) + 0.3591*KPR - 0.5329*DPR + 0.2372*impact + 0.0032*ADR + 0.1587',
                       'sources': ['https://dave.xn--tckwe/posts/reverse-engineering-hltv-rating/',
                                   'https://www.hltv.org/news/42485/introducing-rating-30',
                                   'https://www.hltv.org/news/43047/rating-30-adjustments-go-live',
                                   'https://www.hltv.org/news/45596/rating-30-receives-small-accuracy-improvements']},
            'swing': {'id': 'preplant-fair-duel-v1', 'experimental': True,
                      'formula': 'mean signed 50/50 elimination-probability change before plant, percentage points per computable round'},
            'awards': {'id': 'app-rating-swing-mvp-v1', 'weights': {'rating': 0.65, 'swing': 0.35}, 'official': False},
        },
    }
    return {'status': status, 'metrics': metrics, 'evidence': evidence, 'details': details}


def rank_awards(metrics, side=None):
    players = sorted({m['scope']['player_id'] for m in metrics if m['scope'].get('player_id')})
    inputs = {}
    for pid in players:
        metric_map = {(m['metric_id'], m['scope'].get('team')): m for m in metrics if m['scope'].get('player_id') == pid}
        rating = metric_map.get(('rating_estimate', side), {}).get('value')
        swing = metric_map.get(('round_swing', side), {}).get('value')
        inputs[pid] = {'rating': rating, 'swing': swing}
    valid = {pid: v for pid, v in inputs.items() if all(isinstance(x, (int, float)) and math.isfinite(x) for x in v.values())}
    awards = {'mvp': [], 'liability': [], 'excluded': [], 'weights': {'rating': 0.65, 'swing': 0.35},
              'normalization': 'min-max across players with both inputs; constant range = 0.5',
              'rule_id': 'app-rating-swing-mvp-v1',
              'scope': 'both' if side is None else 'T' if side == 2 else 'CT',
              'basis': 'Rating 2.0 community estimate + experimental pre-plant Swing',
              'source': 'application rule, not an official HLTV MVP'}
    for pid, v in inputs.items():
        if pid not in valid:
            missing = [k for k, x in v.items() if not isinstance(x, (int, float)) or not math.isfinite(x)]
            awards['excluded'].append({'player_id': pid, 'missing': missing,
                                       'reason': '缺少完整的 Rating 或 Swing 输入，不参与排名'})
    if valid:
        rv = [v['rating'] for v in valid.values()]
        sv = [v['swing'] for v in valid.values()]
        def norm(x, values):
            lo, hi = min(values), max(values)
            return 0.5 if hi == lo else (x - lo) / (hi - lo)
        ranked = []
        for pid, v in valid.items():
            score = 0.65 * norm(v['rating'], rv) + 0.35 * norm(v['swing'], sv)
            ranked.append((score, pid, v))
        ranked.sort(key=lambda x: (-x[0], x[1]))
        top_score = ranked[0][0]
        low_score = ranked[-1][0]
        # Tolerance only removes floating-point noise; genuine equal scores tie.
        awards['mvp'] = [{'player_id': pid, 'score': round(score, 6), **v} for score, pid, v in ranked if abs(score - top_score) < 1e-9]
        awards['liability'] = [{'player_id': pid, 'score': round(score, 6), **v} for score, pid, v in ranked if abs(score - low_score) < 1e-9]
        awards['ranking'] = [{'player_id': pid, 'score': round(score, 6), **v} for score, pid, v in ranked]

    return awards

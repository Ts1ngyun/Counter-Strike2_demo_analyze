from collections import defaultdict
import math


def round_method(seconds):
    prefix = '参与分母：freeze_end 的存活正式 T/CT 玩家；完整回合；'
    if seconds is None:
        return prefix + 'KAST_local 的补枪时限未记录'
    label = int(seconds) if isinstance(seconds, float) and seconds.is_integer() else seconds
    return prefix + f'KAST_local=对敌击杀/对敌助攻/存活/{label} 秒内队友补掉击杀者之一'


def _window(snapshot, fallback):
    value = (snapshot or {}).get('trade_seconds', fallback)
    return value if type(value) in (int, float) and 0 <= value <= 15 else None


def project_round_evidence(basic, config, tick_seconds):
    """Attach a recorded trade only when both deaths and their players can be verified."""
    rows = basic.get('evidence')
    if not rows:
        return basic
    details = basic.get('details') or {}
    duels = defaultdict(list)
    for kill in (details.get('highlights') or {}).get('duels', []):
        if type(kill.get('tick')) is int and kill.get('attacker_id') and kill.get('victim_id'):
            duels[kill.get('round_id')].append(kill)
    sides = {(r.get('round_id'), r.get('player_id')): r.get('team') for r in details.get('round_stats', [])}
    interval = type(tick_seconds) in (int, float) and math.isfinite(tick_seconds) and tick_seconds > 0
    saved = _window(config, None)
    projected = []
    for row in rows:
        if row.get('kind') != 'round_stats':
            projected.append(row)
            continue
        seconds = _window(row.get('parameter_snapshot'), saved)
        item = {**row, 'reason': round_method(seconds)}
        rid, victim = row.get('round_id'), row.get('player_id')
        team = sides.get((rid, victim))
        if (row.get('values') or {}).get('traded') and interval and seconds is not None and team in (2, 3):
            kills = duels[rid]
            opponent_team = 3 if team == 2 else 2
            pairs = [(death['tick'], trade['tick']) for death in kills if death['victim_id'] == victim
                     and sides.get((rid, death['attacker_id'])) == opponent_team
                     for trade in kills if trade['victim_id'] == death['attacker_id']
                     and trade['attacker_id'] != victim and sides.get((rid, trade['attacker_id'])) == team
                     and 0 < (trade['tick'] - death['tick']) * tick_seconds <= seconds]
            if pairs:
                death_tick, trade_tick = min(pairs)
                item['trade_clip'] = {'death_tick': death_tick, 'trade_tick': trade_tick,
                                      'seconds': (trade_tick - death_tick) * tick_seconds}
        projected.append(item)
    return {**basic, 'evidence': projected}

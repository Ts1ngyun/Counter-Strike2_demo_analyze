"""Match-level classification from recorded weapon events.

A melee-only match ("拼刀局") is one where every recorded attack and kill used a
melee weapon. Such matches stay viewable, but are excluded from personal
archives and multi-match aggregation because their shooting, utility and
round statistics are not comparable with normal matches.
"""
from functools import lru_cache
from pathlib import Path

VERSION = '1'
MELEE_EXACT = {'melee', 'fists', 'axe', 'hammer', 'spanner', 'knifegg'}
# Not evidence either way: utility, bomb and environment damage.
NEUTRAL = {'', 'hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'decoy', 'inferno',
           'c4', 'planted_c4', 'world', 'worldspawn', 'trigger_hurt', 'point_hurt', 'env_fire', 'healthshot'}
ATTACK_EVENTS = ('weapon_fire', 'player_hurt', 'player_death')


def weapon_kind(name):
    """melee / neutral / firearm. Unknown names count as firearm so we never exclude by mistake."""
    if name is None or name != name:  # None or NaN
        return 'neutral'
    name = str(name).strip().lower()
    if name.startswith('weapon_'):
        name = name[len('weapon_'):]
    if name in NEUTRAL:
        return 'neutral'
    if name in MELEE_EXACT or name.startswith('knife') or name.startswith('bayonet') or name.endswith('_bayonet'):
        return 'melee'
    return 'firearm'


def classify_events(events, rounds):
    """events/rounds are lists of dicts as stored in the facts tables."""
    attacks = [e for e in events if e.get('event_name') in ATTACK_EVENTS]
    scope = 'live_rounds'
    selected = [e for e in attacks if e.get('in_live_round') in (True, 1)]
    if not selected:
        # No official rounds (e.g. casual knife servers): use everything except warmup.
        warmup = {r['round_id'] for r in rounds if r.get('phase') == 'warmup'}
        selected = [e for e in attacks if e.get('round_id') not in warmup]
        scope = 'non_warmup'
    counts = {'melee': 0, 'firearm': 0, 'neutral': 0}
    melee_kills = 0
    firearm_weapons = set()
    for e in selected:
        kind = weapon_kind(e.get('weapon'))
        counts[kind] += 1
        if kind == 'melee' and e['event_name'] == 'player_death':
            melee_kills += 1
        if kind == 'firearm':
            firearm_weapons.add(str(e.get('weapon')))
    melee_only = melee_kills > 0 and counts['firearm'] == 0
    if melee_only:
        reason = f'全部 {melee_kills} 次击杀与所有攻击记录均为近战武器，判定为拼刀局；可查看，不录入存档与合并统计'
    elif counts['firearm'] or melee_kills:
        reason = '存在枪械攻击记录，按普通对局处理'
    else:
        reason = '没有可用的攻击记录，无法判断对局类型'
    return {'kind': 'melee_only' if melee_only else 'standard' if counts['firearm'] else 'unknown',
            'excluded': melee_only, 'reason': reason, 'scope': scope, 'melee_kills': melee_kills,
            'attack_events': counts, 'firearm_examples': sorted(firearm_weapons)[:5], 'version': VERSION}


def classify_context(context):
    events = context.query('events')
    columns = [c for c in ('event_name', 'weapon', 'in_live_round', 'round_id') if c in events.columns]
    rows = events[columns].to_dict('records') if len(events) else []
    return classify_events(rows, context.rounds())


def classification_of(result):
    """Stored classification, or computed from cached facts for results made before this check."""
    stored = result.get('match_classification')
    if stored and stored.get('version') == VERSION:
        return stored
    facts = result.get('facts_path')
    if facts and (Path(facts) / 'demos.json').exists():
        try:
            return _classify_facts(str(facts))
        except Exception:
            pass
    return {'kind': 'unknown', 'excluded': False, 'reason': '旧结果且事实缓存不可用，未判断对局类型', 'version': VERSION}


@lru_cache(maxsize=32)
def _classify_facts(facts):
    from .context import AnalysisContext
    return classify_context(AnalysisContext(facts))

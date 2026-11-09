"""Conservative archive eligibility, also applicable to historical snapshots."""


def knife_only(result):
    rounds = result.get('rounds') or []
    candidates = [r for r in rounds if r.get('phase') not in ('warmup', 'restart')]
    return bool(candidates) and all(
        r.get('phase') == 'knife' or (
            (r.get('melee_attack_events') or 0) > 0
            and r.get('firearm_attack_events') == 0
        ) for r in candidates)

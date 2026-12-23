"""Within-match, round-weighted descriptive indices. No external calibration."""
from collections import defaultdict
from math import fsum, sqrt

from ...core.common import metric

VERSION = "lab-relative-v1"
COMPONENTS = {
    "lab_kill_rating": "kpr",
    "lab_damage_rating": "adr_raw",
    "lab_survival_rating": "survival_rate",
    "lab_kast_rating": "kast_local",
    "lab_multi_kill_rating": "multi_kill_rate",
    "lab_swing_rating": "round_swing",
}


def relative_ratings(metrics):
    cohorts = defaultdict(lambda: defaultdict(dict))
    inputs = set(COMPONENTS.values()) | {"participated_rounds"}
    for row in metrics:
        scope = row["scope"]
        if set(scope) in ({"player_id"}, {"player_id", "team"}) and row["metric_id"] in inputs:
            cohorts[scope.get("team")][scope["player_id"]][row["metric_id"]] = row

    output = []
    for players in cohorts.values():
        components = defaultdict(list)
        for name, source in COMPONENTS.items():
            reference = []
            for data in players.values():
                raw = data[source]
                if raw["value"] is not None and raw["unknown_count"] == 0:
                    reference.append((raw["value"], data["participated_rounds"]["value"]))
            weight = sum(n for _, n in reference)
            mean = fsum(x*n for x, n in reference)/weight if weight else None
            sd = sqrt(fsum(n*(x-mean)**2 for x, n in reference)/weight) if weight else None
            for pid, data in players.items():
                raw = data[source]
                x = raw["value"]
                value = None
                if len(reference) >= 2 and x is not None and raw["unknown_count"] == 0:
                    value = 1.0 if sd < 1e-12 else 1.0 + 0.2*(x-mean)/sd
                result = metric("basic_stats", name, value, raw["scope"], "index",
                                eligible=raw["eligible_count"], evaluated_count=raw["evaluated_count"],
                                unknown=raw["unknown_count"], sample_unit=raw["sample_unit"],
                                quality="unknown" if value is None else "estimated",
                                method="1 + 0.2 × (x − μ) / σ", evidence=raw["evidence_refs"],
                                model_version=VERSION, source_metric=source, raw_value=x,
                                reference_mean=mean, reference_sd=sd, reference_players=len(reference))
                result["aggregation"] = "weighted_mean"
                result["aggregation_weight"] = data["participated_rounds"]["value"]
                components[pid].append(result)
                output.append(result)
        for rows in components.values():
            available = [r["value"] for r in rows if r["value"] is not None]
            value = fsum(available)/6 if len(available) == 6 else None
            result = metric("basic_stats", "lab_rating_3_raw", value, rows[0]["scope"], "index",
                            eligible=6, evaluated_count=len(available), unknown=6-len(available),
                            sample_unit="dimension", quality="unknown" if value is None else "estimated",
                            method="Mean of six complete within-match indices", model_version=VERSION,
                            evidence=list(dict.fromkeys(ref for r in rows for ref in r["evidence_refs"])),
                            limitations=["同场相对指数；未作经济校准，下包前理论 Swing。"])
            result["aggregation"] = "weighted_mean"
            result["aggregation_weight"] = rows[0]["aggregation_weight"]
            output.append(result)
    return output

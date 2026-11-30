"""CPU-only research model. Input is a point-in-time state, outcome is a separate label."""
import math
from collections import defaultdict
from dataclasses import dataclass

VERSION = "lab-phase-alive-v1"


@dataclass(frozen=True)
class State:
    planted: bool
    ct: int
    t: int

    def __post_init__(self):
        if type(self.planted) is not bool or any(type(n) is not int or not 0 <= n <= 5 for n in (self.ct, self.t)):
            raise ValueError("Invalid 5v5 snapshot")

    @property
    def key(self):
        return f"{int(self.planted)}/{self.ct}/{self.t}"


def fit(rounds):
    # Each round contributes one equivalent observation split over all its states.
    total = wins = 0
    phase = defaultdict(lambda: [0.0, 0.0])
    cell = defaultdict(lambda: [0.0, 0.0])
    for outcome, states in rounds:
        if outcome not in (0, 1) or not states:
            raise ValueError("Expected a binary outcome and at least one observed state")
        total += 1
        wins += outcome
        for state in states:
            for counts in (phase[str(int(state.planted))], cell[state.key]):
                counts[0] += outcome/len(states)
                counts[1] += 1/len(states)
    if total == 0:
        raise ValueError("No training rounds")
    return dict(version=VERSION, global_ct=(wins+1)/(total+2), strength=4,
                rounds=total, phase=dict(phase), cell=dict(cell))


def probabilities(model, state):
    if state.ct == 0 and state.t == 0 and not state.planted:
        raise ValueError("Simultaneous elimination needs an observed decision")
    if state.ct == 0:
        return {"CT": 0.0, "T": 1.0}
    if state.t == 0 and not state.planted:
        return {"CT": 1.0, "T": 0.0}
    prior = model["global_ct"]
    for table, key in (("phase", str(int(state.planted))), ("cell", state.key)):
        wins, weight = model[table].get(key, (0, 0))
        prior = (wins + model["strength"]*prior)/(weight + model["strength"])
    return {"CT": prior, "T": 1-prior}


def kill_credit(delta_for_attacker, *, planted, seconds_left=None, kit=None, defusing=None, seconds_bounds=None):
    """Signed model residual remains visible even when player attribution is unsupported."""
    if planted and defusing is not True:
        bounds = seconds_bounds if seconds_bounds is not None else (seconds_left, seconds_left)
        if any(x is None or not math.isfinite(x) or x < 0 for x in bounds) or bounds[0] > bounds[1]:
            return None, delta_for_attacker, "unknown_defuse_window"
        minimum = 10 if kit is False else 5
        maximum = 5 if kit is True else 10
        if bounds[1] < minimum and defusing is False:
            return 0.0, delta_for_attacker, "bomb_too_late"
        if bounds[0] < maximum:
            return None, delta_for_attacker, "unknown_defuse_window"
    credit = max(0.0, delta_for_attacker)
    return credit, delta_for_attacker-credit, "enemy_kill" if credit else "nonpositive_model_delta"


def calibration(predictions):
    """Tuples of (CT probability, CT outcome, sample weight), with fixed decile bins."""
    bins = [[0, 0.0, 0.0, 0.0] for _ in range(10)]
    brier = loss = weight = 0.0
    for p, y, w in predictions:
        if not 0 <= p <= 1 or y not in (0, 1) or not math.isfinite(w) or w <= 0:
            raise ValueError("Invalid probability observation")
        b = bins[min(9, int(p*10))]
        b[0] += 1
        b[1] += w
        b[2] += w*p
        b[3] += w*y
        weight += w
        brier += w*(p-y)**2
        loss -= w*math.log(max(1e-15, p if y else 1-p))
    if not weight:
        return None
    curve = [dict(lower=i/10, upper=(i+1)/10, samples=n, weight=w, predicted=wp/w, observed=wy/w)
             for i, (n,w,wp,wy) in enumerate(bins) if n]
    return dict(brier=brier/weight, log_loss=loss/weight,
                ece=sum(abs(b["predicted"]-b["observed"])*b["weight"] for b in curve)/weight,
                reliability=curve)

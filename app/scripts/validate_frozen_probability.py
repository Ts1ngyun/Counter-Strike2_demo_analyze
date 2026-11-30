"""Score a new cache with an existing, integrity-checked probability pilot artifact."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

from round_probability_study import extract
from backend.research.logistic_probability import VERSION as LOGISTIC_VERSION, logistic_probability
from backend.research.round_probability import VERSION, calibration, probabilities


def validate(model_file, facts, match_group):
    artifact = json.loads(Path(model_file).read_text())
    for key, checksum, version in (("model","model_sha256",VERSION),("logistic_model","logistic_sha256",LOGISTIC_VERSION)):
        encoded = json.dumps(artifact[key],sort_keys=True).encode()
        if hashlib.sha256(encoded).hexdigest() != artifact[checksum] or artifact[key]["version"] != version:
            raise ValueError("Unsupported model or incorrect parameter checksum")
    manifest, rounds = extract(facts)
    seen = [row for partition in artifact["dataset"].values() for row in partition]
    if any(row["hash"] == manifest["hash"] or row["match_group"] == match_group for row in seen):
        raise ValueError("External match overlaps previous data")
    if not rounds:
        raise ValueError("No eligible rounds")
    samples = defaultdict(list)
    for y,states in rounds:
        for state in states:
            estimates = {"empirical":probabilities(artifact["model"],state)["CT"],
                         "logistic":logistic_probability(artifact["logistic_model"],state),
                         "training_prior":artifact["model"]["global_ct"],"neutral":.5}
            for method,p in estimates.items():
                samples[method].append((p,y,1/len(states)))
    return dict(schema_version=1,match_group=match_group,dataset=manifest,
                model_sha256=artifact["model_sha256"],logistic_sha256=artifact["logistic_sha256"],
                metrics={key:calibration(rows) for key,rows in samples.items()})


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact")
    parser.add_argument("facts")
    parser.add_argument("match_group")
    a=parser.parse_args()
    print(json.dumps(validate(a.artifact,a.facts,a.match_group),indent=2,allow_nan=False))

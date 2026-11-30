"""Ridge logistic comparison for the phase/alive pilot, on CPU with NumPy."""
import numpy as np

VERSION = "lab-phase-alive-logistic-v1"
FEATURES = ("intercept", "ct_alive_minus_3_over_2", "t_alive_minus_3_over_2",
            "planted", "planted_x_ct", "planted_x_t")


def features(state):
    ct = (state.ct-3)/2
    t = (state.t-3)/2
    phase = int(state.planted)
    return (1.0, ct, t, phase, phase*ct, phase*t)


def likelihood_probability(logit):
    # exp(-logaddexp(0,-x)) avoids overflow for extreme logits.
    return np.exp(-np.logaddexp(0.0, -logit))


def fit_logistic(rounds):
    """Minimize round-weighted binary log loss plus 0.5 * ||beta||².

    The prespecified unit penalty includes the intercept, so even a single-class
    training set has a finite optimum. Nothing here examines validation data.
    """
    inputs, labels, weights = [], [], []
    for outcome, states in rounds:
        if outcome not in (0,1) or not states:
            raise ValueError("Expected binary outcome and observed states")
        inputs.extend(features(s) for s in states)
        labels.extend([outcome]*len(states))
        weights.extend([1/len(states)]*len(states))
    if not inputs:
        raise ValueError("No training snapshots")
    x = np.asarray(inputs, dtype=float)
    y = np.asarray(labels)
    w = np.asarray(weights)
    beta = np.zeros(len(FEATURES))
    penalty = np.eye(len(FEATURES))

    def objective(coef):
        logits = x @ coef
        return w @ (np.logaddexp(0,logits)-y*logits) + .5*(coef @ coef)

    for iteration in range(1,101):
        p = likelihood_probability(x @ beta)
        gradient = x.T @ (w*(p-y)) + beta
        if np.linalg.norm(gradient, ord=np.inf) < 1e-8:
            break
        hessian = (x.T*(w*p*(1-p))) @ x + penalty
        step = np.linalg.solve(hessian, gradient)
        before = objective(beta)
        scale = 1.0
        while objective(beta-scale*step) > before:
            scale *= .5
            if scale < 1e-12:
                raise ValueError("Ridge logistic line search failed")
        beta -= scale*step
    else:
        raise ValueError("Ridge logistic fit did not converge")
    return dict(version=VERSION, features=list(FEATURES), coefficients=beta.tolist(),
                ridge_lambda=1.0, iterations=iteration, snapshots=len(inputs), rounds=len(rounds))


def logistic_probability(model, state):
    if state.ct == 0 and state.t == 0 and not state.planted:
        raise ValueError("Simultaneous elimination needs an observed decision")
    if state.ct == 0:
        return 0.0
    if state.t == 0 and not state.planted:
        return 1.0
    return float(likelihood_probability(np.dot(model["coefficients"],features(state))))

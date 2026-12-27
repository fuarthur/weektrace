"""Fit each seven-day forecast from an isolated history prefix."""

from dataclasses import dataclass, replace

import numpy as np

from .data import Series

DAYS = 7
LAGS = 4
TEST_WEEKS = 6
WINDOWS = {"final": 0, "previous": TEST_WEEKS}
PENALTY = 0.1
METHODS = ("ridge", "repeat", "mean")


@dataclass(frozen=True)
class Prediction:
    module: str
    presentation: str
    origin: int
    day: int
    actual: int | None
    ridge: int
    repeat: int
    mean: int


def _features(window: np.ndarray) -> np.ndarray:
    recent = [window[-1, -3:].mean(), window[-1].mean(), window.mean()]
    counts = np.column_stack((window[::-1].T, np.tile(recent, (DAYS, 1))))
    return np.column_stack((np.log1p(counts), np.eye(DAYS)))


def _ridge(history: list[int]) -> list[int]:
    weeks = np.array(history[len(history) % DAYS :], dtype=float).reshape(-1, DAYS)
    x = np.vstack([_features(weeks[i - LAGS : i]) for i in range(LAGS, len(weeks))])
    future = _features(weeks[-LAGS:])
    center, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale < 1e-12] = 1
    x = (x - center) / scale
    y = np.log1p(weeks[LAGS:].ravel())
    penalty = PENALTY * len(y) * np.eye(x.shape[1])
    weights = np.linalg.solve(x.T @ x + penalty, x.T @ (y - y.mean()))
    log_counts = y.mean() + ((future - center) / scale) @ weights
    if not np.isfinite(log_counts).all() or np.any(log_counts > np.log1p(2**53 - 1)):
        raise ValueError("The fitted model extrapolated beyond the supported range.")
    return np.rint(np.maximum(0, np.expm1(log_counts))).astype(np.int64).tolist()


def _issue(key: tuple[str, str], history: list[int]) -> list[Prediction]:
    origin = len(history)
    previous = history[-DAYS:]
    average = round(sum(previous) / DAYS)
    return [
        Prediction(
            *key,
            origin,
            origin + offset,
            None,
            value,
            previous[offset],
            average,
        )
        for offset, value in enumerate(_ridge(history))
    ]


def forecast(runs: Series) -> list[Prediction]:
    """Predict the seven days after the final observation of each course run."""
    rows = []
    for key, counts in sorted(runs.items()):
        if len(counts) < DAYS * (LAGS + 1):
            raise ValueError(f"{' '.join(key)} needs at least 35 days for a forecast.")
        rows.extend(_issue(key, counts))
    return rows


def backtest(runs: Series, *, window: str = "final") -> list[Prediction]:
    """Replay one six-week window, updating only between weeks."""
    if window not in WINDOWS:
        raise ValueError("Choose final or previous.")
    rows = []
    required = DAYS * (LAGS + 1 + TEST_WEEKS + WINDOWS[window])
    for key, counts in sorted(runs.items()):
        if len(counts) < required:
            raise ValueError(
                f"{' '.join(key)} needs at least {required} days for this backtest."
            )
        end = len(counts) - len(counts) % DAYS - DAYS * WINDOWS[window]
        first = end - DAYS * TEST_WEEKS
        for origin in range(first, end, DAYS):
            predictions = _issue(key, counts[:origin])
            rows.extend(replace(row, actual=counts[row.day]) for row in predictions)
    return rows


def scores(rows: list[Prediction]) -> dict[str, dict[str, float | None]]:
    """Return MAE in daily clicks and WAPE as a fraction, or None for zero totals."""
    if not rows:
        raise ValueError("Scoring needs at least one observed day.")
    total = 0
    errors = dict.fromkeys(METHODS, 0)
    for row in rows:
        if row.actual is None:
            raise ValueError("Scoring needs an observed count for each day.")
        total += row.actual
        for name in METHODS:
            errors[name] += abs(getattr(row, name) - row.actual)
    return {
        name: {"mae": error / len(rows), "wape": error / total if total else None}
        for name, error in errors.items()
    }

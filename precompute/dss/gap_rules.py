"""DSS function 2 (Gap Grid): distance classes and the critical rule.

Pure Python (no numpy), so the rules can be unit-tested with any Python 3.
The web/API read the stored results; these rules are applied only here.
"""

# Class upper bounds in metres, upper bound included:
#   1: up to 600 m (also the few cells just outside the service area that
#      are < 400 m by network — the service area is roads within 400 m plus
#      a 100 m buffer, so it does not line up exactly with node distances)
#   2: > 600 to 800   3: > 800 to 1,200   4: > 1,200 to 2,000   5: > 2,000
CLASS_UPPER_BOUNDS_M = (600.0, 800.0, 1200.0, 2000.0)
FAR_CLASS_MIN = 4  # classes 4 and 5 are "> 1,200 m"


def distance_class(distance_m: float) -> int:
    """1..5 for a walking distance in metres (upper bound included)."""
    if distance_m != distance_m or distance_m < 0:  # NaN or negative
        raise ValueError(f'invalid distance: {distance_m!r}')
    for index, upper in enumerate(CLASS_UPPER_BOUNDS_M):
        if distance_m <= upper:
            return index + 1
    return 5


def percentile_linear(values, q: float) -> float:
    """The q-th percentile (0..100) with linear interpolation — the same as numpy's default."""
    data = sorted(values)
    if not data:
        raise ValueError('percentile of an empty list')
    if not 0 <= q <= 100:
        raise ValueError('q must be between 0 and 100')
    position = (len(data) - 1) * q / 100
    lower = int(position)
    upper = min(lower + 1, len(data) - 1)
    return data[lower] + (data[upper] - data[lower]) * (position - lower)


def critical_threshold(cells) -> float:
    """P75 of the population of the year's populated cells farther than 1,200 m (class >= 4).

    `cells` is an iterable of (distance_class, population). Returns 0.0 when
    there is no such cell (then nothing is critical, see is_critical)."""
    far = [population for cls, population in cells if cls >= FAR_CLASS_MIN and population > 0]
    return percentile_linear(far, 75) if far else 0.0


def is_critical(cls: int, population: float, p75: float) -> bool:
    """Critical = class >= 4 (> 1,200 m) AND population >= the year's P75 (inclusive), people > 0."""
    return cls >= FAR_CLASS_MIN and population > 0 and population >= p75

"""DSS function 5 rules — what changed since last year, split into OPS and population.

Plain Python (no packages), tested by test_change_rules.py. access_change.py
supplies, per sub-district, the population and the people inside the
sub-district's own clipped merged service area (the e08 overlay) for three
combinations: (SA_{Y-1}, POP_{Y-1}), (SA_Y, POP_{Y-1}) and (SA_Y, POP_Y).
"""
import math

# A sub-district is alerted when its people without access, as whole people, rose by at least this
# many from the previous year (server/src/dss.ts UNSERVED_RISE_ALERT has the same value; researcher-defined).
UNSERVED_RISE_ALERT = 500


def access_pct(total, inside):
    return inside / total * 100


def split_change(total_prev, inside_prev, inside_counterfactual, total_now, inside_now):
    """Counterfactual split of the change from Y-1 to Y.

    total_prev / inside_prev: POP_{Y-1} and the part inside SA_{Y-1}
    inside_counterfactual: POP_{Y-1} inside SA_Y (same total as total_prev)
    total_now / inside_now: POP_Y and the part inside SA_Y
    effect_ops = A(SA_Y, POP_{Y-1}) - A(SA_{Y-1}, POP_{Y-1});
    effect_population = A(SA_Y, POP_Y) - A(SA_Y, POP_{Y-1}); the same in people without access.
    """
    if total_prev <= 0 or total_now <= 0:
        raise ValueError('total population must be positive')
    access_prev = access_pct(total_prev, inside_prev)
    access_cf = access_pct(total_prev, inside_counterfactual)
    access_now = access_pct(total_now, inside_now)
    without_prev = total_prev - inside_prev
    without_cf = total_prev - inside_counterfactual
    without_now = total_now - inside_now
    return {
        'total_population_prev': total_prev,
        'total_population_now': total_now,
        'people_without_prev': without_prev,
        'people_without_counterfactual': without_cf,
        'people_without_now': without_now,
        'access_prev': access_prev,
        'access_counterfactual': access_cf,
        'access_now': access_now,
        'effect_ops': access_cf - access_prev,
        'effect_population': access_now - access_cf,
        'effect_ops_people': without_cf - without_prev,
        'effect_population_people': without_now - without_cf,
    }


def unserved_rise(people_without_prev, people_without_now):
    """The rise as shown: whole people now minus whole people before."""
    return round_half_up(people_without_now) - round_half_up(people_without_prev)


def is_alert(people_without_prev, people_without_now, threshold=UNSERVED_RISE_ALERT):
    return unserved_rise(people_without_prev, people_without_now) >= threshold


def round_half_up(value):
    """Whole people, halves away from zero (as JavaScript Math.round does for the positive counts shown)."""
    return int(math.floor(value + 0.5)) if value >= 0 else -int(math.floor(-value + 0.5))

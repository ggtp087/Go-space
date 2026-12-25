"""DSS function 3 rules — greedy maximal covering and the cumulative figures.

Plain Python (no packages), so the rules are tested by test_recommend_rules.py
without the QGIS environment. recommend.py supplies the geometry: a pick's gain
is the population of the still-uncovered area inside its service area.
"""
import heapq


def lazy_greedy(first_gains, current_gain, take, k):
    """Greedy maximal covering, picking up to k candidates.

    first_gains: [(candidate, gain on the starting state)], in a fixed order
    (ties are broken by this order, so a run is reproducible).
    current_gain(candidate): its gain on what is still uncovered now.
    take(candidate): marks its area as covered and returns the gain it had.

    Gains can only shrink as areas get covered, so a candidate whose gain was
    evaluated after the latest pick and is still the largest is the true best
    ("lazy" greedy: the same picks as re-evaluating everyone every round).
    Stops early when nothing more can be gained. Returns [(candidate, gain)].
    """
    heap = [(-gain, order, 0, cand) for order, (cand, gain) in enumerate(first_gains) if gain > 0]
    heapq.heapify(heap)
    picks = []
    while heap and len(picks) < k:
        neg_gain, order, stamp, cand = heapq.heappop(heap)
        if stamp != len(picks):
            gain = current_gain(cand)
            if gain > 0:
                heapq.heappush(heap, (-gain, order, len(picks), cand))
            continue
        picks.append((cand, take(cand)))
    return picks


class ListFigures:
    """Before -> after figures for one list, cumulative "if built in this order".

    subdistricts: {id: (total_population, population_with_access, total_area_sqm, ops_area_sqm)}
    (the assessment's values; Eq. 2.4 access % and Eq. 2.1 share of OPS %).
    """

    def __init__(self, subdistricts, assumed_area_sqm):
        self.total = {s: v[0] for s, v in subdistricts.items()}
        self.with_access = {s: v[1] for s, v in subdistricts.items()}
        self.area = {s: v[2] for s, v in subdistricts.items()}
        self.ops_area = {s: v[3] for s, v in subdistricts.items()}
        # Bangkok: sum the raw values first, then divide (as the dashboard).
        self.bangkok_total = sum(self.total.values())
        self.bangkok_with_access = sum(self.with_access.values())
        self.assumed_area_sqm = assumed_area_sqm

    def access(self, s):
        return self.with_access[s] / self.total[s] * 100 if self.total[s] else 0.0

    def bangkok_access(self):
        return self.bangkok_with_access / self.bangkok_total * 100

    def share(self, s):
        return self.ops_area[s] / self.area[s] * 100

    def record(self, site_subdistrict, gained_by_subdistrict):
        """Apply one pick: people gained per sub-district, one park of the assumed size in the site's sub-district."""
        s = site_subdistrict
        before = (self.access(s), self.bangkok_access(), self.share(s))
        for sd, people in gained_by_subdistrict.items():
            self.with_access[sd] += people
            self.bangkok_with_access += people
        self.ops_area[s] += self.assumed_area_sqm
        after = (self.access(s), self.bangkok_access(), self.share(s))
        return {
            'people_gained': sum(gained_by_subdistrict.values()),
            'people_gained_subdistrict': gained_by_subdistrict.get(s, 0.0),
            'subdistrict_access_before': before[0], 'subdistrict_access_after': after[0],
            'bangkok_access_before': before[1], 'bangkok_access_after': after[1],
            'share_before': before[2], 'share_after': after[2],
        }


class DistrictListFigures:
    """Before -> after figures for one district's list (recommend_district.py),
    cumulative "if built in this order".

    The list's objective is people gained INSIDE the district; people reached in
    other districts are still counted (people_gained) and removed from what is
    left to gain, so nobody is counted twice. District access = (population with
    access + people gained inside the district) / district population (Eq. 2.4);
    share of OPS adds one park of the assumed size per pick (Eq. 2.1); Bangkok
    access adds everyone reached. Sums first, then divide.
    """

    def __init__(self, district, bangkok, assumed_area_sqm):
        # district: (total_population, population_with_access, total_area_sqm, ops_area_sqm); bangkok: (total, with_access)
        self.total, self.with_access, self.area, self.ops_area = district
        self.bangkok_total, self.bangkok_with_access = bangkok
        self.assumed_area_sqm = assumed_area_sqm

    def _state(self):
        access = self.with_access / self.total * 100 if self.total else 0.0
        return access, self.bangkok_with_access / self.bangkok_total * 100, self.ops_area / self.area * 100

    def record(self, gained_in_district, gained_everywhere):
        if gained_in_district > gained_everywhere + 1e-9:
            raise ValueError('people gained in the district cannot exceed everyone reached')
        before = self._state()
        self.with_access += gained_in_district
        self.bangkok_with_access += gained_everywhere
        self.ops_area += self.assumed_area_sqm
        after = self._state()
        return {
            'people_gained': gained_everywhere,
            'people_gained_district': gained_in_district,
            'district_access_before': before[0], 'district_access_after': after[0],
            'bangkok_access_before': before[1], 'bangkok_access_after': after[1],
            'share_before': before[2], 'share_after': after[2],
        }

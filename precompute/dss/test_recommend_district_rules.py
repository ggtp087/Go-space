import unittest

from recommend_rules import DistrictListFigures, lazy_greedy


class DistrictObjective(unittest.TestCase):
    """The district list maximises people gained inside the district; everyone a
    pick reaches is removed from what is left, so nothing is counted twice."""

    def setUp(self):
        # pieces: (population, in the district?); candidates cover sets of pieces
        self.pop = {'a': 100.0, 'b': 80.0, 'c': 70.0, 'x': 500.0, 'y': 60.0}
        self.inside = {'a', 'b', 'c', 'y'}
        self.covers = {'big_outside': {'x', 'c'}, 'inside_1': {'a', 'b'}, 'inside_2': {'b', 'c', 'y'}}
        self.left = set(self.pop)
        self.gained = {p: 0.0 for p in self.pop}

    def district_gain(self, cand):
        return sum(self.pop[p] for p in self.covers[cand] & self.left & self.inside)

    def take(self, cand):
        got = self.covers[cand] & self.left
        for p in got:
            self.gained[p] += self.pop[p]
        self.left -= got
        self.everyone = sum(self.pop[p] for p in got)
        return sum(self.pop[p] for p in got & self.inside)

    def test_picks_by_people_inside_the_district_not_everyone_reached(self):
        firsts = [(c, self.district_gain(c)) for c in sorted(self.covers)]
        picks = lazy_greedy(firsts, self.district_gain, self.take, 3)
        # 'big_outside' reaches 570 people but only 70 inside: never picked.
        self.assertEqual(picks, [('inside_2', 210.0), ('inside_1', 100.0)])  # then only a is left for inside_1 (b reached)
        self.assertTrue(all(g <= self.pop[p] + 1e-9 for p, g in self.gained.items()))  # no double counting

    def test_stops_when_nothing_more_inside_can_be_gained(self):
        self.inside = {'a'}
        picks = lazy_greedy([(c, self.district_gain(c)) for c in sorted(self.covers)], self.district_gain, self.take, 5)
        self.assertEqual([c for c, _ in picks], ['inside_1'])


class DistrictFigures(unittest.TestCase):
    def test_cumulative_district_bangkok_and_share(self):
        f = DistrictListFigures(district=(1000.0, 200.0, 10_000.0, 100.0), bangkok=(10_000.0, 3_000.0), assumed_area_sqm=50.0)
        first = f.record(gained_in_district=100.0, gained_everywhere=150.0)
        self.assertAlmostEqual(first['district_access_before'], 20.0)
        self.assertAlmostEqual(first['district_access_after'], 30.0)
        self.assertAlmostEqual(first['bangkok_access_after'], 31.5)
        self.assertAlmostEqual(first['share_before'], 1.0)
        self.assertAlmostEqual(first['share_after'], 1.5)
        second = f.record(gained_in_district=50.0, gained_everywhere=50.0)
        self.assertAlmostEqual(second['district_access_before'], 30.0)  # "if built in this order"
        self.assertAlmostEqual(second['district_access_after'], 35.0)
        self.assertEqual(second['people_gained_district'], 50.0)

    def test_inside_never_exceeds_everyone(self):
        f = DistrictListFigures((1000.0, 0.0, 1.0, 0.0), (1000.0, 0.0), 1.0)
        with self.assertRaises(ValueError):
            f.record(gained_in_district=10.0, gained_everywhere=5.0)


if __name__ == '__main__':
    unittest.main()

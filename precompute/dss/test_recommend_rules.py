import itertools
import random
import unittest

from recommend_rules import ListFigures, lazy_greedy


class Coverage:
    """A discrete stand-in for the geometry: each candidate covers a set of pieces
    (bits of uncovered cells) with a population each; a pick covers its pieces."""

    def __init__(self, pieces, covers):
        self.population = dict(pieces)
        self.covers = covers
        self.uncovered = set(pieces)
        self.gained = {p: 0.0 for p in pieces}

    def gain(self, cand):
        return sum(self.population[p] for p in self.covers[cand] & self.uncovered)

    def take(self, cand):
        got = self.covers[cand] & self.uncovered
        for p in got:
            self.gained[p] += self.population[p]
        self.uncovered -= got
        return sum(self.population[p] for p in got)

    def run(self, k):
        first = [(c, self.gain(c)) for c in sorted(self.covers)]
        return lazy_greedy(first, self.gain, self.take, k)


def plain_greedy(pieces, covers, k):
    """Re-evaluate every candidate every round (the reference the lazy version must match)."""
    population, uncovered, picks = dict(pieces), set(pieces), []
    for _ in range(k):
        best, best_gain = None, 0.0
        for c in sorted(covers):
            g = sum(population[p] for p in covers[c] & uncovered)
            if g > best_gain:
                best, best_gain = c, g
        if best is None:
            break
        picks.append((best, best_gain))
        uncovered -= covers[best]
    return picks


class LazyGreedyTest(unittest.TestCase):
    def test_overlap_is_not_counted_twice(self):
        # a and b overlap on piece 2; after a, b only gains piece 3.
        cov = Coverage({1: 10.0, 2: 50.0, 3: 5.0}, {'a': {1, 2}, 'b': {2, 3}})
        self.assertEqual(cov.run(2), [('a', 60.0), ('b', 5.0)])
        self.assertTrue(all(cov.gained[p] <= cov.population[p] for p in cov.population))

    def test_stops_when_nothing_left_to_gain(self):
        cov = Coverage({1: 10.0}, {'a': {1}, 'b': {1}, 'c': set()})
        self.assertEqual(cov.run(5), [('a', 10.0)])

    def test_k_limits_the_list(self):
        cov = Coverage({i: float(i) for i in range(1, 6)}, {f'c{i}': {i} for i in range(1, 6)})
        self.assertEqual([c for c, _ in cov.run(3)], ['c5', 'c4', 'c3'])

    def test_ties_follow_the_given_order(self):
        cov = Coverage({1: 5.0, 2: 5.0}, {'b': {2}, 'a': {1}})
        self.assertEqual(cov.run(1), [('a', 5.0)])  # first_gains are passed sorted, so 'a' first

    def test_matches_plain_greedy_and_sums_to_the_union(self):
        rng = random.Random(7)
        for _ in range(200):
            pieces = {p: float(rng.randint(0, 30)) for p in range(rng.randint(1, 25))}
            covers = {f'c{i:02d}': set(rng.sample(sorted(pieces), rng.randint(0, len(pieces)))) for i in range(rng.randint(1, 12))}
            k = rng.randint(1, 6)
            cov = Coverage(pieces, covers)
            picks = cov.run(k)
            self.assertEqual(picks, plain_greedy(pieces, covers, k))
            union = set(itertools.chain.from_iterable(covers[c] for c, _ in picks))
            self.assertAlmostEqual(sum(g for _, g in picks), sum(pieces[p] for p in union))
            for p in pieces:  # nobody counted twice
                self.assertLessEqual(cov.gained[p], pieces[p])


class ListFiguresTest(unittest.TestCase):
    def setUp(self):
        # (total_population, population_with_access, total_area_sqm, ops_area_sqm)
        self.figures = ListFigures({'A': (1000.0, 400.0, 1_000_000.0, 10_000.0), 'B': (3000.0, 600.0, 2_000_000.0, 0.0)}, 1000.0)

    def test_one_pick(self):
        row = self.figures.record('A', {'A': 100.0, 'B': 30.0})
        self.assertEqual(row['people_gained'], 130.0)
        self.assertEqual(row['people_gained_subdistrict'], 100.0)
        self.assertAlmostEqual(row['subdistrict_access_before'], 40.0)
        self.assertAlmostEqual(row['subdistrict_access_after'], 50.0)
        self.assertAlmostEqual(row['bangkok_access_before'], 25.0)       # 1,000 / 4,000
        self.assertAlmostEqual(row['bangkok_access_after'], 28.25)       # 1,130 / 4,000
        self.assertAlmostEqual(row['share_before'], 1.0)
        self.assertAlmostEqual(row['share_after'], 1.1)                  # + one assumed park

    def test_figures_are_cumulative(self):
        first = self.figures.record('B', {'B': 300.0})
        second = self.figures.record('B', {'B': 150.0})
        self.assertAlmostEqual(second['subdistrict_access_before'], first['subdistrict_access_after'])
        self.assertAlmostEqual(second['bangkok_access_before'], first['bangkok_access_after'])
        self.assertAlmostEqual(second['share_before'], first['share_after'])
        self.assertAlmostEqual(second['subdistrict_access_after'], (600 + 450) / 3000 * 100)
        self.assertAlmostEqual(second['share_after'], 2000 / 2_000_000 * 100)


if __name__ == '__main__':
    unittest.main()

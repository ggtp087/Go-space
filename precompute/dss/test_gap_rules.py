import unittest

from gap_rules import CLASS_UPPER_BOUNDS_M, critical_threshold, distance_class, is_critical, percentile_linear


class DistanceClassTest(unittest.TestCase):
    def test_upper_bounds_are_included(self):
        self.assertEqual(CLASS_UPPER_BOUNDS_M, (600.0, 800.0, 1200.0, 2000.0))
        self.assertEqual(distance_class(600), 1)
        self.assertEqual(distance_class(600.01), 2)
        self.assertEqual(distance_class(800), 2)
        self.assertEqual(distance_class(800.01), 3)
        self.assertEqual(distance_class(1200), 3)
        self.assertEqual(distance_class(1200.01), 4)
        self.assertEqual(distance_class(2000), 4)
        self.assertEqual(distance_class(2000.01), 5)

    def test_short_and_long_distances(self):
        self.assertEqual(distance_class(0), 1)
        self.assertEqual(distance_class(350), 1)  # just outside the service area, < 400 m by network
        self.assertEqual(distance_class(10_574), 5)

    def test_invalid_distance(self):
        with self.assertRaises(ValueError):
            distance_class(float('nan'))
        with self.assertRaises(ValueError):
            distance_class(-1)


class CriticalRuleTest(unittest.TestCase):
    def test_percentile_matches_numpy_linear(self):
        self.assertEqual(percentile_linear([1, 2, 3, 4], 75), 3.25)
        self.assertEqual(percentile_linear([10], 75), 10)
        self.assertEqual(percentile_linear([4, 1, 3, 2, 5], 75), 4)

    def test_threshold_uses_only_populated_cells_beyond_1200_m(self):
        cells = [(4, 10), (4, 20), (5, 30), (5, 40), (3, 1000), (2, 999), (5, 0)]
        self.assertEqual(critical_threshold(cells), 32.5)
        self.assertEqual(critical_threshold([(1, 50), (3, 80)]), 0.0)

    def test_critical_needs_both_far_and_populous(self):
        p75 = 32.5
        self.assertTrue(is_critical(4, 32.5, p75))  # exactly at P75 is critical (inclusive)
        self.assertTrue(is_critical(5, 40, p75))
        self.assertFalse(is_critical(4, 32.49, p75))
        self.assertFalse(is_critical(3, 1000, p75))  # 800-1,200 m is never critical
        self.assertFalse(is_critical(5, 0, 0.0))  # no people, never critical


if __name__ == '__main__':
    unittest.main()

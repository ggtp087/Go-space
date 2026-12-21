import unittest

from change_rules import UNSERVED_RISE_ALERT, is_alert, round_half_up, split_change, unserved_rise


class SplitChangeTest(unittest.TestCase):
    def test_parts_add_up_in_points_and_people(self):
        r = split_change(total_prev=1000.0, inside_prev=300.0, inside_counterfactual=380.0, total_now=1100.0, inside_now=400.0)
        self.assertAlmostEqual(r['access_prev'], 30.0)
        self.assertAlmostEqual(r['access_counterfactual'], 38.0)
        self.assertAlmostEqual(r['access_now'], 400 / 1100 * 100)
        self.assertAlmostEqual(r['effect_ops'] + r['effect_population'], r['access_now'] - r['access_prev'])
        self.assertAlmostEqual(r['effect_ops'], 8.0)
        self.assertAlmostEqual(r['effect_ops_people'], -80.0)  # a new OPS reaches 80 more of last year's people
        self.assertAlmostEqual(r['effect_population_people'], 700.0 - 620.0)
        self.assertAlmostEqual(r['effect_ops_people'] + r['effect_population_people'], r['people_without_now'] - r['people_without_prev'])

    def test_no_new_service_area_means_no_ops_effect(self):
        # Population grows outside an unchanged service area: access stays, people without access rise.
        r = split_change(total_prev=90_519.0, inside_prev=6_490.0, inside_counterfactual=6_490.0, total_now=92_412.0, inside_now=6_626.0)
        self.assertEqual(r['effect_ops'], 0.0)
        self.assertEqual(r['effect_ops_people'], 0.0)
        self.assertAlmostEqual(r['people_without_now'] - r['people_without_prev'], 1_757.0)

    def test_zero_population_is_refused(self):
        with self.assertRaises(ValueError):
            split_change(0.0, 0.0, 0.0, 10.0, 1.0)


class AlertTest(unittest.TestCase):
    def test_threshold_is_500_whole_people(self):
        self.assertEqual(UNSERVED_RISE_ALERT, 500)
        self.assertTrue(is_alert(1000.0, 1500.0))
        self.assertFalse(is_alert(1000.0, 1499.4))
        # compared as shown: 1,000 -> 1,500 after rounding both
        self.assertTrue(is_alert(1000.4, 1499.5))
        self.assertFalse(is_alert(1000.5, 1500.4))
        self.assertFalse(is_alert(2000.0, 1000.0))

    def test_rise_and_rounding(self):
        self.assertEqual(unserved_rise(84_029.3, 85_786.2), 1_757)
        self.assertEqual(round_half_up(2.5), 3)
        self.assertEqual(round_half_up(2.4999), 2)


if __name__ == '__main__':
    unittest.main()

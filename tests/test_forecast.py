import unittest

from weektrace.forecast import Prediction, backtest, forecast, scores

KEY = ("ABC", "2014J")


class ForecastBehavior(unittest.TestCase):
    def test_one_shot_weekly_controls_and_model_on_repeating_pattern(self):
        data = {KEY: [1, 2, 3, 4, 5, 6, 7] * 8}
        rows = forecast(data)
        self.assertEqual([p.origin for p in rows], [56] * 7)
        self.assertEqual([p.day for p in rows], list(range(56, 63)))
        self.assertEqual([p.repeat for p in rows], list(range(1, 8)))
        self.assertEqual([p.mean for p in rows], [4] * 7)
        self.assertTrue(all(p.actual is None for p in rows))
        self.assertGreater(rows[-1].ridge, rows[0].ridge)
        self.assertTrue(all(p.ridge == 19 for p in forecast({KEY: [19] * 35})))

    def test_exactly_six_complete_end_weeks_on_every_run(self):
        rows = backtest({KEY: list(range(86)), ("XYZ", "A"): list(range(77))})
        self.assertEqual(len(rows), 84)
        first = [p for p in rows if p.module == "ABC"]
        self.assertEqual([p.day for p in first], list(range(42, 84)))
        self.assertEqual(
            [p.origin for p in first], [42 + 7 * (i // 7) for i in range(42)]
        )
        self.assertEqual([p.repeat for p in first], list(range(35, 77)))
        self.assertEqual([p.actual for p in first], list(range(42, 84)))
        self.assertEqual(
            [p.day for p in rows if p.module == "XYZ"], list(range(35, 77))
        )

    def test_every_prediction_matches_its_cutoff_without_future_or_other_courses(self):
        clicks = [(i * 13) % 41 for i in range(98)]
        rows = backtest({KEY: clicks, ("ABC", "2013J"): [500_000] * 98})
        for origin in range(56, 98, 7):
            issued = [
                p for p in rows if p.presentation == "2014J" and p.origin == origin
            ]
            blind = forecast({KEY: clicks[:origin]})
            self.assertEqual(
                [(p.ridge, p.repeat, p.mean) for p in issued],
                [(p.ridge, p.repeat, p.mean) for p in blind],
            )

    def test_future_spike_is_invisible_until_the_next_forecast(self):
        before = backtest({KEY: [9] * 84})
        after = backtest({KEY: [9] * 42 + [5000] * 42})
        self.assertEqual([p.ridge for p in before[:7]], [p.ridge for p in after[:7]])
        self.assertNotEqual(before[7].ridge, after[7].ridge)
        self.assertEqual(after[7].repeat, 5000)

    def test_short_and_incomplete_inputs_do_not_silently_change_the_horizon(self):
        with self.assertRaises(ValueError):
            backtest({KEY: [1] * 76})
        with self.assertRaises(ValueError):
            forecast({KEY: [1] * 34})
        rows = forecast({KEY: list(range(39))})
        self.assertEqual([p.repeat for p in rows], list(range(32, 39)))
        self.assertEqual([p.day for p in rows], list(range(39, 46)))

    def test_exploratory_window_never_sees_the_final_six_weeks(self):
        history = [(i * 19) % 47 for i in range(84)]
        complete = history + [9999] * 42 + [7000] * 2
        earlier = backtest({KEY: complete}, window="previous")
        self.assertEqual(earlier, backtest({KEY: history}))
        self.assertEqual(earlier[-1].day + 1, backtest({KEY: complete})[0].day)
        with self.assertRaises(ValueError):
            backtest({KEY: history}, window="previous")
        with self.assertRaises(ValueError):
            backtest({KEY: complete}, window="unknown")

    def test_errors_are_pooled_before_dividing(self):
        rows = [
            Prediction(*KEY, 35, 35, actual=0, ridge=3, repeat=1, mean=2),
            Prediction(*KEY, 35, 36, actual=20, ridge=15, repeat=22, mean=20),
        ]
        self.assertEqual(scores(rows)["ridge"], {"mae": 4.0, "wape": 0.4})
        self.assertEqual(scores(rows)["repeat"], {"mae": 1.5, "wape": 0.15})
        self.assertIsNone(scores(rows[:1])["ridge"]["wape"])
        with self.assertRaises(ValueError):
            scores([])
        with self.assertRaises(ValueError):
            scores(forecast({KEY: [2] * 35}))

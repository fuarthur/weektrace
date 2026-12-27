import csv
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from weektrace.data import load_daily


def invoke(*args, success=True):
    run = subprocess.run(
        [sys.executable, "-m", "weektrace", *args],
        check=False,
        text=True,
        capture_output=True,
    )
    if success and run.returncode:
        raise AssertionError(run.stderr)
    if not success and (run.returncode != 2 or "Traceback" in run.stderr):
        raise AssertionError(
            f"Expected a handled command error. Got {run.returncode}, {run.stderr}"
        )
    return run


class CommandLine(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / "an offline report"

    def test_reference_forecasts_and_reproducible_exports(self):
        args = ["backtest", "--out", self.folder]
        invoke(*args)
        files = {p.name: p.read_bytes() for p in self.folder.iterdir()}
        self.assertEqual(set(files), {"predictions.csv", "summary.json", "report.html"})
        summary = json.loads(files["summary.json"])
        self.assertEqual(summary["source"], "OULAD")
        self.assertEqual(summary["window"], "final")
        self.assertEqual(summary["origins"], 132)
        self.assertEqual(len(summary["runs"]), 22)
        wins = sum(
            r["metrics"]["ridge"]["mae"] < r["metrics"]["repeat"]["mae"]
            for r in summary["runs"]
        )
        self.assertEqual(wins, 16)
        self.assertGreater(
            summary["weeks"][-1]["ridge"]["mae"], summary["weeks"][-1]["repeat"]["mae"]
        )
        rows = list(csv.DictReader(io.StringIO(files["predictions.csv"].decode())))
        with open("data/daily.csv", encoding="utf-8") as source:
            runs = load_daily(source)
        expected_days = {
            (*key, day)
            for key, counts in runs.items()
            for day in range(len(counts) // 7 * 7 - 42, len(counts) // 7 * 7)
        }
        self.assertEqual(len(rows), 924)
        for row in rows:
            key = row["module"], row["presentation"]
            day, origin = int(row["day"]), int(row["origin"])
            expected_days.remove((*key, day))
            self.assertEqual(origin, day // 7 * 7)
            self.assertEqual(int(row["actual"]), runs[key][day])
            self.assertEqual(int(row["repeat"]), runs[key][day - 7])
            self.assertEqual(
                int(row["mean"]), round(sum(runs[key][origin - 7 : origin]) / 7)
            )
        self.assertFalse(expected_days)
        for name, expected in (
            ("ridge", 3101896),
            ("repeat", 3408374),
            ("mean", 3301199),
        ):
            error = sum(abs(int(row[name]) - int(row["actual"])) for row in rows)
            self.assertEqual(error, expected)
            self.assertEqual(
                summary["metrics"][name], {"mae": error / 924, "wape": error / 4299387}
            )
        self.assertNotIn(b"{{", files["report.html"])
        invoke(*args)
        self.assertEqual(files, {p.name: p.read_bytes() for p in self.folder.iterdir()})

    def test_earlier_window_is_labelled_and_disjoint(self):
        invoke("backtest", "--window", "previous", "--out", self.folder)
        summary = json.loads((self.folder / "summary.json").read_text())
        self.assertEqual(summary["window"], "previous")
        self.assertEqual(summary["days_scored"], 924)
        self.assertAlmostEqual(summary["metrics"]["ridge"]["mae"], 1373.9902597402597)
        self.assertAlmostEqual(summary["metrics"]["repeat"]["mae"], 1648.1201298701299)
        with open("data/daily.csv", encoding="utf-8") as source:
            runs = load_daily(source)
        for run in summary["runs"]:
            end = len(runs[run["module"], run["presentation"]]) // 7 * 7
            self.assertEqual(run["first_day"], end - 84)
            self.assertEqual(run["last_day"], end - 43)

    def test_custom_csv_is_separate_and_future_actuals_are_blank(self):
        data = self.folder.parent / "my course.csv"
        data.write_text(
            "module,presentation,day,clicks\n"
            + "".join(f"TEST,A,{d},0\n" for d in range(77))
        )
        invoke("backtest", "--data", data, "--out", self.folder)
        summary = json.loads((self.folder / "summary.json").read_text())
        self.assertEqual(summary["source"], "custom")
        self.assertIsNone(summary["metrics"]["ridge"]["wape"])
        future = list(csv.DictReader(io.StringIO(invoke("forecast", data).stdout)))
        self.assertEqual([int(row["day"]) for row in future], list(range(77, 84)))
        self.assertTrue(
            all(row["actual"] == "" and row["ridge"] == "0" for row in future)
        )

    def test_bad_archive_or_input_cannot_replace_data(self):
        archive = self.folder.parent / "wrong.zip"
        archive.write_bytes(b"unrecognized file")
        invoke("prepare", archive, "--out", self.folder / "daily.csv", success=False)
        self.assertFalse(self.folder.exists())
        data = self.folder.parent / "predictions.csv"
        data.write_text(
            "module,presentation,day,clicks\n"
            + "".join(f"A,X,{d},1\n" for d in range(77))
        )
        original = data.read_bytes()
        invoke("backtest", "--data", data, "--out", data.parent, success=False)
        self.assertEqual(data.read_bytes(), original)
        self.assertFalse((data.parent / "report.html").exists())
        data.write_text("module,presentation,day,clicks\nA,B,1,3\n")
        invoke("forecast", data, success=False)

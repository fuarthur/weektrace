"""Produce portable results without a web server or third-party scripts."""

import csv
import io
import json
from dataclasses import asdict, astuple, fields
from itertools import groupby
from operator import attrgetter
from pathlib import Path

from .forecast import DAYS, TEST_WEEKS, Prediction, scores

DAILY_SHA256 = "15669ba6007792b2511d3d56e80fa7e9e2451a68febf66f68abc24b6f361dbd7"
ASSETS = Path(__file__).with_name("web")


def csv_text(rows: list[Prediction]) -> str:
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow([f.name for f in fields(Prediction)])
    writer.writerows(astuple(row) for row in rows)
    return output.getvalue()


def summarize(rows: list[Prediction], digest: str, window: str) -> dict:
    runs = []
    weeks = [[] for _ in range(TEST_WEEKS)]
    for (module, presentation), group in groupby(
        rows, attrgetter("module", "presentation")
    ):
        run = list(group)
        runs.append(
            {
                "module": module,
                "presentation": presentation,
                "first_day": run[0].day,
                "last_day": run[-1].day,
                "metrics": scores(run),
            }
        )
        for i, week in enumerate(weeks):
            week.extend(run[i * DAYS : (i + 1) * DAYS])

    return {
        "window": window,
        "source": "OULAD" if digest == DAILY_SHA256 else "custom",
        "daily_sha256": digest,
        "days_per_forecast": DAYS,
        "weeks_per_run": TEST_WEEKS,
        "days_scored": len(rows),
        "origins": len(rows) // DAYS,
        "metrics": scores(rows),
        "runs": runs,
        "weeks": [scores(week) for week in weeks],
    }


def render(rows: list[Prediction], summary: dict) -> str:
    data = {"summary": summary, "rows": [asdict(row) for row in rows]}
    encoded = json.dumps(data, separators=(",", ":"), allow_nan=False).replace(
        "<", "\\u003c"
    )
    template = (ASSETS / "report.html").read_text(encoding="utf-8")
    return (
        template.replace(
            "{{STYLE}}", (ASSETS / "style.css").read_text(encoding="utf-8")
        )
        .replace("{{SCRIPT}}", (ASSETS / "report.js").read_text(encoding="utf-8"))
        .replace("{{DATA}}", encoded)
    )


def render_lab(rows: list[Prediction]) -> str:
    history = {}
    for row in rows:
        history.setdefault(f"{row.module} {row.presentation}", []).append(
            {
                "day": row.day,
                "actual": row.actual,
                "ridge": row.ridge,
                "repeat": row.repeat,
            }
        )
    assets = {
        "STYLE": "lab.css",
        "BLEND": "blend.mjs",
        "SCRIPT": "lab.js",
    }
    page = (ASSETS / "lab.html").read_text(encoding="utf-8")
    for key, filename in assets.items():
        page = page.replace(
            "{{" + key + "}}", (ASSETS / filename).read_text(encoding="utf-8")
        )
    data = json.dumps(history, separators=(",", ":"), allow_nan=False).replace(
        "<", "\\u003c"
    )
    return page.replace("{{DATA}}", data)

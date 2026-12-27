"""Read course-level counts or derive them from the OULAD archive."""

import csv
import hashlib
import io
import re
from pathlib import Path
from typing import TextIO
from zipfile import ZipFile

Series = dict[tuple[str, str], list[int]]
COLUMNS = ["module", "presentation", "day", "clicks"]
ARCHIVE_SHA256 = "f2ed1902616c1fe8d2824d872c0b7d2d72be435bf0124d077044fe4be2c6d3e4"
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,31}")


def prepare(path: Path) -> Series:
    with path.open("rb") as archive:
        if hashlib.file_digest(archive, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError(
                "Expected the original UCI OULAD ZIP. The SHA-256 differs."
            )
        with ZipFile(archive) as source:
            return aggregate(source)


def aggregate(source: ZipFile) -> Series:
    runs: Series = {}
    with io.TextIOWrapper(
        source.open("courses.csv"), encoding="utf-8", newline=""
    ) as file:
        for course in csv.DictReader(file):
            key = course["code_module"], course["code_presentation"]
            runs[key] = [0] * int(course["module_presentation_length"])

    with io.TextIOWrapper(
        source.open("studentVle.csv"), encoding="utf-8", newline=""
    ) as file:
        rows = csv.reader(file)
        next(rows)
        for module, presentation, _, _, raw_day, clicks in rows:
            series = runs[module, presentation]
            day = int(raw_day)
            if 0 <= day < len(series):
                series[day] += int(clicks)
    return runs


def write_daily(runs: Series, output: TextIO) -> None:
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(COLUMNS)
    for key, counts in sorted(runs.items()):
        writer.writerows((*key, day, value) for day, value in enumerate(counts))


def load_daily(source: TextIO) -> Series:
    rows = csv.reader(source, strict=True)
    if next(rows, None) != COLUMNS:
        raise ValueError(f"Expected CSV header {','.join(COLUMNS)}.")
    runs: Series = {}
    for row in rows:
        if len(row) != 4:
            raise ValueError(f"Line {rows.line_num} needs four fields.")
        module, presentation, day, clicks = row
        if not NAME.fullmatch(module) or not NAME.fullmatch(presentation):
            raise ValueError(f"Invalid module or presentation on line {rows.line_num}.")
        counts = runs.setdefault((module, presentation), [])
        if day != str(len(counts)):
            raise ValueError(
                f"Expected day {len(counts)} for {module} {presentation} on line {rows.line_num}."
            )
        if not re.fullmatch(r"[0-9]{1,12}", clicks):
            raise ValueError(
                f"Expected a nonnegative whole click count on line {rows.line_num}."
            )
        counts.append(int(clicks))
    if not runs:
        raise ValueError("No daily observations in the CSV.")
    return runs

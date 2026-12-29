"""Command-line entry point for Weektrace."""

import argparse
import csv
import hashlib
import io
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from .data import load_daily, prepare, write_daily
from .forecast import WINDOWS, backtest, forecast
from .report import DAILY_SHA256, csv_text, render, render_lab, summarize


def save(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as temp:
        staged = Path(temp) / path.name
        staged.write_bytes(text.encode("utf-8"))
        staged.replace(path)


def run(args: argparse.Namespace) -> None:
    if args.command == "prepare":
        if args.out.resolve() == args.archive.resolve():
            raise ValueError("Choose an output file other than the source archive.")
        runs = prepare(args.archive)
        output = io.StringIO()
        write_daily(runs, output)
        if args.out.suffix.lower() != ".csv":
            raise ValueError("Select a .csv output path.")
        save(args.out, output.getvalue())
        print(f"Wrote {len(runs)} course runs to {args.out}")
        return

    source = args.data.read_bytes()
    digest = hashlib.sha256(source).hexdigest()
    if args.command == "demo" and digest != DAILY_SHA256:
        raise ValueError("The demo requires the original bundled data/daily.csv.")
    runs = load_daily(io.StringIO(source.decode("utf-8-sig")))
    if args.command == "forecast":
        sys.stdout.write(csv_text(forecast(runs)))
        return

    rows = backtest(runs, window=args.window)
    summary = summarize(rows, digest, args.window)
    artifacts = {
        "predictions.csv": csv_text(rows),
        "summary.json": json.dumps(summary, indent=2, allow_nan=False) + "\n",
        "report.html": render(rows, summary),
    }
    if args.command == "demo":
        earlier = backtest(runs, window="previous")
        artifacts["index.html"] = render_lab(earlier + rows)
    if any((args.out / name).resolve() == args.data.resolve() for name in artifacts):
        raise ValueError("Choose an output directory that does not replace the input.")
    for name, data in artifacts.items():
        save(args.out / name, data)

    unit = "run" if len(runs) == 1 else "runs"
    print(
        f"{args.window} window, {len(runs)} {unit}, {summary['origins']} forecast origins, {len(rows)} days"
    )
    for name, values in summary["metrics"].items():
        wape = values["wape"]
        percentage = f"{wape:.2%}" if wape is not None else "undefined"
        print(f"{name:7}  MAE {values['mae']:,.2f} clicks  WAPE {percentage}")
    entry = "index.html" if args.command == "demo" else "report.html"
    print(f"Open {args.out / entry}")


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="python -m weektrace",
        description="Forecast daily course clicks one week at a time.",
    )
    commands = parser.add_subparsers(dest="command", required=True)
    prep = commands.add_parser(
        "prepare", help="Aggregate the original UCI OULAD archive."
    )
    prep.add_argument("archive", type=Path)
    prep.add_argument("--out", type=Path, default=Path("build/daily.csv"))
    replay = commands.add_parser(
        "backtest", help="Compare paired predictions over six complete weeks."
    )
    replay.add_argument("--data", type=Path, default=Path("data/daily.csv"))
    replay.add_argument("--window", choices=WINDOWS, default="final")
    replay.add_argument("--out", type=Path)

    demo = commands.add_parser(
        "demo", help="Build the interactive lab with the bundled example."
    )
    demo.add_argument("--out", type=Path, default=Path("dist"))
    demo.set_defaults(data=Path("data/daily.csv"), window="final")
    predict = commands.add_parser(
        "forecast", help="Print next week's predictions as CSV."
    )
    predict.add_argument("data", type=Path)
    args = parser.parse_args()
    if args.command == "backtest" and args.out is None:
        args.out = Path("build") if args.window == "final" else Path("build/previous")
    try:
        run(args)
    except (OSError, ValueError, csv.Error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
